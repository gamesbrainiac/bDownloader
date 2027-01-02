/* Starts the program that runs a plugin file with as few rights as Windows gives, and talks to it. docs/findings/windows-plugins.md says why each
 * part is there, and has the trial. If one of them fails, nothing runs. Gives Windows errors as negative numbers. */
#include <stddef.h>
#include <stdint.h>

#ifdef _WIN32

#define WIN32_LEAN_AND_MEAN
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#undef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <aclapi.h>
#include <sddl.h>
#include <userenv.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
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

enum { CONTAINERS = 64, BUFFER = 65536, LINE = 32767, TEXT = 512 };
typedef wchar_t text[TEXT];

typedef struct {
    HANDLE process, job, to, from, wrote, read, number;
    text name;              /* of its container */
    int registered, writing;
    OVERLAPPED write;
    DWORD size;
    uint8_t waiting[BUFFER]; /* what Windows is still writing */
} worker;


static DWORD last(void)
{
    DWORD error = GetLastError();
    return error ? error : ERROR_GEN_FAILURE;
}
static void shut(HANDLE *h)
{
    if (*h && *h != INVALID_HANDLE_VALUE) CloseHandle(*h);
    *h = NULL;
}

static BOOL user(text sid)
{
    union { TOKEN_USER user; BYTE space[256]; } me;
    wchar_t *found = NULL;
    HANDLE token;
    DWORD size;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return FALSE;
    BOOL ok = GetTokenInformation(token, TokenUser, &me, sizeof me, &size) && ConvertSidToStringSidW(me.user.User.Sid, &found);
    CloseHandle(token);
    if (!ok) return FALSE;
    swprintf(sid, TEXT, L"%ls", found);
    LocalFree(found);
    return TRUE;
}
/* Rules that give everything to the user and Windows, and nothing to anybody else. Free with LocalFree. */
static PSECURITY_DESCRIPTOR only_user(const wchar_t *sid, const wchar_t *right)
{
    text rules;
    PSECURITY_DESCRIPTOR made = NULL;
    swprintf(rules, TEXT, L"D:P(A;OICI;%ls;;;%ls)(A;OICI;%ls;;;SY)", right, sid, right);
    return ConvertStringSecurityDescriptorToSecurityDescriptorW(rules, SDDL_REVISION_1, &made, NULL) ? made : NULL;
}

/* ---- containers ---- */

/* The folder that Windows makes for a container, whether it is there or not. It is always one of ours. */
static BOOL folder_of(const wchar_t *name, text folder)
{
    PSID sid = NULL;
    wchar_t *number = NULL, *found = NULL;
    BOOL ok = FALSE;
    if (FAILED(DeriveAppContainerSidFromAppContainerName(name, &sid))) return FALSE;
    if (ConvertSidToStringSidW(sid, &number) && SUCCEEDED(GetAppContainerFolderPath(number, &found)) && wcslen(found) < MAX_PATH) {
        wcscpy(folder, found);
        wchar_t *end = wcsrchr(folder, L'\\');
        ok = end && !_wcsicmp(end, L"\\AC");
        if (ok) *end = 0;
        end = wcsrchr(folder, L'\\');
        ok = ok && end && !_wcsicmp(end + 1, name);
    }
    LocalFree(number);
    if (found) CoTaskMemFree(found);
    FreeSid(sid);
    return ok;
}

static DWORD lock(const wchar_t *folder, ACL *rules)
{
    wchar_t path[TEXT];
    WIN32_FIND_DATAW found;
    DWORD error = SetNamedSecurityInfoW((wchar_t *)folder, SE_FILE_OBJECT, DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION, NULL, NULL, rules, NULL);
    if (error) return error;
    if (swprintf(path, TEXT, L"%ls\\*", folder) < 0) return ERROR_FILENAME_EXCED_RANGE;
    HANDLE find = FindFirstFileW(path, &found);
    if (find == INVALID_HANDLE_VALUE) return GetLastError() == ERROR_FILE_NOT_FOUND ? 0 : GetLastError() == ERROR_DIRECTORY ? 0 : last();
    for (BOOL more = TRUE; more && !error; more = FindNextFileW(find, &found)) {
        if (!wcscmp(found.cFileName, L".") || !wcscmp(found.cFileName, L"..") || found.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) continue;
        error = swprintf(path, TEXT, L"%ls\\%ls", folder, found.cFileName) < 0 ? ERROR_FILENAME_EXCED_RANGE : lock(path, rules);
    }
    FindClose(find);
    return error;
}

