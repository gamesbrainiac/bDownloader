#include "start.h"
#include <aclapi.h>
#include <sddl.h>
#include <stdio.h>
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
/* One container for each worker that runs at the same time: two in the same one could reach each other. */
#define NAME L"bdownloader.plugin.trial.1"
#define OTHER_NAME L"bdownloader.plugin.trial.2"
#define MEMORY (512ull * 1024 * 1024)

const char *start_call = "";

void forget_profile(void)
{
    DeleteAppContainerProfile(NAME);
    DeleteAppContainerProfile(OTHER_NAME);
}

void places_of(const wchar_t *name, wchar_t folder[MAX_PATH], wchar_t key[MAX_PATH], wchar_t storage[MAX_PATH])
{
    PSID sid = NULL;
    wchar_t *text = NULL, *found = NULL;
    folder[0] = key[0] = storage[0] = 0;
    if (FAILED(DeriveAppContainerSidFromAppContainerName(name, &sid))) return;
    if (ConvertSidToStringSidW(sid, &text)) {
        wcscpy(key, L"Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppContainer\\Mappings\\");
        wcscat(key, text);
        wcscpy(storage, L"Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppContainer\\Storage\\");
        wcscat(storage, name);
        /* It also gives a path for a container that is not registered. */
        if (SUCCEEDED(GetAppContainerFolderPath(text, &found)) && wcslen(found) < MAX_PATH) wcscpy(folder, found);
        LocalFree(text);
    }
    FreeSid(sid);
}

void own_places(wchar_t folder[MAX_PATH], wchar_t key[MAX_PATH], wchar_t storage[MAX_PATH]) { places_of(NAME, folder, key, storage); }

int package_folder(const wchar_t *own, wchar_t to[MAX_PATH])
{
    wcscpy(to, own);
    wchar_t *end = wcsrchr(to, L'\\');
    if (!end || _wcsicmp(end, L"\\AC") || !wcsstr(to, L"\\Packages\\bdownloader")) return 0;
    *end = 0;
    return 1;
}

/* Gives the folder and all in it to the user and Windows alone. */
static BOOL lock(const wchar_t *folder, ACL *rules)
{
    wchar_t path[MAX_PATH];
    WIN32_FIND_DATAW found;
    DWORD error = SetNamedSecurityInfoW((wchar_t *)folder, SE_FILE_OBJECT, DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION, NULL, NULL, rules, NULL);
    if (error) return SetLastError(error), FALSE;
    if (swprintf(path, MAX_PATH, L"%ls\\*", folder) < 0) return FALSE;
    BOOL ok = TRUE;
    HANDLE find = FindFirstFileW(path, &found);
    for (BOOL more = find != INVALID_HANDLE_VALUE; more && ok; more = FindNextFileW(find, &found)) {
        if (!wcscmp(found.cFileName, L".") || !wcscmp(found.cFileName, L"..") || found.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) continue;
        ok = swprintf(path, MAX_PATH, L"%ls\\%ls", folder, found.cFileName) >= 0 && lock(path, rules);
    }
    if (find != INVALID_HANDLE_VALUE) FindClose(find);
    return ok;
}

/* Rules for the user of this process, Windows, and `more` if it is not NULL. Free with LocalFree. */
static PSECURITY_DESCRIPTOR rules_for(PSID more)
{
    union { TOKEN_USER user; BYTE space[256]; } me;
    wchar_t text[400], *user = NULL, *other = NULL;
    HANDLE token;
    DWORD size;
    PSECURITY_DESCRIPTOR rules = NULL;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return NULL;
    BOOL ok = GetTokenInformation(token, TokenUser, &me, sizeof me, &size) && ConvertSidToStringSidW(me.user.User.Sid, &user);
    CloseHandle(token);
    if (!ok || (more && !ConvertSidToStringSidW(more, &other))) return NULL;
    /* A process in a container has low trust, and may else write to nothing of higher trust. */
    if (other) swprintf(text, 400, L"D:P(A;OICI;GA;;;%ls)(A;OICI;GA;;;SY)(A;;GA;;;%ls)S:(ML;;NW;;;LW)", user, other);
    else swprintf(text, 400, L"D:P(A;OICI;FA;;;%ls)(A;OICI;FA;;;SY)", user);
    ConvertStringSecurityDescriptorToSecurityDescriptorW(text, SDDL_REVISION_1, &rules, NULL);
    LocalFree(user), LocalFree(other);
    return rules;
}

static BOOL lock_own(const wchar_t *name)
{
    wchar_t own[MAX_PATH], key[MAX_PATH], storage[MAX_PATH], folder[MAX_PATH];
    BOOL present = FALSE, byDefault;
    ACL *list = NULL;
    places_of(name, own, key, storage);
    if (!package_folder(own, folder)) return SetLastError(ERROR_PATH_NOT_FOUND), FALSE;
    PSECURITY_DESCRIPTOR rules = rules_for(NULL);
    BOOL ok = rules && GetSecurityDescriptorDacl(rules, &present, &list, &byDefault) && present && lock(folder, list);
    DWORD error = GetLastError();
    LocalFree(rules);
    SetLastError(error);
    return ok;
}

static DWORD container(const wchar_t *name, int how, PSID *sid)
{
    if (how & PROFILE) {
        start_call = "CreateAppContainerProfile";
        HRESULT made = CreateAppContainerProfile(name, name, name, NULL, 0, sid);
        if (SUCCEEDED(made)) return 0;
        if (made != HRESULT_FROM_WIN32(ERROR_ALREADY_EXISTS)) return (DWORD)made;
    }
    start_call = "DeriveAppContainerSidFromAppContainerName";
    return (DWORD)DeriveAppContainerSidFromAppContainerName(name, sid);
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
    if (how & APP) return app_start(command, s);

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
        const wchar_t *name = how & SECOND ? OTHER_NAME : NAME;
        error = container(name, how, &sid);
        if (error) goto end;
        if (how & LOCKED) TRY(lock_own(name));
        none.AppContainerSid = sid;
        GIVE(PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, &none, sizeof none);
    }
    if (how & OWN_DESKTOP) {
        SECURITY_ATTRIBUTES rules = { sizeof rules, NULL, FALSE };
        TRY(rules.lpSecurityDescriptor = rules_for(sid));
        s->desktop = CreateDesktopW(L"bdownloader-plugins", NULL, NULL, 0, GENERIC_ALL, &rules);
        error = GetLastError();
        LocalFree(rules.lpSecurityDescriptor);
        SetLastError(error), error = 0;
        TRY(s->desktop);
        info.StartupInfo.lpDesktop = (wchar_t *)L"bdownloader-plugins";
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
        EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT | DETACHED_PROCESS | (how & HELD ? CREATE_SUSPENDED : 0),
        how & CONTAINER && !(how & INHERITED) ? environment : NULL, folder, &info.StartupInfo, &made));
    CloseHandle(made.hThread);
    s->process = made.hProcess;
    s->number = made.dwProcessId;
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
    if (s->app) {
        app_stop(s);
        return;
    }
    if (s->job) TerminateJobObject(s->job, 1);
    else if (s->process) TerminateProcess(s->process, 1);
    shut(&s->to), shut(&s->from), shut(&s->process), shut(&s->job);
    if (s->desktop) CloseDesktop(s->desktop);
    s->desktop = NULL;
}
