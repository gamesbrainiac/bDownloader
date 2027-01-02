#include "start.h"
#include <sddl.h>
#include <stdlib.h>
#include <userenv.h>
#include <wchar.h>

/* Older headers do not have all of them. The numbers are those of Microsoft's winbase.h. */
#ifndef PROC_THREAD_ATTRIBUTE_JOB_LIST
#define PROC_THREAD_ATTRIBUTE_JOB_LIST 0x0002000D
#endif
#ifndef PROC_THREAD_ATTRIBUTE_CHILD_PROCESS_POLICY
#define PROC_THREAD_ATTRIBUTE_CHILD_PROCESS_POLICY 0x0002000E
#endif
#ifndef PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY
#define PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY 0x0002000F
#endif
#define ALWAYS(shift) (1ull << (shift))
#define BAN_CHILDREN 1
#define NOT_ALL_PACKAGES 1
#define NAME L"bdownloader.plugin.trial"
#define MEMORY (512ull * 1024 * 1024)

const char *start_call = "";

void forget_profile(void) { DeleteAppContainerProfile(NAME); }

void own_places(wchar_t folder[MAX_PATH], wchar_t key[MAX_PATH])
{
    PSID sid = NULL;
    wchar_t *text = NULL, *found = NULL;
    folder[0] = key[0] = 0;
    if (FAILED(DeriveAppContainerSidFromAppContainerName(NAME, &sid))) return;
    if (ConvertSidToStringSidW(sid, &text)) {
        wcscpy(key, L"Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppContainer\\Mappings\\");
        wcscat(key, text);
        /* It also gives a path for a container that is not registered. */
        if (SUCCEEDED(GetAppContainerFolderPath(text, &found)) && wcslen(found) < MAX_PATH) wcscpy(folder, found);
        LocalFree(text);
    }
    FreeSid(sid);
}

static DWORD container(int how, PSID *sid)
{
    if (how & PROFILE) {
        start_call = "CreateAppContainerProfile";
        HRESULT made = CreateAppContainerProfile(NAME, NAME, NAME, NULL, 0, sid);
        if (SUCCEEDED(made)) return 0;
        if (made != HRESULT_FROM_WIN32(ERROR_ALREADY_EXISTS)) return (DWORD)made;
    }
    start_call = "DeriveAppContainerSidFromAppContainerName";
    return (DWORD)DeriveAppContainerSidFromAppContainerName(NAME, sid);
}

static HANDLE new_job(void)
{
    HANDLE job = CreateJobObjectW(NULL, NULL);
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits = { 0 };
    JOBOBJECT_BASIC_UI_RESTRICTIONS ui = { JOB_OBJECT_UILIMIT_HANDLES | JOB_OBJECT_UILIMIT_READCLIPBOARD | JOB_OBJECT_UILIMIT_WRITECLIPBOARD
        | JOB_OBJECT_UILIMIT_SYSTEMPARAMETERS | JOB_OBJECT_UILIMIT_DISPLAYSETTINGS | JOB_OBJECT_UILIMIT_GLOBALATOMS
        | JOB_OBJECT_UILIMIT_DESKTOP | JOB_OBJECT_UILIMIT_EXITWINDOWS };
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_ACTIVE_PROCESS | JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        | JOB_OBJECT_LIMIT_PROCESS_MEMORY | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
    limits.BasicLimitInformation.ActiveProcessLimit = 1;
    limits.ProcessMemoryLimit = MEMORY;
    if (job && SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits, sizeof limits)
        && SetInformationJobObject(job, JobObjectBasicUIRestrictions, &ui, sizeof ui)) return job;
    DWORD error = GetLastError();
    if (job) CloseHandle(job);
    SetLastError(error);
    return NULL;
}

static void shut(HANDLE *h)
{
    if (*h) CloseHandle(*h);
    *h = NULL;
}