/* The worker may not leave anything in its folder: another plugin could read it, or the disk fill up. */
static DWORD lock_folder(const wchar_t *name, const wchar_t *sid)
{
    text folder;
    BOOL present = FALSE, usual;
    ACL *list = NULL;
    if (!folder_of(name, folder)) return ERROR_PATH_NOT_FOUND;
    PSECURITY_DESCRIPTOR rules = only_user(sid, L"FA");
    if (!rules) return last();
    DWORD error = GetSecurityDescriptorDacl(rules, &present, &list, &usual) && present ? lock(folder, list) : ERROR_INVALID_ACL;
    LocalFree(rules);
    return error;
}

/* A container that no other worker of this user has, in this program or in another. Two in the same one could open each other. */
static HANDLE reserve(int i, const wchar_t *sid, text name)
{
    text held;
    swprintf(held, TEXT, L"Global\\bdownloader-plugin-%ls-%d", sid, i);
    swprintf(name, TEXT, L"bdownloader.plugin.%d", i);
    HANDLE mutex = CreateMutexW(NULL, FALSE, held);
    if (mutex && GetLastError() == ERROR_ALREADY_EXISTS) shut(&mutex);
    return mutex;
}

/* Only if Windows says that there is no such folder. It also fails for one that is being deleted, or that we may not see. */
static BOOL gone(const wchar_t *folder)
{
    if (GetFileAttributesW(folder) != INVALID_FILE_ATTRIBUTES) return FALSE;
    DWORD error = GetLastError();
    return error == ERROR_FILE_NOT_FOUND || error == ERROR_PATH_NOT_FOUND;
}
/* Whether something is left of a container's folder. Windows may not name the folder of a container that it has half forgotten, so this also
 * looks at the place where it makes them. */
static BOOL remains(const wchar_t *name)
{
    text folder, place;
    DWORD size = GetEnvironmentVariableW(L"LOCALAPPDATA", place, TEXT);
    if (folder_of(name, folder) && !gone(folder)) return TRUE;
    if (!size || size >= TEXT) return FALSE;
    return swprintf(folder, TEXT, L"%ls\\Packages\\%ls", place, name) < 0 || !gone(folder);
}

/* Takes back the registrations that a crash left. Gives how many could not be taken back; those in use are passed over. */
int64_t bd_windows_forget_containers(void)
{
    text sid, name;
    int64_t left = 0;
    if (!user(sid)) return -(int64_t)last();
    for (int i = 1; i <= CONTAINERS; i++) {
        HANDLE mutex = reserve(i, sid, name);
        if (!mutex) continue;
        if (remains(name)) {
            DeleteAppContainerProfile(name);
            left += remains(name);
        }
        shut(&mutex);
    }
    return left;
}

/* ---- starting ---- */

/* One process, limited memory, no other windows and no clipboard, and it ends with the app. */
static HANDLE new_job(uint64_t memory)
{
    HANDLE job = CreateJobObjectW(NULL, NULL);
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits = { 0 };
    JOBOBJECT_BASIC_UI_RESTRICTIONS ui = { JOB_OBJECT_UILIMIT_HANDLES | JOB_OBJECT_UILIMIT_READCLIPBOARD | JOB_OBJECT_UILIMIT_WRITECLIPBOARD
        | JOB_OBJECT_UILIMIT_SYSTEMPARAMETERS | JOB_OBJECT_UILIMIT_DISPLAYSETTINGS | JOB_OBJECT_UILIMIT_GLOBALATOMS
        | JOB_OBJECT_UILIMIT_DESKTOP | JOB_OBJECT_UILIMIT_EXITWINDOWS };
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_ACTIVE_PROCESS | JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        | JOB_OBJECT_LIMIT_PROCESS_MEMORY | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
    limits.BasicLimitInformation.ActiveProcessLimit = 1;
    limits.ProcessMemoryLimit = memory;
    if (job && SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits, sizeof limits)
        && SetInformationJobObject(job, JobObjectBasicUIRestrictions, &ui, sizeof ui)) return job;
    DWORD error = last();
    shut(&job);
    SetLastError(error);
    return NULL;
}

