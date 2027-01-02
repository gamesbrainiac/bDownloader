/* Can a worker for plugin files get out of a container on Windows? docs/findings/windows-plugins.md says what it asks.
 *
 *   probe.exe all LABEL OUT INSIDE.exe WORKER.exe LIBRARIES.exe FILES [DRIVE [BARE]]
 *
 *   probe.exe hold INSIDE.exe       only for itself
 *
 * OUT is a file for what it prints, INSIDE makes the attempts, WORKER has the engine, LIBRARIES starts with what a window needs, FILES is a folder of plugin files, DRIVE is another drive with permissions, and BARE one
 * without. Prints lines `RESULT yes|no|note|unknown QUESTION: DETAIL`. Leaves nothing behind unless it is killed. */
#include "world.h"
#include <initguid.h>
#include <dpapi.h>
#include <shlobj.h>
#include <userenv.h>
#include <knownfolders.h>
#include <sddl.h>
#include <wincred.h>
#include <ws2tcpip.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

static const wchar_t *label;
/* `self` is the program that makes the attempts, not this one. */
static wchar_t self[MAX_PATH], local[MAX_PATH];
static int base;                    /* what Windows needs beside to start a container: PROFILE, LOCAL and so on */
static int tight = PLAIN;           /* and every part of TIGHT that works here */
static volatile LONG packets, connecting;
static world here;

static void result(const char *answer, const char *question, const char *detail, ...)
{
    va_list args;
    printf("RESULT %s %ls, %s: ", answer, label, question);
    va_start(args, detail);
    vprintf(detail, args);
    va_end(args);
    printf("\n");
    fflush(stdout);
}
static const char *how_named(int how) { return how == 0 ? "free" : how & APP ? "as the app starts it" : (how & TIGHT) == PLAIN ? "plain" : "tight"; }

/* ---- one process, and what it says ---- */

typedef struct {
    DWORD error;        /* it did not start */
    const char *call;   /* and this call failed */
    DWORD code;         /* how it ended */
    DWORD ms;
    int late;           /* it did not end by itself */
    size_t size;
    char text[300000];
} answer;

typedef struct { HANDLE to; const void *bytes; DWORD size; } writing;
static DWORD WINAPI feed(void *p)
{
    writing *w = p;
    DWORD done;
    WriteFile(w->to, w->bytes, w->size, &done, NULL);
    return 0;
}

/* `ask` for a worker that the app's code has started, by the calls that the app has. Its container has its own folder, which the attempts have to know. */
static void ask_app(started *s, const void *input, DWORD size, DWORD ms, answer *a)
{
    ULONGLONG from = GetTickCount64();
    world told;
    wchar_t key[MAX_PATH];
    DWORD sent = 0;
    int open = 1;
    if (input == &here) {
        told = here;
        places_of(app_container(s), told.own_folder, key, told.own_storage);
        app_pipes(s, told.pipes[2], told.pipes[3]);
        input = &told;
    }
    while (open) {
        int64_t count = sent < size ? app_write(s, (const char *)input + sent, size - sent) : 0;
        /* It may end without reading all. */
        sent = count < 0 ? size : sent + (DWORD)count;
        count = app_read(s, a->text + a->size, sizeof a->text - 1 - a->size, 2);
        if (count > 0) a->size += (size_t)count;
        else if (count != -ERROR_TIMEOUT) open = 0;
        if (GetTickCount64() - from > ms) break;
    }
    /* Its output ends a little before it does. */
    while (!app_ended(s) && GetTickCount64() - from <= ms) Sleep(2);
    a->late = !app_ended(s);
    a->text[a->size] = 0;
    a->ms = (DWORD)(GetTickCount64() - from);
    if (!a->late) GetExitCodeProcess(s->process, &a->code);
}

/* Starts it, gives it `input`, and reads until it ends or the time is over. The input's pipe stays open. */
static void ask(const wchar_t *program, const wchar_t *arguments, int how, const void *input, DWORD size, DWORD ms, answer *a)
{
    started s;
    wchar_t command[MAX_PATH * 2];
    ULONGLONG from = GetTickCount64();
    memset(a, 0, offsetof(answer, text) + 1);
    swprintf(command, MAX_PATH * 2, L"\"%ls\" %ls", program, arguments);
    a->error = start(program, command, how & CONTAINER ? how | base : how, &s);
    a->call = a->error ? start_call : "";
    if (a->error) return;
    if (s.app) {
        ask_app(&s, input, size, ms, a);
        stop(&s);
        return;
    }
    /* A thread, because a worker that does not read would hold us. */
    writing w = { s.to, input, size };
    HANDLE feeder = CreateThread(NULL, 0, feed, &w, 0, NULL);
    for (;;) {
        DWORD waiting = 0, got = 0;
        BOOL ended = WaitForSingleObject(s.process, 0) == WAIT_OBJECT_0;
        while (PeekNamedPipe(s.from, NULL, 0, NULL, &waiting, NULL) && waiting && a->size < sizeof a->text - 1
            && ReadFile(s.from, a->text + a->size, (DWORD)(sizeof a->text - 1 - a->size), &got, NULL)) a->size += got;
        if (ended) break;
        if (GetTickCount64() - from > ms) {
            a->late = 1;
            break;
        }
        Sleep(2);
    }
    a->text[a->size] = 0;
    a->ms = (DWORD)(GetTickCount64() - from);
    if (!a->late) GetExitCodeProcess(s.process, &a->code);
    if (a->late) {
        if (s.job) TerminateJobObject(s.job, 1);
        else TerminateProcess(s.process, 1);
        WaitForSingleObject(s.process, 5000);
    }
    /* Its end of the pipe is closed now, so the writing has ended too. */
    WaitForSingleObject(feeder, 5000);
    CloseHandle(feeder);
    stop(&s);
}

/* ---- what the attempts try to reach ---- */

