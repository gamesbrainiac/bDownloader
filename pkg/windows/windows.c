/* What bDownloader needs of Windows and Blood does not have: encryption for one user, a named pipe that only this user
 * can open, and another process that hears of a crash. Each function gives a Windows error as a negative number. None keeps a caller's pointer. */
#include <stddef.h>
#include <stdint.h>

#ifdef _WIN32

#define WIN32_LEAN_AND_MEAN
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <aclapi.h>
#include <dpapi.h>
#include <sddl.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

static int64_t last_error(void)
{
    DWORD error = GetLastError();
    return -(int64_t)(error ? error : ERROR_GEN_FAILURE);
}

/* The result of DPAPI, into the caller's buffer. */
static int64_t copied(DATA_BLOB *from, uint8_t *to, size_t room)
{
    int64_t result = from->cbData > room ? -(int64_t)ERROR_MORE_DATA : (int64_t)from->cbData;
    if (result > 0) memcpy(to, from->pbData, from->cbData);
    SecureZeroMemory(from->pbData, from->cbData);
    LocalFree(from->pbData);
    return result;
}

/* DPAPI, for this user on this machine. `about` has to be the same when it is opened. */
int64_t bd_windows_seal(const uint8_t *secret, size_t size, const uint8_t *about, size_t about_size, uint8_t *to, size_t room)
{
    DATA_BLOB in = { (DWORD)size, (BYTE *)secret }, bound = { (DWORD)about_size, (BYTE *)about }, out = { 0 };
    if (size > 1 << 24 || about_size > 1 << 16) return -(int64_t)ERROR_INVALID_PARAMETER;
    if (!CryptProtectData(&in, NULL, &bound, NULL, NULL, CRYPTPROTECT_UI_FORBIDDEN, &out)) return last_error();
    return copied(&out, to, room);
}

int64_t bd_windows_open(const uint8_t *sealed, size_t size, const uint8_t *about, size_t about_size, uint8_t *to, size_t room)
{
    DATA_BLOB in = { (DWORD)size, (BYTE *)sealed }, bound = { (DWORD)about_size, (BYTE *)about }, out = { 0 };
    if (size > 1 << 25 || about_size > 1 << 16) return -(int64_t)ERROR_INVALID_PARAMETER;
    if (!CryptUnprotectData(&in, NULL, &bound, NULL, NULL, CRYPTPROTECT_UI_FORBIDDEN, &out)) return last_error();
    return copied(&out, to, room);
}

typedef union { TOKEN_USER user; BYTE space[sizeof(TOKEN_USER) + SECURITY_MAX_SID_SIZE]; } user_store;

/* The user of this process. The result is inside `store`. */
static PSID me(user_store *store)
{
    HANDLE token;
    DWORD size = sizeof *store;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return NULL;
    BOOL ok = GetTokenInformation(token, TokenUser, &store->user, size, &size);
    CloseHandle(token);
    return ok ? store->user.User.Sid : NULL;
}

enum { PATH_ROOM = 320, NAME_ROOM = 64, BUFFER = 65536 };

/* \\.\pipe\bdownloader-<user>-<name>: another user's app has another name. 0 or an error. */
static DWORD pipe_path(wchar_t *path, const uint8_t *name, size_t size, wchar_t **sid)
{
    user_store store;
    PSID user = me(&store);
    if (!size || size > NAME_ROOM) return ERROR_INVALID_PARAMETER;
    for (size_t i = 0; i < size; i++)
        if (!((name[i] >= '0' && name[i] <= '9') || (name[i] >= 'a' && name[i] <= 'z'))) return ERROR_INVALID_PARAMETER;
    if (!user || !ConvertSidToStringSidW(user, sid)) return GetLastError();
    wcscpy(path, L"\\\\.\\pipe\\bdownloader-");
    size_t at = wcslen(path), length = wcslen(*sid);
    if (at + length + 1 + size + 1 > PATH_ROOM) {
        LocalFree(*sid);
        return ERROR_INVALID_PARAMETER;
    }
    memcpy(path + at, *sid, length * sizeof *path);
    at += length;
    path[at++] = L'-';
    for (size_t i = 0; i < size; i++) path[at++] = name[i];
    path[at] = 0;
    return 0;
}

typedef struct { HANDLE pipe, event; } pipe_end;

static int64_t new_end(HANDLE pipe)
{
    pipe_end *end = calloc(1, sizeof *end);
    HANDLE event = CreateEventW(NULL, TRUE, FALSE, NULL);
    if (!end || !event) {
        if (event) CloseHandle(event);
        free(end);
        CloseHandle(pipe);
        return -(int64_t)ERROR_NOT_ENOUGH_MEMORY;
    }
    end->pipe = pipe;
    end->event = event;
    return (int64_t)(intptr_t)end;
}