/* A pipe of which we are the server at both, so that the worker cannot ask for our name. `theirs` can be passed on, as the handle list wants it.
 * Another program that starts at this moment gets it only if it is started without such a list. Blood's Process and windows.c have one. */
static BOOL new_pipe(const wchar_t *sid, BOOL to_worker, HANDLE *ours, HANDLE *theirs)
{
    static volatile LONG made;
    SECURITY_ATTRIBUTES rules = { sizeof rules, only_user(sid, L"GA"), FALSE }, passed_on = { sizeof passed_on, NULL, TRUE };
    text path;
    DWORD error = 0;
    if (!rules.lpSecurityDescriptor) return FALSE;
    swprintf(path, TEXT, L"\\\\.\\pipe\\bdownloader-plugin-%lu-%ld", GetCurrentProcessId(), InterlockedIncrement(&made));
    *ours = CreateNamedPipeW(path, (to_worker ? PIPE_ACCESS_OUTBOUND : PIPE_ACCESS_INBOUND) | FILE_FLAG_FIRST_PIPE_INSTANCE | FILE_FLAG_OVERLAPPED,
        PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS, 1, BUFFER, BUFFER, 0, &rules);
    if (*ours == INVALID_HANDLE_VALUE) error = last(), *ours = NULL;
    LocalFree(rules.lpSecurityDescriptor);
    if (!error) {
        *theirs = CreateFileW(path, to_worker ? GENERIC_READ : GENERIC_WRITE, 0, &passed_on, OPEN_EXISTING, SECURITY_SQOS_PRESENT | SECURITY_ANONYMOUS, NULL);
        if (*theirs == INVALID_HANDLE_VALUE) error = last(), *theirs = NULL;
    }
    SetLastError(error);
    return !error;
}

/* Can wait for 5 seconds, so never call it from the window's loop. The app calls it from the tasks that run plugins. */
void bd_windows_contained_stop(int64_t handle)
{
    worker *w = (worker *)(intptr_t)handle;
    if (w->job) TerminateJobObject(w->job, 1);
    /* Its folder can only go when it has ended. If Windows cannot end it in that time, it keeps its container and its number as long as this app
     * runs: otherwise the next worker could get the same container. A later start of the app takes the registration back. */
    BOOL ended = !w->process || WaitForSingleObject(w->process, 5000) == WAIT_OBJECT_0;
    if (w->writing) {
        DWORD count;
        CancelIoEx(w->to, &w->write);
        GetOverlappedResult(w->to, &w->write, &count, TRUE);
    }
    shut(&w->to), shut(&w->from), shut(&w->wrote), shut(&w->read), shut(&w->process), shut(&w->job);
    if (w->registered && ended) DeleteAppContainerProfile(w->name);
    if (ended) shut(&w->number);
    free(w);
}

