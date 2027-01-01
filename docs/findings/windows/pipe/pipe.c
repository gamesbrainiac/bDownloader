/* A named pipe for the command line. The private one is only for the user who made it.
 * The other one is open to everyone, and shows that the test with a second user can connect at all. */
#define WIN32_LEAN_AND_MEAN
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <aclapi.h>
#include <sddl.h>
#include <stdint.h>
#include <string.h>
#include <wchar.h>

enum { FOREIGN_OWNER = 200, WRONG_REPLY = 201 };

static const wchar_t *name_of(int32_t everyone) {
    return everyone ? L"\\\\.\\pipe\\bdownloader-trial-everyone" : L"\\\\.\\pipe\\bdownloader-trial-private";
}

/* The user of this process. `store` must be aligned and stay alive with the result. */
static PSID me(TOKEN_USER *store, DWORD size) {
    HANDLE token;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return NULL;
    BOOL ok = GetTokenInformation(token, TokenUser, store, size, &size);
    CloseHandle(token);
    return ok ? store->User.Sid : NULL;
}

typedef union { TOKEN_USER user; BYTE space[sizeof(TOKEN_USER) + SECURITY_MAX_SID_SIZE]; } user_store;

/* Waits for an operation on a pipe opened for overlapped use. 0 or a Windows error. */
static DWORD finish(HANDLE pipe, OVERLAPPED *op, BOOL started, DWORD ms, DWORD *count) {
    if (!started) {
        DWORD error = GetLastError();
        if (error == ERROR_PIPE_CONNECTED) return 0;
        if (error != ERROR_IO_PENDING) return error;
        if (WaitForSingleObject(op->hEvent, ms) != WAIT_OBJECT_0) {
            CancelIoEx(pipe, op);
            GetOverlappedResult(pipe, op, count, TRUE);
            return ERROR_TIMEOUT;
        }
    }
    return GetOverlappedResult(pipe, op, count, TRUE) ? 0 : GetLastError();
}

/* Answers clients for `seconds`. Gives how many it answered, or a Windows error as a negative number. */
int32_t bd_pipe_serve(int32_t everyone, int32_t seconds) {
    user_store store;
    PSID user = me(&store.user, sizeof store);
    LPWSTR sid = NULL;
    if (!user || !ConvertSidToStringSidW(user, &sid)) return -(int32_t)GetLastError();
    wchar_t rules[512];
    if (everyone) swprintf(rules, 512, L"D:P(A;;GA;;;WD)");
    else swprintf(rules, 512, L"O:%lsD:P(A;;GA;;;%ls)", sid, sid);
    LocalFree(sid);
    SECURITY_ATTRIBUTES security = { sizeof security, NULL, FALSE };
    if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(rules, SDDL_REVISION_1, &security.lpSecurityDescriptor, NULL))
        return -(int32_t)GetLastError();
    /* FIRST_PIPE_INSTANCE fails if another program took the name before us. */
    HANDLE pipe = CreateNamedPipeW(name_of(everyone),
        PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE | FILE_FLAG_OVERLAPPED,
        PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS, 1, 4096, 4096, 0, &security);
    DWORD error = pipe == INVALID_HANDLE_VALUE ? GetLastError() : 0;
    LocalFree(security.lpSecurityDescriptor);
    if (error) return -(int32_t)error;

    int32_t answered = 0;
    ULONGLONG end = GetTickCount64() + (ULONGLONG)seconds * 1000;
    HANDLE event = CreateEventW(NULL, TRUE, FALSE, NULL);
    for (;;) {
        ULONGLONG now = GetTickCount64();
        if (!event || now >= end) break;
        char text[16] = { 0 };
        DWORD n = 0;
        OVERLAPPED op = { 0 };
        op.hEvent = event;
        if (finish(pipe, &op, ConnectNamedPipe(pipe, &op), (DWORD)(end - now), &n)) break;
        memset(&op, 0, sizeof op); op.hEvent = event;
        if (!finish(pipe, &op, ReadFile(pipe, text, 4, NULL, &op), 3000, &n) && n == 4 && !memcmp(text, "ping", 4)) {
            memset(&op, 0, sizeof op); op.hEvent = event;
            if (!finish(pipe, &op, WriteFile(pipe, "pong", 4, NULL, &op), 3000, &n)) answered++;
            /* Wait until the client has read the reply and gone. */
            memset(&op, 0, sizeof op); op.hEvent = event;
            finish(pipe, &op, ReadFile(pipe, text, 1, NULL, &op), 3000, &n);
        }
        DisconnectNamedPipe(pipe);
    }
    if (event) CloseHandle(event);
    CloseHandle(pipe);
    return answered;
}

/* 0 if the app answered, a Windows error (5 is "access denied"), or one of the numbers above. */
int32_t bd_pipe_ask(int32_t everyone) {
    /* The server may not act as this user: it only learns who we are. */
    HANDLE pipe = CreateFileW(name_of(everyone), GENERIC_READ | GENERIC_WRITE, 0, NULL, OPEN_EXISTING,
        SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION, NULL);
    if (pipe == INVALID_HANDLE_VALUE) return (int32_t)GetLastError();
    int32_t result = 0;
    if (!everyone) {
        /* Another user could have taken the name first. Do not send such a server anything. */
        user_store store;
        PSID user = me(&store.user, sizeof store), owner = NULL;
        PSECURITY_DESCRIPTOR found = NULL;
        if (!user || GetSecurityInfo(pipe, SE_KERNEL_OBJECT, OWNER_SECURITY_INFORMATION, &owner, NULL, NULL, NULL, &found) ||
            !EqualSid(owner, user)) result = FOREIGN_OWNER;
        if (found) LocalFree(found);
    }
    char reply[4];
    DWORD n = 0;
    if (!result && !WriteFile(pipe, "ping", 4, &n, NULL)) result = (int32_t)GetLastError();
    if (!result && !ReadFile(pipe, reply, 4, &n, NULL)) result = (int32_t)GetLastError();
    if (!result && (n != 4 || memcmp(reply, "pong", 4))) result = WRONG_REPLY;
    CloseHandle(pipe);
    return result;
}