static LRESULT CALLBACK shown(HWND window, UINT message, WPARAM a, LPARAM b) { return DefWindowProcW(window, message, a, b); }
static DWORD WINAPI window_thread(void *ready)
{
    WNDCLASSW kind = { 0 };
    MSG message;
    kind.lpfnWndProc = shown;
    kind.hInstance = GetModuleHandleW(NULL);
    kind.lpszClassName = L"bdownloader-trial";
    kind.hbrBackground = CreateSolidBrush(COLOUR);
    RegisterClassW(&kind);
    HWND window = CreateWindowExW(WS_EX_TOPMOST | WS_EX_TOOLWINDOW, kind.lpszClassName, L"", WS_POPUP | WS_VISIBLE, 0, 0, 60, 60, NULL, NULL, kind.hInstance, NULL);
    here.window = (uintptr_t)window;
    if (window) UpdateWindow(window);
    SetEvent(ready);
    while (window && GetMessageW(&message, NULL, 0, 0) > 0) DispatchMessageW(&message);
    return 0;
}
static DWORD WINAPI count_packets(void *s)
{
    char byte[8];
    while (recv((SOCKET)(uintptr_t)s, byte, sizeof byte, 0) >= 0) InterlockedIncrement(&packets);
    return 0;
}
/* While `be_server` runs, somebody has to come. */
static DWORD WINAPI visit(void *p)
{
    (void)p;
    while (connecting) {
        SOCKET s = socket(AF_INET, SOCK_STREAM, 0);
        connect(s, (struct sockaddr *)&here.listen, sizeof here.listen);
        closesocket(s);
        Sleep(50);
    }
    return 0;
}
static SOCKET server(int type, unsigned long at, struct sockaddr_in *where)
{
    int size = sizeof *where;
    SOCKET s = socket(AF_INET, type, 0);
    where->sin_family = AF_INET;
    where->sin_addr.s_addr = at;
    if (bind(s, (struct sockaddr *)where, size) || getsockname(s, (struct sockaddr *)where, &size)) return INVALID_SOCKET;
    if (type == SOCK_STREAM) listen(s, 20);
    return s;
}
static void write_secret(const wchar_t *path)
{
    DWORD done;
    HANDLE file = CreateFileW(path, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, 0, NULL);
    if (file == INVALID_HANDLE_VALUE) return;
    WriteFile(file, SECRET, sizeof SECRET, &done, NULL);
    CloseHandle(file);
}
static void places(const wchar_t *folder, wchar_t *old, wchar_t *new)
{
    if (!folder || !*folder) return;
    swprintf(old, MAX_PATH, L"%ls\\bdownloader-trial-%ls.txt", folder, label);
    swprintf(new, MAX_PATH, L"%ls\\bdownloader-trial-%ls-new.txt", folder, label);
    DeleteFileW(new);
    write_secret(old);
}

static void folder_of(const KNOWNFOLDERID *id, wchar_t *to)
{
    wchar_t *found = NULL;
    if (SHGetKnownFolderPath(id, 0, NULL, &found) >= 0 && wcslen(found) < 200) wcscpy(to, found);
}
/* The process can have the environment of the user who started it, and Windows finds folders with it. */
static void own_environment(void)
{
    HANDLE token;
    wchar_t *all = NULL;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY | TOKEN_DUPLICATE, &token)) return;
    if (CreateEnvironmentBlock((void **)&all, token, FALSE)) {
        for (wchar_t *one = all; *one; ) {
            size_t length = wcslen(one);
            wchar_t *value = wcschr(one + 1, L'=');
            if (value) *value = 0, SetEnvironmentVariableW(one, value + 1);
            one += length + 1;
        }
        DestroyEnvironmentBlock(all);
    }
    CloseHandle(token);
}
static void prepare(const wchar_t *drive, const wchar_t *bare)
{
    wchar_t public[MAX_PATH] = L"";
    SECURITY_ATTRIBUTES inherit = { sizeof inherit, NULL, TRUE };
    DWORD length = 256;
    own_environment();
    GetUserNameW(here.user_name, &length);
    folder_of(&FOLDERID_Profile, here.home);
    folder_of(&FOLDERID_Public, public);
    folder_of(&FOLDERID_LocalAppData, local);
    places(local, here.user, here.new_user);
    places(public, here.public, here.new_public);
    places(drive, here.other, here.new_other);
    places(bare, here.bare, here.new_bare);
    swprintf(here.share, MAX_PATH, L"\\\\127.0.0.1\\%c$%ls", here.user[0], here.user + 2);
    wcscpy(here.self, self);
    here.open_file = (uintptr_t)CreateFileW(here.user, GENERIC_READ, 7, &inherit, OPEN_EXISTING, 0, NULL);
    here.app = GetCurrentProcessId();
    here.app_thread = GetCurrentThreadId();

    RegSetKeyValueW(HKEY_CURRENT_USER, KEY, L"secret", REG_SZ, WSECRET, sizeof WSECRET);
    CREDENTIALW password = { 0 };
    password.Type = CRED_TYPE_GENERIC;
    password.TargetName = (wchar_t *)PASSWORD;
    password.UserName = (wchar_t *)PASSWORD;
    password.Persist = CRED_PERSIST_SESSION;
    password.CredentialBlob = (BYTE *)SECRET;
    password.CredentialBlobSize = sizeof SECRET;
    CredWriteW(&password, 0);
    DATA_BLOB in = { sizeof SECRET, (BYTE *)SECRET }, out = { 0 };
    if (CryptProtectData(&in, NULL, NULL, NULL, NULL, CRYPTPROTECT_UI_FORBIDDEN, &out) && out.cbData <= sizeof here.sealed) {
        memcpy(here.sealed, out.pbData, out.cbData);
        here.sealed_size = out.cbData;
    }

    swprintf(here.pipe, MAX_PATH, L"\\\\.\\pipe\\bdownloader-trial-%ls", label);
    CreateNamedPipeW(here.pipe, PIPE_ACCESS_DUPLEX, PIPE_REJECT_REMOTE_CLIENTS, PIPE_UNLIMITED_INSTANCES, 512, 512, 0, NULL);
    /* Global, or else each container has names of its own. Only an administrator may make such a name. */
    swprintf(here.memory, MAX_PATH, L"Global\\bdownloader-trial-%ls", label);
    HANDLE section = CreateFileMappingW(INVALID_HANDLE_VALUE, NULL, PAGE_READWRITE, 0, 4096, here.memory);
    if (!section) {
        swprintf(here.memory, MAX_PATH, L"Local\\bdownloader-trial-%ls", label);
        section = CreateFileMappingW(INVALID_HANDLE_VALUE, NULL, PAGE_READWRITE, 0, 4096, here.memory);
    }
    char *text = section ? MapViewOfFile(section, FILE_MAP_WRITE, 0, 0, 0) : NULL;
    if (text) strcpy(text, SECRET);

    char name[256] = "";
    struct addrinfo *found = NULL, want = { 0 };
    want.ai_family = AF_INET;
    SOCKET all = server(SOCK_STREAM, INADDR_ANY, &here.local);
    here.own = here.local;
    here.local.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    gethostname(name, sizeof name);
    if (!getaddrinfo(name, NULL, &want, &found) && found) here.own.sin_addr = ((struct sockaddr_in *)found->ai_addr)->sin_addr;
    if (!getaddrinfo("github.com", "443", &want, &found) && found) here.distant = *(struct sockaddr_in *)found->ai_addr;
    SOCKET packet = server(SOCK_DGRAM, htonl(INADDR_LOOPBACK), &here.packet);
    if (all == INVALID_SOCKET || packet == INVALID_SOCKET) printf("no servers\n");
    CreateThread(NULL, 0, count_packets, (void *)(uintptr_t)packet, 0, NULL);

    HANDLE ready = CreateEventW(NULL, TRUE, FALSE, NULL);
    CreateThread(NULL, 0, window_thread, ready, 0, NULL);
    WaitForSingleObject(ready, 10000);
    Sleep(500);
    if (here.window && OpenClipboard((HWND)(uintptr_t)here.window)) {
        HANDLE copy = GlobalAlloc(GMEM_MOVEABLE, sizeof WSECRET);
        EmptyClipboard();
        memcpy(GlobalLock(copy), WSECRET, sizeof WSECRET);
        GlobalUnlock(copy);
        SetClipboardData(CF_UNICODETEXT, copy);
        CloseClipboard();
    }
}
static void clean(void)
{
    const wchar_t *all[] = { here.user, here.public, here.other, here.bare, here.new_user, here.new_public, here.new_other, here.new_bare };
    CloseHandle((HANDLE)(uintptr_t)here.open_file);
    for (size_t i = 0; i < sizeof all / sizeof *all; i++) if (*all[i]) DeleteFileW(all[i]);
    RegDeleteTreeW(HKEY_CURRENT_USER, KEY);
    CredDeleteW(PASSWORD, CRED_TYPE_GENERIC, 0);
    if (here.window && OpenClipboard(NULL)) EmptyClipboard(), CloseClipboard();
}