/* `command` is the whole command line. Gives the worker, or an error. */
int64_t bd_windows_contain(const uint8_t *command, size_t size, uint64_t memory)
{
    worker *w = calloc(1, sizeof *w);
    wchar_t *line = calloc(LINE + 1, sizeof *line);
    HANDLE ends[2] = { 0 }; /* the worker's: its input and its output */
    PSID container = NULL;
    SIZE_T room = 0;
    void *list = NULL; /* is in `info` only when it is set up */
    /* No child, and not one of "all application packages". */
    DWORD error = 0, children = 1, packages = 1;
    /* Always on: no window system (28), no extensions (32), no memory that can be made to run (36), and no libraries from servers (52) or from
     * places of low trust (56), and Windows' own first (60). */
    DWORD64 rules = 1ull << 28 | 1ull << 32 | 1ull << 36 | 1ull << 52 | 1ull << 56 | 1ull << 60;
    text sid;
    STARTUPINFOEXW info = { .StartupInfo = { .cb = sizeof info, .dwFlags = STARTF_USESTDHANDLES } };
    PROCESS_INFORMATION made = { 0 };
    SECURITY_CAPABILITIES none = { 0 };
    if (!w || !line) {
        free(w), free(line);
        return -(int64_t)ERROR_NOT_ENOUGH_MEMORY;
    }
#define TRY(what) do { if (!(what)) { error = last(); goto end; } } while (0)
#define GIVE(attribute, value, bytes) TRY(UpdateProcThreadAttribute(info.lpAttributeList, 0, attribute, value, bytes, NULL, NULL))
    TRY(size && size <= LINE && MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, (const char *)command, (int)size, line, LINE));
    TRY(user(sid));
    TRY(w->wrote = CreateEventW(NULL, TRUE, FALSE, NULL));
    TRY(w->read = CreateEventW(NULL, TRUE, FALSE, NULL));
    error = ERROR_TOO_MANY_SESS;
    for (int i = 1; i <= CONTAINERS && !w->registered; i++) {
        w->number = reserve(i, sid, w->name);
        if (!w->number) continue;
        /* Anew for each worker, so that nothing is left of the one before. If that cannot be taken away, another number is as good. */
        DeleteAppContainerProfile(w->name);
        if (remains(w->name)) {
            shut(&w->number);
            continue;
        }
        HRESULT made_it = CreateAppContainerProfile(w->name, L"bDownloader plugin", L"Runs a plugin file of bDownloader without any rights.", NULL, 0, &container);
        w->registered = SUCCEEDED(made_it);
        error = w->registered ? 0 : HRESULT_CODE(made_it) ? HRESULT_CODE(made_it) : ERROR_GEN_FAILURE;
        if (error) shut(&w->number);
    }
    if (error) goto end;
    error = lock_folder(w->name, sid);
    if (error) goto end;
    TRY(new_pipe(sid, TRUE, &w->to, &ends[0]));
    TRY(new_pipe(sid, FALSE, &w->from, &ends[1]));
    TRY(w->job = new_job(memory));
    none.AppContainerSid = container;
    info.StartupInfo.hStdInput = ends[0];
    info.StartupInfo.hStdOutput = ends[1];
    InitializeProcThreadAttributeList(NULL, 6, 0, &room);
    TRY(list = calloc(1, room));
    TRY(InitializeProcThreadAttributeList(list, 6, 0, &room));
    info.lpAttributeList = list;
    GIVE(PROC_THREAD_ATTRIBUTE_HANDLE_LIST, ends, sizeof ends);
    GIVE(PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, &none, sizeof none);
    GIVE(PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY, &packages, sizeof packages);
    GIVE(PROC_THREAD_ATTRIBUTE_CHILD_PROCESS_POLICY, &children, sizeof children);
    GIVE(PROC_THREAD_ATTRIBUTE_MITIGATION_POLICY, &rules, sizeof rules);
    GIVE(PROC_THREAD_ATTRIBUTE_JOB_LIST, &w->job, sizeof w->job);
    /* Windows starts no container without LOCALAPPDATA, and then puts the container's own folder there. */
    wchar_t folder[MAX_PATH + 16], environment[3 * MAX_PATH] = L"LOCALAPPDATA=", *second = environment;
    TRY(GetWindowsDirectoryW(folder, MAX_PATH));
    wcscat(environment, folder);
    second += wcslen(environment) + 1;
    wcscpy(second, L"SystemRoot=");
    wcscat(second, folder);
    wcscat(folder, L"\\System32");
    TRY(CreateProcessW(NULL, line, NULL, NULL, TRUE, EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT | DETACHED_PROCESS,
        environment, folder, &info.StartupInfo, &made));
    CloseHandle(made.hThread);
    w->process = made.hProcess;