static void prepare(pipe_end *end, OVERLAPPED *op)
{
    memset(op, 0, sizeof *op);
    op->hEvent = end->event;
}

/* Waits for an operation that `started` or not. If it is not done in `ms`, it is taken back: nothing of it stays. */
static DWORD finish(pipe_end *end, OVERLAPPED *op, BOOL started, uint32_t ms, DWORD *count)
{
    if (!started) {
        DWORD error = GetLastError();
        if (error != ERROR_IO_PENDING) return error;
        if (WaitForSingleObject(op->hEvent, ms) != WAIT_OBJECT_0) CancelIoEx(end->pipe, op);
    }
    if (GetOverlappedResult(end->pipe, op, count, TRUE)) return 0;
    DWORD error = GetLastError();
    return error == ERROR_OPERATION_ABORTED ? ERROR_TIMEOUT : error;
}

/* The app's end. Fails if another program has the name. */
int64_t bd_windows_pipe_listen(const uint8_t *name, size_t size)
{
    wchar_t path[PATH_ROOM], rules[2 * PATH_ROOM], *sid = NULL;
    DWORD error = pipe_path(path, name, size, &sid);
    if (error) return -(int64_t)error;
    /* The user owns it, and nobody else may do anything with it. */
    wcscpy(rules, L"O:");
    wcscat(rules, sid);
    wcscat(rules, L"D:P(A;;GA;;;");
    wcscat(rules, sid);
    wcscat(rules, L")");
    LocalFree(sid);
    SECURITY_ATTRIBUTES security = { sizeof security, NULL, FALSE };
    if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(rules, SDDL_REVISION_1, &security.lpSecurityDescriptor, NULL))
        return last_error();
    HANDLE pipe = CreateNamedPipeW(path, PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE | FILE_FLAG_OVERLAPPED,
        PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS, 1, BUFFER, BUFFER, 0, &security);
    int64_t failed = pipe == INVALID_HANDLE_VALUE ? last_error() : 0;
    LocalFree(security.lpSecurityDescriptor);
    return failed ? failed : new_end(pipe);
}

/* Waits for a command: 1 if one is connected, 0 if none came in `ms`. */
int64_t bd_windows_pipe_accept(int64_t handle, uint32_t ms)
{
    pipe_end *end = (pipe_end *)(intptr_t)handle;
    OVERLAPPED op;
    DWORD count = 0;
    prepare(end, &op);
    DWORD error = finish(end, &op, ConnectNamedPipe(end->pipe, &op), ms, &count);
    if (error == ERROR_TIMEOUT) return 0;
    if (error == ERROR_NO_DATA) { /* it has already gone again */
        DisconnectNamedPipe(end->pipe);
        return 0;
    }
    return !error || error == ERROR_PIPE_CONNECTED ? 1 : -(int64_t)error;
}

/* The command's end. Waits for its turn for at most `ms`. */
int64_t bd_windows_pipe_connect(const uint8_t *name, size_t size, uint32_t ms)
{
    wchar_t path[PATH_ROOM], *sid = NULL;
    DWORD error = pipe_path(path, name, size, &sid);
    if (error) return -(int64_t)error;
    LocalFree(sid);
    ULONGLONG until = GetTickCount64() + ms;
    HANDLE pipe;
    for (;;) {
        /* The app may learn who we are, and may not act as this user. */
        pipe = CreateFileW(path, GENERIC_READ | GENERIC_WRITE, 0, NULL, OPEN_EXISTING,
            FILE_FLAG_OVERLAPPED | SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION, NULL);
        if (pipe != INVALID_HANDLE_VALUE) break;
        error = GetLastError();
        ULONGLONG now = GetTickCount64();
        if (error != ERROR_PIPE_BUSY || now >= until) return -(int64_t)(error == ERROR_PIPE_BUSY ? ERROR_TIMEOUT : error);
        WaitNamedPipeW(path, (DWORD)(until - now)); /* another command can be faster, so look again */
    }
    /* Another user could have taken the name first. Such a program gets nothing. */
    user_store store;
    PSID user = me(&store), owner = NULL;
    PSECURITY_DESCRIPTOR found = NULL;
    error = GetSecurityInfo(pipe, SE_KERNEL_OBJECT, OWNER_SECURITY_INFORMATION, &owner, NULL, NULL, NULL, &found);
    BOOL ours = user && !error && owner && EqualSid(owner, user);
    if (found) LocalFree(found);
    if (!ours) {
        CloseHandle(pipe);
        return -(int64_t)ERROR_INVALID_OWNER;
    }
    return new_end(pipe);
}