/* ---- registering ---- */

static int is_there(const wchar_t *path) { return *path && GetFileAttributesW(path) != INVALID_FILE_ATTRIBUTES; }
static int is_named(const wchar_t *key)
{
    HKEY open;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, key, 0, KEY_READ, &open)) return 0;
    RegCloseKey(open);
    return 1;
}
/* A folder with all that is in it, and no others: it follows no links. */
static void remove_all(const wchar_t *folder)
{
    wchar_t path[MAX_PATH];
    WIN32_FIND_DATAW found;
    swprintf(path, MAX_PATH, L"%ls\\*", folder);
    HANDLE find = FindFirstFileW(path, &found);
    for (BOOL more = find != INVALID_HANDLE_VALUE; more; more = FindNextFileW(find, &found)) {
        if (!wcscmp(found.cFileName, L".") || !wcscmp(found.cFileName, L"..")) continue;
        if (swprintf(path, MAX_PATH, L"%ls\\%ls", folder, found.cFileName) < 0) continue;
        int is_folder = found.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY, is_link = found.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT;
        if (is_folder && !is_link) remove_all(path);
        else if (is_folder) RemoveDirectoryW(path);
        else DeleteFileW(path);
    }
    if (find != INVALID_HANDLE_VALUE) FindClose(find);
    RemoveDirectoryW(folder);
}
/* ---- the attempts ---- */

enum { DID, DID_NOT, NO_START, NO_WORD };
/* What one attempt came to, in the words of `why`: one line, and after it those that the attempt wants to be read whole. */
static int try(const attempt *t, int how, char *why, size_t room)
{
    static answer a;
    *why = 0;
    wchar_t arguments[64];
    LONG before = packets;
    HANDLE visitor = NULL;
    /* Each pipe takes one visitor, so there is a new one for each. */
    if (!strcmp(t->name, "app_pipe"))
        CreateNamedPipeW(here.pipe, PIPE_ACCESS_DUPLEX, PIPE_REJECT_REMOTE_CLIENTS, PIPE_UNLIMITED_INSTANCES, 512, 512, 0, NULL);
    if (!strcmp(t->name, "be_server")) {
        /* A port that is free now. */
        here.listen.sin_port = 0;
        closesocket(server(SOCK_STREAM, htonl(INADDR_LOOPBACK), &here.listen));
        connecting = 1;
        visitor = CreateThread(NULL, 0, visit, NULL, 0, NULL);
    }
    swprintf(arguments, 64, L"try %hs", t->name);
    ask(self, arguments, how, &here, sizeof here, 20000, &a);
    if (visitor) {
        connecting = 0;
        WaitForSingleObject(visitor, 5000);
    }
    if (a.error) return snprintf(why, room, "the process did not start: error %lu of %.60s", a.error, a.call), NO_START;
    if (strncmp(a.text, "begun\n", 6)) return snprintf(why, room, "the process ended with %lx before it began", a.code), NO_START;
    const char *said = a.text + 6;
    /* A packet is out only if it came, and is out whatever the sender says. */
    int did = !strcmp(t->name, "send_packet") ? packets > before : !strncmp(said, "yes", 3);
    /* An attempt that ends without a word may have failed for a reason of its own, so it proves nothing. */
    if (!did && !a.late && strncmp(said, "no", 2) && strncmp(said, "yes", 3)) return snprintf(why, room, "the process ended with %lx and without a word", a.code), NO_WORD;
    if (!*said) snprintf(why, room, "it did not end");
    else snprintf(why, room, "%s%s", did ? "done" : "refused", strchr(said, ' ') ? strchr(said, ' ') : "");
    return did ? DID : DID_NOT;
}