DWORD start(const wchar_t *program, wchar_t *command, int how, started *s)
{
    SECURITY_ATTRIBUTES inherit = { sizeof inherit, NULL, TRUE };
    HANDLE ends[2] = { 0 }; /* the child's */
    PSID sid = NULL;
    SIZE_T size = 0;
    DWORD error = 0, children = BAN_CHILDREN, packages = NOT_ALL_PACKAGES;
    /* The places are those of PROCESS_CREATION_MITIGATION_POLICY_*_ALWAYS_ON. */
    DWORD64 rules = 0;
    if (how & NO_WINDOWS) rules |= ALWAYS(28);
    if (how & OWN_LIBRARIES) rules |= ALWAYS(32) | ALWAYS(52) | ALWAYS(56) | ALWAYS(60);
    if (how & NO_NEW_CODE) rules |= ALWAYS(36);
    memset(s, 0, sizeof *s);

    STARTUPINFOEXW info = { 0 };
    info.StartupInfo.cb = sizeof info;
    info.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    PROCESS_INFORMATION made = { 0 };
    SECURITY_CAPABILITIES none = { 0 };
    InitializeProcThreadAttributeList(NULL, 6, 0, &size);
    info.lpAttributeList = calloc(1, size);
#define TRY(what) do { start_call = #what; if (!(what)) { error = GetLastError(); if (!error) error = ERROR_GEN_FAILURE; goto end; } } while (0)
#define GIVE(attribute, value, bytes) TRY(UpdateProcThreadAttribute(info.lpAttributeList, 0, attribute, value, bytes, NULL, NULL))
    TRY(info.lpAttributeList && InitializeProcThreadAttributeList(info.lpAttributeList, 6, 0, &size));
    TRY(CreatePipe(&ends[0], &s->to, &inherit, 1 << 16) && SetHandleInformation(s->to, HANDLE_FLAG_INHERIT, 0));
    TRY(CreatePipe(&s->from, &ends[1], &inherit, 1 << 16) && SetHandleInformation(s->from, HANDLE_FLAG_INHERIT, 0));
    info.StartupInfo.hStdInput = ends[0];
    info.StartupInfo.hStdOutput = ends[1];
    if (how & ONLY_PIPES) GIVE(PROC_THREAD_ATTRIBUTE_HANDLE_LIST, ends, sizeof ends);
    if (how & CONTAINER) {
        error = container(how, &sid);
        if (error) goto end;
        none.AppContainerSid = sid;
        GIVE(PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, &none, sizeof none);
    }
    if (how & LESS) GIVE(PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY, &packages, sizeof packages);
    if (how & NO_CHILD) GIVE(PROC_THREAD_ATTRIBUTE_CHILD_PROCESS_POLICY, &children, sizeof children);
    if (rules) GIVE(PROC_THREAD_ATTRIBUTE_MITIGATION_POLICY, &rules, sizeof rules);
    if (how & JOB) {
        TRY(s->job = new_job());
        /* In the job from its first moment. */
        GIVE(PROC_THREAD_ATTRIBUTE_JOB_LIST, &s->job, sizeof s->job);
    }
    /* Of the app's environment it gets only where Windows is, and it starts in a folder that it may read. */
    wchar_t folder[MAX_PATH], environment[4 * (MAX_PATH + 16)] = L"", *at = environment;
    TRY(GetWindowsDirectoryW(folder, MAX_PATH));
    /* In the order of the alphabet, as Windows wants it. */
    static const struct { int how; const wchar_t *name; } variables[] = {
        { LOCAL, L"LOCALAPPDATA=" }, { 0, L"SystemRoot=" }, { TEMPORARY, L"TEMP=" }, { TEMPORARY, L"TMP=" } };
    for (int i = 0; i < 4; i++) {
        if (variables[i].how && !(how & variables[i].how)) continue;
        wcscpy(at, variables[i].name);
        wcscat(at, folder);
        at += wcslen(at) + 1;
    }
    *at = 0;
    wcscat(folder, L"\\System32");
    TRY(CreateProcessW(program, command, NULL, NULL, TRUE,
        EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT | DETACHED_PROCESS,
        how & CONTAINER && !(how & INHERITED) ? environment : NULL, folder, &info.StartupInfo, &made));
    CloseHandle(made.hThread);
    s->process = made.hProcess;
end:
    shut(&ends[0]), shut(&ends[1]);
    if (info.lpAttributeList) DeleteProcThreadAttributeList(info.lpAttributeList);
    free(info.lpAttributeList);
    if (sid) FreeSid(sid);
    if (error) stop(s);
    return error;
}

void stop(started *s)
{
    if (s->job) TerminateJobObject(s->job, 1);
    else if (s->process) TerminateProcess(s->process, 1);
    shut(&s->to), shut(&s->from), shut(&s->process), shut(&s->job);
}

const char *confined(void)
{
    HANDLE token;
    DWORD inside = 0, size;
    union { TOKEN_GROUPS groups; BYTE space[4096]; } capabilities;
    JOBOBJECT_BASIC_LIMIT_INFORMATION limits;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return "its rights cannot be read";
    BOOL read = GetTokenInformation(token, TokenIsAppContainer, &inside, sizeof inside, &size)
        && GetTokenInformation(token, TokenCapabilities, &capabilities, sizeof capabilities, &size);
    CloseHandle(token);
    if (!read || !inside) return "it is in no container";
    if (capabilities.groups.GroupCount) return "its container has capabilities";
    if (!QueryInformationJobObject(NULL, JobObjectBasicLimitInformation, &limits, sizeof limits, NULL)
        || !(limits.LimitFlags & JOB_OBJECT_LIMIT_ACTIVE_PROCESS) || limits.ActiveProcessLimit != 1) return "it may start processes";
    return NULL;
}