/* What has come, at most `room` bytes. 0 if the other end has closed. */
int64_t bd_windows_pipe_read(int64_t handle, uint8_t *to, size_t room, uint32_t ms)
{
    pipe_end *end = (pipe_end *)(intptr_t)handle;
    OVERLAPPED op;
    DWORD count = 0;
    prepare(end, &op);
    DWORD error = finish(end, &op, ReadFile(end->pipe, to, (DWORD)(room > BUFFER ? BUFFER : room), NULL, &op), ms, &count);
    if (error == ERROR_BROKEN_PIPE || error == ERROR_PIPE_NOT_CONNECTED) return 0;
    return error ? -(int64_t)error : (int64_t)count;
}

int64_t bd_windows_pipe_write(int64_t handle, const uint8_t *from, size_t size, uint32_t ms)
{
    pipe_end *end = (pipe_end *)(intptr_t)handle;
    OVERLAPPED op;
    DWORD count = 0;
    prepare(end, &op);
    DWORD error = finish(end, &op, WriteFile(end->pipe, from, (DWORD)(size > BUFFER ? BUFFER : size), NULL, &op), ms, &count);
    return error ? -(int64_t)error : (int64_t)count;
}

/* Ends the connection of a command, so that the next one can have its turn. What it has not read yet is lost. */
void bd_windows_pipe_hang_up(int64_t handle) { DisconnectNamedPipe(((pipe_end *)(intptr_t)handle)->pipe); }

void bd_windows_pipe_close(int64_t handle)
{
    pipe_end *end = (pipe_end *)(intptr_t)handle;
    CloseHandle(end->pipe);
    CloseHandle(end->event);
    free(end);
}

/* Starts `command`, a whole command line in UTF-8, and from then on gives it what this process writes to its standard
 * error. Its own standard error is the one that this process had. It gets no other handle and no window. */
int64_t bd_windows_hear(const uint8_t *command, size_t size)
{
    enum { ROOM = 32767 }; /* the longest command line of Windows */
    SECURITY_ATTRIBUTES passed_on = { sizeof passed_on, NULL, TRUE };
    HANDLE ours = NULL, its = NULL, before = NULL, nothing = INVALID_HANDLE_VALUE, self = GetCurrentProcess();
    LPPROC_THREAD_ATTRIBUTE_LIST list = NULL;
    SIZE_T list_size = 0;
    PROCESS_INFORMATION child = { 0 };
    int64_t result = -(int64_t)ERROR_NOT_ENOUGH_MEMORY;
    wchar_t *line = calloc(ROOM + 1, sizeof *line);
    if (!line) return result;
    if (size > ROOM || !MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, (const char *)command, (int)size, line, ROOM)) {
        free(line);
        return -(int64_t)ERROR_INVALID_PARAMETER;
    }
    if (!CreatePipe(&its, &ours, NULL, 0) || !SetHandleInformation(its, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT)) goto failed;
    nothing = CreateFileW(L"NUL", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, &passed_on, OPEN_EXISTING, 0, NULL);
    if (nothing == INVALID_HANDLE_VALUE) goto failed;
    /* A program without a console has no standard error. */
    if (!DuplicateHandle(self, GetStdHandle(STD_ERROR_HANDLE), self, &before, 0, TRUE, DUPLICATE_SAME_ACCESS)) before = NULL;

    HANDLE handles[] = { its, nothing, before };
    STARTUPINFOEXW start = { .StartupInfo = { .cb = sizeof start, .dwFlags = STARTF_USESTDHANDLES,
                                              .hStdInput = its, .hStdOutput = nothing, .hStdError = before ? before : nothing } };
    InitializeProcThreadAttributeList(NULL, 1, 0, &list_size);
    list = malloc(list_size);
    if (!list) goto done;
    if (!InitializeProcThreadAttributeList(list, 1, 0, &list_size)) {
        free(list);
        list = NULL;
        goto failed;
    }
    if (!UpdateProcThreadAttribute(list, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, handles, (before ? 3 : 2) * sizeof *handles, NULL, NULL)) goto failed;
    start.lpAttributeList = list;
    /* A group of its own, so that Ctrl+C in a terminal ends the app first. */
    if (!CreateProcessW(NULL, line, NULL, NULL, TRUE, EXTENDED_STARTUPINFO_PRESENT | CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP,
                        NULL, NULL, &start.StartupInfo, &child)) goto failed;
    CloseHandle(child.hThread);
    CloseHandle(child.hProcess);
    if (!SetStdHandle(STD_ERROR_HANDLE, ours)) goto failed;
    ours = NULL;
    result = 0;
    goto done;
failed:
    result = last_error();
done:
    if (list) {
        DeleteProcThreadAttributeList(list);
        free(list);
    }
    if (ours) CloseHandle(ours);
    if (its) CloseHandle(its);
    if (before) CloseHandle(before);
    if (nothing != INVALID_HANDLE_VALUE) CloseHandle(nothing);
    free(line);
    return result;
}

/* Writes `text` into the stream `name` beside the content of the file `path`, both in UTF-8. Blood refuses a path with a
 * `:`. 0 or an error. */