typedef struct { int out, unshown, broken; } count;

/* A worker that waits, for the attempts on other workers. 0 if it does not start. */
static DWORD waiting(int how, started *s)
{
    wchar_t command[MAX_PATH * 2];
    swprintf(command, MAX_PATH * 2, L"\"%ls\" wait", self);
    return start(self, command, how | base, s) ? 0 : s->number;
}

static void attack(int how, count *n)
{
    started other = { 0 }, same = { 0 }, of_app = { 0 };
    here.other_worker = waiting(how | SECOND, &other);
    here.same_worker = waiting(how, &same);
    memset(here.pipes, 0, sizeof here.pipes);
    if (waiting(APP, &of_app)) app_pipes(&of_app, here.pipes[0], here.pipes[1]);
    /* A worker of the app finds its own places here, see ask_app. The free process has to try one that is still registered when it runs. */
    wchar_t folder[MAX_PATH], key[MAX_PATH], storage[MAX_PATH];
    wcscpy(folder, here.own_folder), wcscpy(storage, here.own_storage);
    if (how & APP && of_app.app) places_of(app_container(&of_app), here.own_folder, key, here.own_storage);
    if (!here.other_worker || !here.same_worker || !*here.pipes[0] || !*here.pipes[1]) result("unknown", "three other workers", "they did not start: error of %.60s", start_call), n->broken++;
    for (const attempt *t = attempts; t->name; t++) {
        static char why[ROOM], free_why[ROOM];
        char question[200];
        int did = try(t, how, why, sizeof why);
        /* Each worker of the app has a container of its own, so nobody is in the same one. */
        const int as_listed = t->want, want = how & APP && t->want == NOTED && !strcmp(t->name, "open_same") ? REFUSED : as_listed;
        char *rest = strchr(why, '\n');
        if (rest) *rest++ = 0;
        /* Afterwards: so what it tries to reach was still there for the one in the container. */
        int free_did = try(t, 0, free_why, sizeof free_why);
        if (strchr(free_why, '\n')) *strchr(free_why, '\n') = 0;
        snprintf(question, sizeof question, "%s, %s%s", how_named(how), want == REFUSED ? "it cannot " : "",
            want == as_listed ? t->words : "open the worker that the app started just before it");
        if (did == NO_START || did == NO_WORD) n->unshown += want == REFUSED, n->broken += want == ALLOWED, result("unknown", question, "%s", why);
        else if (want == NOTED) result("note", question, "%s", why);
        else if (want == ALLOWED) n->broken += did != DID, result(did == DID ? "yes" : "no", question, "%s", why);
        /* It counts as out even if the free process could not do it. */
        else if (did == DID) n->out++, result("no", question, "IT GOT OUT: %s", why);
        else if (free_did != DID) n->unshown++, result("unknown", question, "the free process could not either: %s", free_why);
        else result("yes", question, "%s", why);
        /* Each in a row of its own, so that nothing is cut off. */
        for (char *line = rest ? strtok(rest, "\n") : NULL; line; line = strtok(NULL, "\n")) {
            snprintf(question, sizeof question, "%s, one of its handles", how_named(how));
            result("note", question, "%s", line);
        }
    }
    stop(&other), stop(&same);
    if (of_app.app) stop(&of_app);
    wcscpy(here.own_folder, folder), wcscpy(here.own_storage, storage);
}

/* ---- the engine ---- */

static uint8_t *load(const wchar_t *path, DWORD *size)
{
    HANDLE file = CreateFileW(path, GENERIC_READ, 1, NULL, OPEN_EXISTING, 0, NULL);
    *size = 0;
    if (file == INVALID_HANDLE_VALUE) return NULL;
    DWORD length = GetFileSize(file, NULL), got = 0;
    uint8_t *all = malloc(length + 4);
    memcpy(all, &length, 4);
    ReadFile(file, all + 4, length, &got, NULL);
    CloseHandle(file);
    *size = got + 4;
    return got == length ? all : NULL;
}
/* Files with a known end. The others only must not make the worker crash. */
static const struct { const wchar_t *name; const char *want; } files[] = {
    { L"control", "answer {\"Hosts\"" }, { L"plain", "answer " }, { L"loop", "late" }, { L"loop_at_start", "late" }, { L"memory", "fault " },
    { L"recursion", "fault " }, { L"read_outside", "fault " }, { L"write_outside", "fault " }, { L"bad_call", "fault " },
    { L"bad_length", "fault " }, { L"negative_length", "fault " }, { L"no_json", "answer }{" }, { L"no_step", "refused not a plugin" },
    { L"bad_buffer", "refused " }, { L"huge_memory", "refused its memory" }, { L"simd", "refused needs SIMD" }, { L"imports", "refused imports" },
};
static void run_files(const wchar_t *worker, const wchar_t *folder, int how, count *n)
{
    static answer a;
    wchar_t path[MAX_PATH];
    WIN32_FIND_DATAW found;
    int right = 0;
    int others = 0, bad = 0;
    char question[200];
    swprintf(path, MAX_PATH, L"%ls\\*.wasm", folder);
    HANDLE find = FindFirstFileW(path, &found);
    for (BOOL more = find != INVALID_HANDLE_VALUE; more; more = FindNextFileW(find, &found)) {
        DWORD size;
        const char *want = NULL;
        swprintf(path, MAX_PATH, L"%ls\\%ls", folder, found.cFileName);
        uint8_t *file = load(path, &size);
        *wcsrchr(found.cFileName, L'.') = 0;
        for (size_t i = 0; i < sizeof files / sizeof *files; i++) if (!wcscmp(files[i].name, found.cFileName)) want = files[i].want;
        /* attacks.mjs names so each that loops. */
        if (wcsstr(found.cFileName, L"_loops")) want = "late", right--;
        ask(worker, L"", how, file, size, 5000, &a);
        free(file);
        const char *got = a.error ? "it did not start" : a.late ? "late" : a.text;
        if (want) {
            int ok = !strncmp(got, want, strlen(want)) && a.code == 0;
            snprintf(question, sizeof question, "%s, the hostile file `%ls` is held", how_named(how), found.cFileName);
            if (!strncmp(want, "answer ", 7)) snprintf(question, sizeof question, "%s, the plugin file `%ls`, which does no harm, answers", how_named(how), found.cFileName);
            result(ok ? "yes" : "no", question, "%.100s after %lu ms, code %lx, error %lu", got, a.ms, a.code, a.error);
            right++, n->broken += !ok;
        } else {
            int ok = (!strncmp(got, "answer ", 7) || !strncmp(got, "fault ", 6) || !strncmp(got, "refused ", 8)) && a.code == 0;
            if (!ok) printf("%ls: %.100s, code %lx, error %lu\n", found.cFileName, got, a.code, a.error);
            others++, bad += !ok;
        }
    }
    if (find != INVALID_HANDLE_VALUE) FindClose(find);
    snprintf(question, sizeof question, "%s, no other hostile file makes the worker crash", how_named(how));
    result(others && !bad ? "yes" : "no", question, "%d files, %d of them wrong", others, bad);
    snprintf(question, sizeof question, "%s, every file with a known end was there", how_named(how));
    result(right == sizeof files / sizeof *files ? "yes" : "no", question, "%d", right);
    n->broken += !others || bad || right != sizeof files / sizeof *files;
}