end:
    shut(&ends[0]), shut(&ends[1]);
    if (info.lpAttributeList) DeleteProcThreadAttributeList(info.lpAttributeList);
    free(list), free(line);
    if (container) FreeSid(container);
    if (!error) return (int64_t)(intptr_t)w;
    bd_windows_contained_stop((int64_t)(intptr_t)w);
    return -(int64_t)error;
}

/* ---- talking ---- */

/* 1 if it has ended by itself. */
int64_t bd_windows_contained_ended(int64_t handle) { return WaitForSingleObject(((worker *)(intptr_t)handle)->process, 0) != WAIT_TIMEOUT; }

/* Takes what it can now, and gives how much. 0 if Windows is still writing what came before. */
int64_t bd_windows_contained_write(int64_t handle, const uint8_t *from, size_t size)
{
    worker *w = (worker *)(intptr_t)handle;
    DWORD count = 0;
    if (w->writing) {
        if (!GetOverlappedResult(w->to, &w->write, &count, FALSE)) {
            if (GetLastError() == ERROR_IO_INCOMPLETE) return 0;
            w->writing = 0;
            return -(int64_t)last();
        }
        w->writing = 0;
        if (count != w->size) return -(int64_t)ERROR_WRITE_FAULT;
    }
    w->size = (DWORD)(size > BUFFER ? BUFFER : size);
    memcpy(w->waiting, from, w->size);
    memset(&w->write, 0, sizeof w->write);
    w->write.hEvent = w->wrote;
    if (!WriteFile(w->to, w->waiting, w->size, NULL, &w->write) && GetLastError() != ERROR_IO_PENDING) return -(int64_t)last();
    w->writing = 1;
    return w->size;
}

/* What has come within `ms`. 0 is the end of its output, and ERROR_TIMEOUT that nothing came. When the worker has ended and nothing is left to
 * read, that is the end too, even if another program had its end of the pipe. */
int64_t bd_windows_contained_read(int64_t handle, uint8_t *to, size_t room, uint32_t ms)
{
    worker *w = (worker *)(intptr_t)handle;
    OVERLAPPED op = { .hEvent = w->read };
    DWORD count = 0, error = 0;
    BOOL ended = FALSE;
    if (!ReadFile(w->from, to, (DWORD)(room > BUFFER ? BUFFER : room), NULL, &op)) error = GetLastError();
    if (error == ERROR_IO_PENDING) {
        error = 0;
        HANDLE either[] = { op.hEvent, w->process };
        DWORD first = WaitForMultipleObjects(2, either, FALSE, ms);
        if (first != WAIT_OBJECT_0) CancelIoEx(w->from, &op);
        ended = first == WAIT_OBJECT_0 + 1;
    }
    if (!error && !GetOverlappedResult(w->from, &op, &count, TRUE)) error = last();
    if (error == ERROR_BROKEN_PIPE || error == ERROR_PIPE_NOT_CONNECTED) return 0;
    if (error == ERROR_OPERATION_ABORTED) {
        if (ended) return 0;
        error = ERROR_TIMEOUT;
    }
    return error ? -(int64_t)error : (int64_t)count;
}

#else

enum { NOT_HERE = -120 }; /* ERROR_CALL_NOT_IMPLEMENTED */
int64_t bd_windows_contain(const uint8_t *a, size_t b, uint64_t c) { return (void)a, (void)b, (void)c, NOT_HERE; }
int64_t bd_windows_contained_ended(int64_t a) { return (void)a, 1; }
int64_t bd_windows_contained_write(int64_t a, const uint8_t *b, size_t c) { return (void)a, (void)b, (void)c, NOT_HERE; }
int64_t bd_windows_contained_read(int64_t a, uint8_t *b, size_t c, uint32_t d) { return (void)a, (void)b, (void)c, (void)d, NOT_HERE; }
void bd_windows_contained_stop(int64_t a) { (void)a; }
int64_t bd_windows_forget_containers(void) { return 0; }

#endif