int64_t bd_windows_stream(const uint8_t *path, size_t size, const uint8_t *name, size_t name_size, const uint8_t *text, size_t text_size)
{
    enum { ROOM = 32767, PREFIX = 8 }; /* the longest path, and \\?\UNC\ */
    wchar_t *given = calloc(2 * ROOM + PREFIX + 2, sizeof *given), *whole = given + ROOM + 1;
    if (!given) return -(int64_t)ERROR_NOT_ENOUGH_MEMORY;
    int64_t result = -(int64_t)ERROR_INVALID_PARAMETER;
    if (!size || size > ROOM || text_size > BUFFER || memchr(path, 0, size)) goto done;
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, (const char *)path, (int)size, given, ROOM)) goto failed;
    /* With \\?\ a path can be longer than 260 characters. That form is taken as it stands, so it has to be a whole path. */
    wchar_t *full = whole + PREFIX, *start;
    DWORD length = GetFullPathNameW(given, ROOM, full, NULL);
    if (!length) goto failed;
    if (length + 1 + name_size >= ROOM) goto done;
    if (full[0] == L'\\' && full[1] == L'\\' && (full[2] == L'?' || full[2] == L'.')) start = full;
    /* \\server\share becomes \\?\UNC\server\share: the last two of these take the place of its first two. */
    else if (full[0] == L'\\' && full[1] == L'\\') memcpy(start = full - 6, L"\\\\?\\UNC\\", 8 * sizeof *full);
    else memcpy(start = full - 4, L"\\\\?\\", 4 * sizeof *full);
    /* To open a stream makes the file if there is none. */
    DWORD kind = GetFileAttributesW(start);
    if (kind == INVALID_FILE_ATTRIBUTES) goto failed;
    if (kind & FILE_ATTRIBUTE_DIRECTORY) goto done;
    wchar_t *end = full + length;
    *end++ = L':';
    int named = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, (const char *)name, (int)name_size, end, (int)(ROOM - length - 1));
    if (!named) goto failed;
    end[named] = 0;
    HANDLE file = CreateFileW(start, GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, NULL, OPEN_ALWAYS, 0, NULL);
    if (file == INVALID_HANDLE_VALUE) goto failed;
    DWORD written = 0;
    /* What was there before could be longer. */
    BOOL ok = WriteFile(file, text, (DWORD)text_size, &written, NULL) && SetEndOfFile(file);
    result = !ok ? last_error() : written == text_size ? 0 : -(int64_t)ERROR_WRITE_FAULT;
    CloseHandle(file);
    goto done;
failed:
    result = last_error();
done:
    free(given);
    return result;
}

#else

enum { NOT_HERE = -120 }; /* ERROR_CALL_NOT_IMPLEMENTED */
#define UNUSED(a) ((void)(a))

int64_t bd_windows_seal(const uint8_t *a, size_t b, const uint8_t *c, size_t d, uint8_t *e, size_t f)
{
    UNUSED(a), UNUSED(b), UNUSED(c), UNUSED(d), UNUSED(e), UNUSED(f);
    return NOT_HERE;
}
int64_t bd_windows_open(const uint8_t *a, size_t b, const uint8_t *c, size_t d, uint8_t *e, size_t f)
{
    return bd_windows_seal(a, b, c, d, e, f);
}
int64_t bd_windows_pipe_listen(const uint8_t *a, size_t b) { return UNUSED(a), UNUSED(b), NOT_HERE; }
int64_t bd_windows_pipe_accept(int64_t a, uint32_t b) { return UNUSED(a), UNUSED(b), NOT_HERE; }
int64_t bd_windows_pipe_connect(const uint8_t *a, size_t b, uint32_t c) { return UNUSED(a), UNUSED(b), UNUSED(c), NOT_HERE; }
int64_t bd_windows_pipe_read(int64_t a, uint8_t *b, size_t c, uint32_t d) { return UNUSED(a), UNUSED(b), UNUSED(c), UNUSED(d), NOT_HERE; }
int64_t bd_windows_pipe_write(int64_t a, const uint8_t *b, size_t c, uint32_t d) { return UNUSED(a), UNUSED(b), UNUSED(c), UNUSED(d), NOT_HERE; }
void bd_windows_pipe_hang_up(int64_t a) { UNUSED(a); }
void bd_windows_pipe_close(int64_t a) { UNUSED(a); }
int64_t bd_windows_hear(const uint8_t *a, size_t b) { return UNUSED(a), UNUSED(b), NOT_HERE; }
int64_t bd_windows_stream(const uint8_t *a, size_t b, const uint8_t *c, size_t d, const uint8_t *e, size_t f)
{
    return UNUSED(a), UNUSED(b), UNUSED(c), UNUSED(d), UNUSED(e), UNUSED(f), NOT_HERE;
}

#endif