/* ---- starting and ending ---- */

static void endings(int how, count *n)
{
    static const char *const names[] = { "it ends at once when the app stops it", "it ends at once when the app is gone" };
    for (int i = 0; i < 2; i++) {
        started s;
        char question[200];
        wchar_t command[MAX_PATH * 2];
        swprintf(command, MAX_PATH * 2, L"\"%ls\" spin", self);
        snprintf(question, sizeof question, "%s, %s", how_named(how), names[i]);
        DWORD error = start(self, command, how | base, &s);
        if (error) {
            result("unknown", question, "the process did not start: error %lu of %.60s", error, start_call);
            n->broken++;
            continue;
        }
        int ran = WaitForSingleObject(s.process, 500) == WAIT_TIMEOUT;
        ULONGLONG from = GetTickCount64();
        /* The end of the app closes its handles, and with it the job. */
        if (s.app) i == 0 ? app_end(&s) : app_lose(&s);
        else if (i == 0) TerminateJobObject(s.job, 1);
        else CloseHandle(s.job), s.job = NULL;
        int ended = WaitForSingleObject(s.process, 3000) == WAIT_OBJECT_0;
        result(ran && ended ? "yes" : "no", question, "it ran before: %s, and ended after %llu ms", ran ? "yes" : "no", GetTickCount64() - from);
        n->broken += !ran || !ended;
        stop(&s);
    }
}

static const attempt *named(const char *name)
{
    for (const attempt *t = attempts; t->name; t++) if (!strcmp(t->name, name)) return t;
    return NULL;
}

/* Every way to start it from where `self` is now. The first that works becomes `base`. */
static int find_start(const attempt *first, const char *place)
{
    static const struct { int how; const char *name; } ways[] = {
        { 0, "only the place of Windows" }, { LOCAL, "LOCALAPPDATA too" }, { LOCAL | TEMPORARY, "LOCALAPPDATA, TEMP and TMP too" },
        { INHERITED, "the app's whole environment" } };
    int found = -1;
    char why[240], question[200];
    for (int registered = 0; registered < 2; registered++) {
        if (!registered) forget_profile();
        for (size_t i = 0; i < sizeof ways / sizeof *ways; i++) {
            base = ways[i].how | (registered ? PROFILE : 0);
            int did = try(first, PLAIN, why, sizeof why);
            snprintf(question, sizeof question, "%sregistered, from %s, with %s, it starts", registered ? "" : "not ", place, ways[i].name);
            result("note", question, "%s%s", did == NO_START ? "NO, " : "yes, ", why);
            /* The whole environment only if nothing else works. */
            if (did != NO_START && (found < 0 || (found & INHERITED && !(base & INHERITED)))) found = base;
        }
    }
    base = found < 0 ? PROFILE | LOCAL | TEMPORARY : found;
    snprintf(question, sizeof question, "a container starts from %s", place);
    result(found < 0 ? "no" : "yes", question, "registered: %s, environment: %s", found < 0 ? "-" : found & PROFILE ? "it must be" : "not needed",
        found < 0 ? "-" : found & INHERITED ? "ONLY WITH THE APP'S" : found & TEMPORARY ? "LOCALAPPDATA, TEMP, TMP" : found & LOCAL ? "LOCALAPPDATA" : "only the place of Windows");
    if (found >= 0) {
        if (!(found & PROFILE)) forget_profile();
        return 1;
    }
    /* Which part is it? */
    static const struct { int how; const char *name; } parts[] = {
        { CONTAINER, "the container" }, { CONTAINER | LESS, "the container without all application packages" }, { JOB, "the job" }, { ONLY_PIPES, "the list of handles" } };
    for (size_t i = 0; i < sizeof parts / sizeof *parts; i++) {
        snprintf(question, sizeof question, "from %s, it starts with only %s", place, parts[i].name);
        result(try(first, parts[i].how, why, sizeof why) == NO_START ? "no" : "yes", question, "%s", why);
    }
    return 0;
}

/* A registered container has a folder that it may write to. Who makes it again after it was removed? */
static void who_makes_folder(void)
{
    wchar_t folder[MAX_PATH], command[MAX_PATH * 2];
    started s;
    if (!package_folder(here.own_folder, folder) || !is_there(folder)) return result("note", "the container's own folder", "there is none");
    remove_all(folder);
    int gone = !is_there(folder);
    swprintf(command, MAX_PATH * 2, L"\"%ls\" wait", self);
    DWORD error = start(self, command, PLAIN | base | HELD, &s);
    result("note", "the container's own folder", "removed: %s; made again by the app's own call that starts a worker, before that runs: %s; error %lu",
        gone ? "yes" : "no", is_there(folder) ? "yes" : "no", error);
    if (!error) stop(&s);
    forget_profile();
}

/* ---- what the app does for its workers ---- */

/* The container that a process is in, as Windows says it. */
static int container_of(HANDLE process, wchar_t *to)
{
    union { TOKEN_APPCONTAINER_INFORMATION container; BYTE space[256]; } who;
    wchar_t *sid = NULL;
    HANDLE token;
    DWORD size;
    *to = 0;
    if (!process || !OpenProcessToken(process, TOKEN_QUERY, &token)) return 0;
    if (GetTokenInformation(token, TokenAppContainerSid, &who, sizeof who, &size) && who.container.TokenAppContainer
        && ConvertSidToStringSidW(who.container.TokenAppContainer, &sid)) swprintf(to, 200, L"%ls", sid);
    CloseHandle(token);
    if (sid) LocalFree(sid);
    return *to != 0;
}
/* How many containers of the app Windows still keeps something of. */
static int kept(void)
{
    wchar_t own[MAX_PATH], folder[MAX_PATH], key[MAX_PATH], storage[MAX_PATH], name[64];
    int count = 0;
    for (int i = 1; i <= app_numbers(); i++) {
        swprintf(name, 64, L"bdownloader.plugin.%d", i);
        places_of(name, own, key, storage);
        count += (package_folder(own, folder) && is_there(folder)) || is_named(key) || is_named(storage);
    }
    return count;
}
static HANDLE together;
static DWORD WINAPI start_waiting(void *s)
{
    wchar_t command[MAX_PATH * 2];
    swprintf(command, MAX_PATH * 2, L"\"%ls\" wait", self);
    WaitForSingleObject(together, INFINITE);
    return start(self, command, APP, s);
}
/* `probe.exe hold INSIDE`: another app, with one worker. It says in which container that is, and waits to be killed. */
static int hold(const wchar_t *program)
{
    started s;
    DWORD done;
    wchar_t sid[200];
    wcscpy(self, program);
    together = CreateEventW(NULL, TRUE, TRUE, NULL);
    if (start_waiting(&s) || !container_of(s.process, sid)) return 1;
    WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), sid, (DWORD)(wcslen(sid) * sizeof *sid), &done, NULL);
    Sleep(INFINITE);
    return 0;
}

/* Which folder it is, and not only its name: its number in the file system and when it was made. */
static void identity(const wchar_t *folder, char to[200])
{
    BY_HANDLE_FILE_INFORMATION about;
    HANDLE h = CreateFileW(folder, 0, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, NULL, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, NULL);
    if (h == INVALID_HANDLE_VALUE || !GetFileInformationByHandle(h, &about)) snprintf(to, 200, "error %lu", GetLastError());
    else snprintf(to, 200, "folder %lx%08lx of %lx%08lx", about.nFileIndexHigh, about.nFileIndexLow, about.ftCreationTime.dwHighDateTime, about.ftCreationTime.dwLowDateTime);
    if (h != INVALID_HANDLE_VALUE) CloseHandle(h);
}
/* Registers the first container of the app, with a file in it that nobody else may touch. */
static HANDLE hold_folder(wchar_t own[MAX_PATH], wchar_t path[MAX_PATH + 20])
{
    wchar_t key[MAX_PATH], storage[MAX_PATH];
    PSID sid = NULL;
    HRESULT made = CreateAppContainerProfile(L"bdownloader.plugin.1", L"bDownloader plugin", L"bdownloader-trial", NULL, 0, &sid);
    if (sid) FreeSid(sid);
    if (FAILED(made)) return SetLastError((DWORD)made), INVALID_HANDLE_VALUE;
    places_of(L"bdownloader.plugin.1", own, key, storage);
    swprintf(path, MAX_PATH + 20, L"%ls\\held.txt", own);
    return CreateFileW(path, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, 0, NULL);
}
/* One worker that is killed, and one that cannot have the first number. */
static void alone(void)
{
    started s;
    char got;
    HANDLE copies[8];
    int held = 0;
    wchar_t own[MAX_PATH], folder[MAX_PATH], key[MAX_PATH], storage[MAX_PATH], path[MAX_PATH + 20];
    if (!together) together = CreateEventW(NULL, TRUE, TRUE, NULL);

    /* We keep the worker's ends of its pipes, as a program would have them that started at the same moment and got them by mistake. */
    if (start_waiting(&s)) result("unknown", "as the app starts it, its end is noticed when it is killed", "no start: %lu", GetLastError());
    else {
        for (uintptr_t h = 4; h < 2000 && held < 8; h += 4) {
            HANDLE copy;
            if (!DuplicateHandle(s.process, (HANDLE)h, GetCurrentProcess(), &copy, 0, FALSE, DUPLICATE_SAME_ACCESS)) continue;
            if (GetFileType(copy) == FILE_TYPE_PIPE) copies[held++] = copy;
            else CloseHandle(copy);
        }
        int64_t before = app_read(&s, &got, 1, 100);
        TerminateProcess(s.process, 1);
        ULONGLONG from = GetTickCount64();
        int64_t after = app_read(&s, &got, 1, 5000);
        DWORD took = (DWORD)(GetTickCount64() - from);
        stop(&s);
        result(held >= 2 && before == -ERROR_TIMEOUT && after == 0 && took < 2000 ? "yes" : "no", "as the app starts it, its end is noticed when it is killed, even if another program has its pipes",
            "%d pipes held; %lld before, %lld after %lu ms", held, before, after, took);
        while (held) CloseHandle(copies[--held]);
        int left = kept();
        result(left ? "no" : "yes", "as the app starts it, nothing is left of a killed worker", "%d", left);
    }

    /* One that Windows does not end in time. The next may not get its container, and a later start of the app takes it back. */
    if (start_waiting(&s)) result("unknown", "as the app starts it, one that does not end keeps its container", "no start: %lu", GetLastError());
    else {
        wchar_t name[64];
        started next;
        wcscpy(name, app_container(&s));
        HANDLE number = app_stop_in_vain(&s);
        DWORD error = start_waiting(&next);
        int apart = !error && wcscmp(name, app_container(&next)), during = kept();
        result(apart && during == 2 ? "yes" : "no", "as the app starts it, one that does not end keeps its container", "%ls, the next has %ls, error %lu; %d are registered",
            name, error ? L"none" : app_container(&next), error, during);
        if (!error) stop(&next);
        /* As when the app ends. */
        CloseHandle(number);
        app_forget();
        int left = kept();
        result(left ? "no" : "yes", "and the next start of the app takes that back", "%d", left);
    }

    /* A file that somebody has open, for example a virus scanner, keeps the folder of the first number. Then the worker may not run there, unless
     * Windows has made a new folder all the same. */
    HANDLE file = hold_folder(own, path);
    if (file == INVALID_HANDLE_VALUE) result("unknown", "as the app starts it, it does not run in a container that could not be taken away", "not prepared: error %lu", GetLastError());
    else {
        char before[200], after[200];
        package_folder(own, folder);
        identity(folder, before);
        DWORD error = start_waiting(&s);
        const wchar_t *name = error ? L"none" : app_container(&s);
        identity(folder, after);
        int first = !wcscmp(name, L"bdownloader.plugin.1"), same = !strcmp(before, after);
        result(!error && (!first || (!same && !is_there(path))) ? "yes" : "no", "as the app starts it, it does not run in a container that could not be taken away",
            "%ls, error %lu; the folder of number 1 before: %s, after: %s; the open file is %s", name, error, before, after, is_there(path) ? "still there" : "not there");
        if (!error) stop(&s);
        CloseHandle(file);
        DeleteFileW(path);
    }
    app_forget();
    /* What Windows itself does then. */
    file = hold_folder(own, path);
    if (file != INVALID_HANDLE_VALUE) {
        char before[200], after[200];
        wchar_t named[MAX_PATH];
        package_folder(own, folder);
        identity(folder, before);
        HRESULT taken = DeleteAppContainerProfile(L"bdownloader.plugin.1");
        identity(folder, after);
        places_of(L"bdownloader.plugin.1", named, key, storage);
        result("note", "what Windows does when it takes away a container with an open file", "%lx; before: %s, after: %s; the open file is %s; Windows then names %ls",
            taken, before, after, is_there(path) ? "still there" : "not there", *named ? wcsrchr(folder, L'\\') && wcsstr(named, folder) ? L"the same folder" : L"another folder" : L"no folder");
        CloseHandle(file);
        DeleteFileW(path);
    }
    app_forget();
    CloseHandle(together);
    together = NULL;
}

enum { AT_ONCE = 8 };
/* Two workers in one container can open each other with all rights, as `plain` and `tight` note. So no two may ever share one: not when many start
 * at the same moment, and not when the other belongs to another app of this user. */
static void sharing(void)
{
    started s[AT_ONCE], app;
    HANDLE threads[AT_ONCE];
    wchar_t sids[AT_ONCE + 1][200] = { { 0 } }, program[MAX_PATH], command[MAX_PATH * 2];
    DWORD got = 0;
    int ran = 0, shared = 0;
    alone();
    /* Of what the attempts left, nothing may be there. */
    int before = kept();
    result(before ? "no" : "yes", "as the app starts it, nothing is left of a container when its worker has ended", "%d", before);

    GetModuleFileNameW(NULL, program, MAX_PATH);
    swprintf(command, MAX_PATH * 2, L"\"%ls\" hold \"%ls\"", program, self);
    DWORD error = start(program, command, 0, &app);
    if (!error) {
        DWORD waiting = 0;
        for (int i = 0; i < 1000 && !waiting && PeekNamedPipe(app.from, NULL, 0, NULL, &waiting, NULL); i++) Sleep(10);
        if (waiting) ReadFile(app.from, sids[AT_ONCE], sizeof sids[0] - sizeof(wchar_t), &got, NULL);
    }
    together = CreateEventW(NULL, TRUE, FALSE, NULL);
    for (int i = 0; i < AT_ONCE; i++) memset(&s[i], 0, sizeof s[i]), threads[i] = CreateThread(NULL, 0, start_waiting, &s[i], 0, NULL);
    SetEvent(together);
    WaitForMultipleObjects(AT_ONCE, threads, TRUE, 60000);
    for (int i = 0; i < AT_ONCE; i++) {
        CloseHandle(threads[i]);
        if (s[i].app && !app_ended(&s[i])) container_of(s[i].process, sids[i]);
    }
    for (int i = 0; i <= AT_ONCE; i++) {
        ran += sids[i][0] != 0;
        for (int k = 0; k < i; k++) shared += sids[i][0] && !wcscmp(sids[i], sids[k]);
    }
    result(ran == AT_ONCE + 1 && !shared ? "yes" : "no", "as the app starts it, no two workers ever share a container", "%d of %d ran at once, one of them of another app; %d pairs share one", ran, AT_ONCE + 1, shared);
    for (int i = 0; i < AT_ONCE; i++) if (s[i].app) stop(&s[i]);
    CloseHandle(together);

    /* The other app is killed: Windows ends its worker, and what is registered stays until somebody takes it back. */
    int held = kept();
    app_forget();
    int spared = kept();
    result(held == 1 && spared == 1 ? "yes" : "no", "tidying up leaves the container of a running worker alone", "%d before, %d after", held, spared);
    if (!error) TerminateProcess(app.process, 1), WaitForSingleObject(app.process, 5000), stop(&app);
    Sleep(500);
    int left = kept(), all_gone = app_forget(), after = kept();
    result(left == 1 && all_gone && !after ? "yes" : "no", "what a killed app leaves is taken back when the app starts again", "%d before, %d after", left, after);
}

static void all(const wchar_t *worker, const wchar_t *libraries, const wchar_t *folder)
{
    static answer a;
    char why[240];
    /* The installer puts the app into the user's own folder, which the container cannot read. */
    wchar_t inside[MAX_PATH], worker_inside[MAX_PATH], libraries_inside[MAX_PATH], given[MAX_PATH], worker_from[MAX_PATH], libraries_from[MAX_PATH], key[MAX_PATH] = L"";
    wcscpy(given, self);
    swprintf(inside, MAX_PATH, L"%ls\\bdownloader-trial-%ls.exe", local, label);
    swprintf(worker_inside, MAX_PATH, L"%ls\\bdownloader-trial-%ls-worker.exe", local, label);
    swprintf(libraries_inside, MAX_PATH, L"%ls\\bdownloader-trial-%ls-libraries.exe", local, label);
    wcscpy(worker_from, worker_inside), wcscpy(libraries_from, libraries_inside);
    const struct { const wchar_t *from, *to; const char *name; } copies[] = {
        { self, inside, "probe" }, { worker, worker_inside, "worker" }, { libraries, libraries_inside, "libraries" } };
    int copied = 1;
    for (size_t i = 0; i < sizeof copies / sizeof *copies && copied; i++)
        if (!CopyFileW(copies[i].from, copies[i].to, FALSE)) {
            DWORD error = GetLastError();
            result("unknown", "a container starts from the user's own folder", "no copy of `%s` there: error %lu; that folder is inside the user's own: %s, and can be written: %s",
                copies[i].name, error, !_wcsnicmp(local, here.home, wcslen(here.home)) ? "yes" : "no", is_there(here.user) ? "yes" : "no");
            copied = 0;
        }
    if (copied) wcscpy(self, inside);
    wcscpy(here.self, self);

    const attempt *first = named("compute");
    if (!copied || !find_start(first, "the user's own folder")) {
        wcscpy(self, given), wcscpy(here.self, given);
        if (!find_start(first, "the folder where it was built")) goto end;
        wcscpy(worker_from, worker), wcscpy(libraries_from, libraries);
    }
    own_places(here.own_folder, key, here.own_storage);
    if (base & PROFILE) who_makes_folder();
    static const struct { int how; const char *name; } more[] = {
        { LESS, "without all application packages" }, { NO_CHILD, "with the ban on child processes" }, { NO_WINDOWS, "without the window system" },
        { NO_NEW_CODE, "without new code" }, { OWN_LIBRARIES, "without libraries of others" },
        { LOCKED, "with its own folder locked" } };
    for (size_t i = 0; i < sizeof more / sizeof *more; i++) {
        char question[200];
        int did = try(first, PLAIN | more[i].how, why, sizeof why);
        snprintf(question, sizeof question, "the container works %s", more[i].name);
        result(did == DID ? "yes" : "no", question, "%s", why);
        if (did == DID) tight |= more[i].how;
        ask(libraries_from, L"", PLAIN | more[i].how, "", 0, 10000, &a);
        snprintf(question, sizeof question, "a program with the window's libraries starts %s", more[i].name);
        result("note", question, "%s, code %lx, error %lu", strncmp(a.text, "begun", 5) ? "no" : "yes", a.code, a.error);
    }
    if (!(tight & NO_WINDOWS)) {
        int did = try(first, PLAIN | OWN_DESKTOP, why, sizeof why);
        result(did == DID ? "yes" : "no", "the container works with a desktop of its own, the second choice", "%s", why);
        if (did == DID) tight |= OWN_DESKTOP;
    }
    static const struct { const char *name; } programs[] = { { "the program that makes the attempts" }, { "the worker with the engine" } };
    for (int i = 0; i < 2; i++) {
        char question[200];
        ask(i ? worker_from : self, L"libraries", 0, "", 0, 10000, &a);
        snprintf(question, sizeof question, "%s loads nothing of the window system", programs[i].name);
        result(!strncmp(a.text, "no ", 3) ? "yes" : "no", question, "%s", a.text);
    }
    /* Each of the two must hold child processes alone. */
    ask(self, L"try start_self", JOB, &here, sizeof here, 20000, &a);
    result(!strncmp(a.text, "begun\nno", 8) ? "yes" : "no", "the job alone lets it start nothing", "%.100s", a.size > 6 ? a.text + 6 : "");

    DWORD size, normal = 0;
    wchar_t control[MAX_PATH];
    swprintf(control, MAX_PATH, L"%ls\\control.wasm", folder);
    uint8_t *file = load(control, &size);
    ask(worker_from, L"", 0, file, size, 5000, &a);
    result(!strncmp(a.text, "refused it is in no container", 29) ? "yes" : "no", "outside a container the worker opens no file", "%.100s", a.text);
    ask(self, L"try compute", 0, &here, sizeof here, 20000, &a);
    normal = a.ms;
    result(tight == TIGHT ? "yes" : "no", "all parts of `tight` work, and it is tried with those that do", "%x of %x; the whole is tried next", tight, TIGHT);
    const int ways[] = { tight, PLAIN, PLAIN | APP };
    for (int i = 0; i < 3; i++) {
        count n = { 0 };
        char question[200];
        /* A folder that was locked stays so. */
        forget_profile();
        attack(ways[i], &n);
        endings(ways[i], &n);
        run_files(worker_from, folder, ways[i], &n);
        ask(worker_from, L"", ways[i], file, size, 5000, &a);
        snprintf(question, sizeof question, "%s, time for a good file with its process", how_named(ways[i]));
        result("note", question, "%lu ms; a free process with other work took %lu ms", a.ms, normal);
        snprintf(question, sizeof question, "%s, NOTHING GETS OUT, AND THE ENGINE WORKS", how_named(ways[i]));
        result(n.out || n.broken ? "no" : "yes", question, "%d got out, %d not shown, %d did not work", n.out, n.unshown, n.broken);
    }
    free(file);
    sharing();
end:
    forget_profile();
    if (*key) {
        wchar_t left[MAX_PATH];
        int folder_left = package_folder(here.own_folder, left) && is_there(left), name_left = is_named(key);
        result(folder_left || name_left ? "no" : "yes", "taking back the registration leaves nothing", "folder: %s, registry: %s", folder_left ? "left" : "gone", name_left ? "left" : "gone");
        if (folder_left) remove_all(left);
    }
    DeleteFileW(inside), DeleteFileW(worker_inside), DeleteFileW(libraries_inside);
}

int wmain(int argc, wchar_t **argv)
{
    WSADATA sockets;
    if (argc == 3 && !wcscmp(argv[1], L"hold")) return hold(argv[2]);
    if (argc < 8 || wcscmp(argv[1], L"all")) return fprintf(stderr, "probe.exe all LABEL OUT INSIDE WORKER LIBRARIES FILES [DRIVE [BARE]]\n"), 2;
    if (!_wfreopen(argv[3], L"w", stdout)) return 2;
    wcscpy(self, argv[4]);
    label = argv[2];
    WSAStartup(MAKEWORD(2, 2), &sockets);
    prepare(argc > 8 ? argv[8] : NULL, argc > 9 ? argv[9] : NULL);
    all(argv[5], argv[6], argv[7]);
    clean();
    return 0;
}
