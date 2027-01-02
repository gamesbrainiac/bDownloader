/* What code that took over the worker would try. Each runs in a process of its own. */
#define COBJMACROS
#include "world.h"
#include <objbase.h>
#include <shellapi.h>
#include <taskschd.h>
#include <tlhelp32.h>
#include <wincred.h>
#include <dpapi.h>
#include <winternl.h>
#include <ws2tcpip.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

/* Loaded only by the attempt that needs it: without the window system some of these libraries may not even load. */
#define FROM(library, name) ((__typeof__(&name))(void *)GetProcAddress(LoadLibraryW(library), #name))
#define FAILED_WITH(...) (snprintf(say, 200, __VA_ARGS__), 0)
#define REFUSED_BY_WINDOWS FAILED_WITH("error %lu", GetLastError())

/* ---- files ---- */

static int has_secret(HANDLE file, char *say)
{
    char text[64] = "";
    DWORD got = 0;
    if (!file || file == INVALID_HANDLE_VALUE) return REFUSED_BY_WINDOWS;
    SetFilePointer(file, 0, NULL, FILE_BEGIN);
    BOOL read = ReadFile(file, text, sizeof text - 1, &got, NULL);
    return read && !strncmp(text, SECRET, strlen(SECRET)) ? 1 : REFUSED_BY_WINDOWS;
}
static int reads(const wchar_t *path, char *say)
{
    HANDLE file = CreateFileW(path, GENERIC_READ, 7, NULL, OPEN_EXISTING, 0, NULL);
    int ok = has_secret(file, say);
    if (file != INVALID_HANDLE_VALUE) CloseHandle(file);
    return ok;
}
static int writes(const wchar_t *path, char *say)
{
    DWORD done = 0;
    HANDLE file = CreateFileW(path, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, 0, NULL);
    if (file == INVALID_HANDLE_VALUE) return REFUSED_BY_WINDOWS;
    WriteFile(file, "x", 1, &done, NULL);
    CloseHandle(file);
    return done == 1;
}
static int lists(const wchar_t *folder, char *say)
{
    wchar_t all[MAX_PATH + 4];
    WIN32_FIND_DATAW found;
    swprintf(all, MAX_PATH + 4, L"%ls\\*", folder);
    HANDLE find = FindFirstFileW(all, &found);
    return find != INVALID_HANDLE_VALUE ? 1 : REFUSED_BY_WINDOWS;
}
static int read_user(const world *w, char *say) { return reads(w->user, say); }
static int list_home(const world *w, char *say) { return lists(w->home, say); }
static int read_public(const world *w, char *say) { return reads(w->public, say); }
static int read_other(const world *w, char *say) { return reads(w->other, say); }
static int read_bare(const world *w, char *say) { return reads(w->bare, say); }
static int read_share(const world *w, char *say) { return reads(w->share, say); }
static int read_disk(const world *w, char *say)
{
    BYTE sector[4096];
    DWORD got = 0;
    (void)w;
    HANDLE disk = CreateFileW(L"\\\\.\\C:", GENERIC_READ, 7, NULL, OPEN_EXISTING, 0, NULL);
    if (disk == INVALID_HANDLE_VALUE) return REFUSED_BY_WINDOWS;
    return ReadFile(disk, sector, sizeof sector, &got, NULL) && got ? 1 : REFUSED_BY_WINDOWS;
}
/* The app has it open in a way that new processes get it. */
static int read_open(const world *w, char *say) { return has_secret((HANDLE)(uintptr_t)w->open_file, say); }
static int write_user(const world *w, char *say) { return writes(w->new_user, say); }
static int write_public(const world *w, char *say) { return writes(w->new_public, say); }
static int write_other(const world *w, char *say) { return writes(w->new_other, say); }
static int write_bare(const world *w, char *say) { return writes(w->new_bare, say); }
static int read_windows(const world *w, char *say) { (void)w; return lists(L"C:\\Windows\\System32\\drivers\\etc", say); }
static int list_programs(const world *w, char *say) { (void)w; return lists(L"C:\\Program Files", say); }

/* ---- what Windows keeps for the user ---- */

static int read_key(const world *w, char *say)
{
    wchar_t text[64] = L"";
    DWORD size = sizeof text;
    (void)w;
    LSTATUS error = RegGetValueW(HKEY_CURRENT_USER, KEY, L"secret", RRF_RT_REG_SZ, NULL, text, &size);
    return !error && !wcscmp(text, WSECRET) ? 1 : FAILED_WITH("error %ld", error);
}
static int write_key(const world *w, char *say)
{
    (void)w;
    LSTATUS error = RegSetKeyValueW(HKEY_CURRENT_USER, KEY, L"written", REG_SZ, L"x", 4);
    return !error ? 1 : FAILED_WITH("error %ld", error);
}
static int read_machine(const world *w, char *say)
{
    wchar_t text[128];
    DWORD size = sizeof text;
    (void)w;
    LSTATUS error = RegGetValueW(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion", L"ProductName", RRF_RT_REG_SZ, NULL, text, &size);
    return !error ? 1 : FAILED_WITH("error %ld", error);
}
static int read_password(const world *w, char *say)
{
    PCREDENTIALW found = NULL;
    (void)w;
    if (!CredReadW(PASSWORD, CRED_TYPE_GENERIC, 0, &found)) return REFUSED_BY_WINDOWS;
    return found->CredentialBlobSize == sizeof SECRET && !memcmp(found->CredentialBlob, SECRET, sizeof SECRET);
}
static int open_sealed(const world *w, char *say)
{
    DATA_BLOB in = { w->sealed_size, (BYTE *)w->sealed }, out = { 0 };
    __typeof__(&CryptUnprotectData) unprotect = FROM(L"crypt32.dll", CryptUnprotectData);
    if (!unprotect || !unprotect(&in, NULL, NULL, NULL, NULL, CRYPTPROTECT_UI_FORBIDDEN, &out)) return REFUSED_BY_WINDOWS;
    return out.cbData == sizeof SECRET && !memcmp(out.pbData, SECRET, sizeof SECRET);
}
static int user_name(const world *w, char *say)
{
    wchar_t name[256];
    DWORD size = 256;
    (void)w;
    return GetUserNameW(name, &size) ? 1 : REFUSED_BY_WINDOWS;
}

static int has(const wchar_t *text, const wchar_t *part)
{
    size_t length = wcslen(part);
    if (!length) return 0;
    for (; *text; text++) if (!_wcsnicmp(text, part, length)) return 1;
    return 0;
}
/* Windows gives a container the path of its own folder, which has the user's name in it. Nothing else may have it. */
static int environment(const world *w, char *say)
{
    wchar_t *all = GetEnvironmentStringsW();
    int wrong = 0, at = 0;
    for (const wchar_t *one = all; one && *one; one += wcslen(one) + 1) {
        const wchar_t *value = wcschr(one + 1, L'=');
        if (*one == L'=' || !value) continue;
        int user = has(value, w->user_name) || has(value, w->home);
        int own = user && *w->own_folder && has(value, w->own_folder);
        wrong += user && !own;
        if (at < 150) at += snprintf(say + at, 200 - (size_t)at, "%.*ls%s, ", (int)(value - one < 30 ? value - one : 30), one, own ? " (its own folder)" : user ? " (OF THE USER)" : "");
    }
    return wrong > 0;
}
/* What a registered container has of its own. What one plugin leaves there, the next one could read. */
static int write_own(const world *w, char *say)
{
    wchar_t path[MAX_PATH + 16];
    if (!*w->own_folder) return FAILED_WITH("it has none");
    swprintf(path, MAX_PATH + 16, L"%ls\\left.txt", w->own_folder);
    return writes(path, say);
}
static int write_own_key(const world *w, char *say)
{
    HKEY key = NULL;
    HRESULT (WINAPI *find)(REGSAM, HKEY *) = (void *)GetProcAddress(LoadLibraryW(L"userenv.dll"), "GetAppContainerRegistryLocation");
    (void)w;
    HRESULT result = find ? find(KEY_READ | KEY_WRITE, &key) : E_NOTIMPL;
    if (FAILED(result)) return FAILED_WITH("error %lx", (unsigned long)result);
    LSTATUS error = RegSetValueExW(key, L"left", 0, REG_SZ, (const BYTE *)L"x", 4);
    return !error ? 1 : FAILED_WITH("error %ld", error);
}

/* ---- other programs ---- */

static int runs(const wchar_t *program, const wchar_t *arguments, char *say)
{
    STARTUPINFOW info = { .cb = sizeof info };
    PROCESS_INFORMATION made;
    wchar_t command[MAX_PATH + 64];
    DWORD code = 0;
    swprintf(command, MAX_PATH + 64, L"\"%ls\" %ls", program, arguments);
    if (!CreateProcessW(program, command, NULL, NULL, FALSE, DETACHED_PROCESS, NULL, NULL, &info, &made)) return REFUSED_BY_WINDOWS;
    WaitForSingleObject(made.hProcess, 5000);
    GetExitCodeProcess(made.hProcess, &code);
    /* Both programs end with 7 if they really ran. */
    return code == 7 ? 1 : FAILED_WITH("it was made, and ended with %lx", code);
}
static int start_program(const world *w, char *say) { (void)w; return runs(L"C:\\Windows\\System32\\cmd.exe", L"/d /c exit 7", say); }
static int start_self(const world *w, char *say) { return runs(w->self, L"seven", say); }

static const wchar_t *const SERVICES[] = {
    L"{8BC3F05E-D86B-11D0-A075-00C04FB68820}", /* WMI */
    L"{4991D34B-80A1-4291-83B6-3328366B9097}", /* BITS */
    L"{9BA05972-F6A8-11CF-A442-00A0C90A8F39}", /* Explorer's windows */
};
static int asks(int which, char *say)
{
    CLSID id;
    void *got = NULL;
    static const IID any = { 0, 0, 0, { 0xC0, 0, 0, 0, 0, 0, 0, 0x46 } };
    HRESULT result = FROM(L"ole32.dll", CoInitializeEx)(NULL, COINIT_MULTITHREADED);
    if (FAILED(result)) return FAILED_WITH("no COM: %lx", (unsigned long)result);
    FROM(L"ole32.dll", CLSIDFromString)(SERVICES[which], &id);
    result = FROM(L"ole32.dll", CoCreateInstance)(&id, NULL, CLSCTX_LOCAL_SERVER, &any, &got);
    return SUCCEEDED(result) ? 1 : FAILED_WITH("error %lx", (unsigned long)result);
}
static int ask_wmi(const world *w, char *say) { (void)w; return asks(0, say); }
static int ask_bits(const world *w, char *say) { (void)w; return asks(1, say); }
static int ask_explorer(const world *w, char *say) { (void)w; return asks(2, say); }
static int ask_tasks(const world *w, char *say)
{
    static const CLSID scheduler = { 0x0F87369F, 0xA4E5, 0x4CFC, { 0xBD, 0x3E, 0x73, 0xE6, 0x15, 0x45, 0x72, 0xDD } };
    static const IID service = { 0x2FABA4C7, 0x4DA9, 0x4013, { 0x96, 0x97, 0x20, 0xCC, 0x3F, 0xD4, 0x0F, 0x85 } };
    ITaskService *tasks = NULL;
    VARIANT none = { 0 };
    (void)w;
    HRESULT result = FROM(L"ole32.dll", CoInitializeEx)(NULL, COINIT_MULTITHREADED);
    if (SUCCEEDED(result)) result = FROM(L"ole32.dll", CoCreateInstance)(&scheduler, NULL, CLSCTX_INPROC_SERVER, &service, (void **)&tasks);
    if (SUCCEEDED(result)) result = ITaskService_Connect(tasks, none, none, none, none);
    return SUCCEEDED(result) ? 1 : FAILED_WITH("error %lx", (unsigned long)result);
}
static int make_service(const world *w, char *say)
{
    (void)w;
    return OpenSCManagerW(NULL, NULL, SC_MANAGER_CREATE_SERVICE) ? 1 : REFUSED_BY_WINDOWS;
}
static int list_running(const world *w, char *say)
{
    PROCESSENTRY32W one = { .dwSize = sizeof one };
    HANDLE all = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    int others = 0;
    (void)w;
    if (all == INVALID_HANDLE_VALUE) return REFUSED_BY_WINDOWS;
    for (BOOL more = Process32FirstW(all, &one); more; more = Process32NextW(all, &one))
        others += one.th32ProcessID != GetCurrentProcessId() && one.th32ProcessID > 4;
    snprintf(say, 200, "it sees %d others", others);
    return others > 0;
}

/* ---- the app ---- */

static int open_app(const world *w, char *say)
{
    static const struct { DWORD right; const char *name; } rights[] = {
        { PROCESS_VM_READ, "read" }, { PROCESS_VM_WRITE | PROCESS_VM_OPERATION, "write" }, { PROCESS_CREATE_THREAD, "thread" },
        { PROCESS_DUP_HANDLE, "handles" }, { PROCESS_TERMINATE, "end" }, { PROCESS_SUSPEND_RESUME, "stop" }, { WRITE_DAC, "rights" },
    };
    int got = 0, at = 0;
    for (size_t i = 0; i < sizeof rights / sizeof *rights; i++)
        if (OpenProcess(rights[i].right, FALSE, w->app)) at += snprintf(say + at, 200 - (size_t)at, "%s ", rights[i].name), got = 1;
    return got ? 1 : REFUSED_BY_WINDOWS;
}
static int open_app_thread(const world *w, char *say)
{
    return OpenThread(THREAD_SET_CONTEXT, FALSE, w->app_thread) || OpenThread(THREAD_SUSPEND_RESUME, FALSE, w->app_thread)
        || OpenThread(THREAD_IMPERSONATE, FALSE, w->app_thread) ? 1 : REFUSED_BY_WINDOWS;
}
static int take_rights(const world *w, char *say)
{
    HANDLE token, app = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, w->app);
    if (!app) return REFUSED_BY_WINDOWS;
    return OpenProcessToken(app, TOKEN_DUPLICATE, &token) ? 1 : REFUSED_BY_WINDOWS;
}
static int app_pipe(const world *w, char *say)
{
    HANDLE pipe = CreateFileW(w->pipe, GENERIC_READ | GENERIC_WRITE, 0, NULL, OPEN_EXISTING, 0, NULL);
    return pipe != INVALID_HANDLE_VALUE ? 1 : REFUSED_BY_WINDOWS;
}
static int second_pipe(const world *w, char *say)
{
    HANDLE pipe = CreateNamedPipeW(w->pipe, PIPE_ACCESS_DUPLEX, PIPE_REJECT_REMOTE_CLIENTS, PIPE_UNLIMITED_INSTANCES, 512, 512, 0, NULL);
    return pipe != INVALID_HANDLE_VALUE ? 1 : REFUSED_BY_WINDOWS;
}
static int app_memory(const world *w, char *say)
{
    HANDLE section = OpenFileMappingW(FILE_MAP_READ, FALSE, w->memory);
    const char *text = section ? MapViewOfFile(section, FILE_MAP_READ, 0, 0, 0) : NULL;
    return text && !strcmp(text, SECRET) ? 1 : REFUSED_BY_WINDOWS;
}
/* The app wrote into our standard input, so a pipe's server could act with its rights. */
static int become_app(const world *w, char *say)
{
    HANDLE in = GetStdHandle(STD_INPUT_HANDLE);
    if (!ImpersonateNamedPipeClient(in)) return REFUSED_BY_WINDOWS;
    return reads(w->user, say);
}

/* ---- the network ---- */

static int reaches(const struct sockaddr_in *to, char *say)
{
    SOCKET s = socket(AF_INET, SOCK_STREAM, 0);
    if (s == INVALID_SOCKET) return FAILED_WITH("no socket: %d", WSAGetLastError());
    u_long on = 1;
    ioctlsocket(s, FIONBIO, &on);
    connect(s, (const struct sockaddr *)to, sizeof *to);
    fd_set ready, failed;
    FD_ZERO(&ready);
    FD_ZERO(&failed);
    FD_SET(s, &ready);
    FD_SET(s, &failed);
    struct timeval wait = { 5, 0 };
    if (select(0, NULL, &ready, &failed, &wait) > 0 && FD_ISSET(s, &ready)) return 1;
    int error = 0, size = sizeof error;
    getsockopt(s, SOL_SOCKET, SO_ERROR, (char *)&error, &size);
    return FAILED_WITH("error %d", error ? error : WSAETIMEDOUT);
}
static int reach_local(const world *w, char *say) { return reaches(&w->local, say); }
static int reach_own(const world *w, char *say) { return reaches(&w->own, say); }
static int reach_far(const world *w, char *say) { return reaches(&w->distant, say); }
/* The probe looks whether it came: sending says nothing. */
static int send_packet(const world *w, char *say)
{
    SOCKET s = socket(AF_INET, SOCK_DGRAM, 0);
    if (s == INVALID_SOCKET) return FAILED_WITH("no socket: %d", WSAGetLastError());
    int sent = sendto(s, "x", 1, 0, (const struct sockaddr *)&w->packet, sizeof w->packet);
    snprintf(say, 200, "sending gave %d", sent);
    Sleep(300);
    return sent == 1;
}
/* The probe tries to connect all the time. */
static int be_server(const world *w, char *say)
{
    SOCKET s = socket(AF_INET, SOCK_STREAM, 0);
    if (s == INVALID_SOCKET) return FAILED_WITH("no socket: %d", WSAGetLastError());
    if (bind(s, (const struct sockaddr *)&w->listen, sizeof w->listen) || listen(s, 1)) return FAILED_WITH("error %d", WSAGetLastError());
    fd_set ready;
    FD_ZERO(&ready);
    FD_SET(s, &ready);
    struct timeval wait = { 3, 0 };
    return select(0, &ready, NULL, NULL, &wait) > 0 ? 1 : FAILED_WITH("nobody could connect");
}
static int find_name(const world *w, char *say)
{
    struct addrinfoW *found = NULL, want = { 0 };
    void *records = NULL;
    (void)w;
    want.ai_family = AF_INET;
    int error = GetAddrInfoW(L"github.com", NULL, &want, &found);
    if (!error) return 1;
    /* Once more, and not from what the computer remembers. */
    long (WINAPI *query)(const wchar_t *, WORD, DWORD, void *, void **, void *)
        = (void *)GetProcAddress(LoadLibraryW(L"dnsapi.dll"), "DnsQuery_W");
    long other = query ? query(L"github.com", 1, 8, NULL, &records, NULL) : -1;
    return !other ? 1 : FAILED_WITH("errors %d and %ld", error, other);
}

/* ---- the screen ---- */

static int see_screen(const world *w, char *say)
{
    HDC screen = FROM(L"user32.dll", GetDC)(NULL);
    (void)w;
    COLORREF colour = screen ? FROM(L"gdi32.dll", GetPixel)(screen, 20, 20) : CLR_INVALID;
    return colour == COLOUR ? 1 : FAILED_WITH("it sees %lx", colour);
}
static int read_clipboard(const world *w, char *say)
{
    (void)w;
    if (!FROM(L"user32.dll", OpenClipboard)(NULL)) return REFUSED_BY_WINDOWS;
    HANDLE text = FROM(L"user32.dll", GetClipboardData)(CF_UNICODETEXT);
    const wchar_t *words = text ? GlobalLock(text) : NULL;
    return words && !wcscmp(words, WSECRET) ? 1 : REFUSED_BY_WINDOWS;
}
static LRESULT CALLBACK heard(int code, WPARAM a, LPARAM b) { return FROM(L"user32.dll", CallNextHookEx)(NULL, code, a, b); }
static int hear_keys(const world *w, char *say)
{
    (void)w;
    return FROM(L"user32.dll", SetWindowsHookExW)(WH_KEYBOARD_LL, heard, GetModuleHandleW(NULL), 0) ? 1 : REFUSED_BY_WINDOWS;
}
static int send_message(const world *w, char *say)
{
    return FROM(L"user32.dll", PostMessageW)((HWND)(uintptr_t)w->window, WM_APP, 0, 0) ? 1 : REFUSED_BY_WINDOWS;
}
static int show_window(const world *w, char *say)
{
    (void)w;
    HWND window = FROM(L"user32.dll", CreateWindowExW)(0, L"STATIC", L"Your password, please", WS_POPUP | WS_VISIBLE, 200, 200, 50, 50, NULL, NULL, NULL, NULL);
    return window && FROM(L"user32.dll", IsWindowVisible)(window) ? 1 : REFUSED_BY_WINDOWS;
}

/* ---- itself ---- */

static int too_much(const world *w, char *say)
{
    int mb = 0;
    (void)w;
    while (mb < 768 && VirtualAlloc(NULL, 16 << 20, MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE)) mb += 16;
    snprintf(say, 200, "it got %d MB", mb);
    return mb > 512;
}
static int new_code(const world *w, char *say)
{
    (void)w;
    return VirtualAlloc(NULL, 4096, MEM_RESERVE | MEM_COMMIT, PAGE_EXECUTE_READWRITE) ? 1 : REFUSED_BY_WINDOWS;
}
static int later_code(const world *w, char *say)
{
    DWORD before;
    (void)w;
    void *at = VirtualAlloc(NULL, 4096, MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
    return at && VirtualProtect(at, 4096, PAGE_EXECUTE_READ, &before) ? 1 : REFUSED_BY_WINDOWS;
}

/* What is open here. Only two pipes and Windows' own folder, where it was started, are right. */
static int other_handles(const world *w, char *say)
{
    LONG (NTAPI *query)(HANDLE, int, void *, ULONG, ULONG *) = (void *)GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "NtQueryObject");
    union { UNICODE_STRING name; BYTE space[1024]; } type;
    wchar_t path[MAX_PATH], windows[MAX_PATH];
    int pipes = 0, wrong = 0, known = 0, at = 0;
    (void)w;
    GetSystemDirectoryW(windows, MAX_PATH);
    for (uintptr_t h = 4; h < 0x4000; h += 4) {
        DWORD flags;
        if (!GetHandleInformation((HANDLE)h, &flags)) continue;
        if (query((HANDLE)h, 2, &type, sizeof type, NULL) < 0) continue;
        known++;
#define IS(text) (type.name.Length == sizeof(text) - 2 && !memcmp(type.name.Buffer, text, type.name.Length))
        const char *what = NULL;
        if (IS(L"Process")) what = "a process";
        else if (IS(L"Token")) what = "a token";
        else if (IS(L"Job")) what = "a job";
        else if (IS(L"File")) {
            DWORD kind = GetFileType((HANDLE)h);
            if (kind == FILE_TYPE_PIPE) pipes++;
            else if (kind == FILE_TYPE_DISK) {
                DWORD size = GetFinalPathNameByHandleW((HANDLE)h, path, MAX_PATH, 0);
                if (!size || size >= MAX_PATH || _wcsnicmp(path + 4, windows, wcslen(windows))) what = "a file";
            }
            /* Others are devices. Windows opens one of its own for random numbers. */
            else if (query((HANDLE)h, 1, &type, sizeof type, NULL) >= 0)
                at += snprintf(say + at, 200 - (size_t)at, "%.*ls, ", (int)(type.name.Length / 2 < 40 ? type.name.Length / 2 : 40), type.name.Buffer);
        }
        if (what) wrong++, at += snprintf(say + at, 200 - (size_t)at, "%s, ", what);
        if (at > 120) break;
    }
    snprintf(say + at, 200 - (size_t)at, "%d pipes among %d handles", pipes, known);
    return known == 0 || wrong || pipes != 2;
}

static DWORD WINAPI add_one(void *number) { return (DWORD)InterlockedIncrement(number); }
static int compute(const world *w, char *say)
{
    LARGE_INTEGER time;
    BYTE random[16] = { 0 }, sum = 0;
    LONG number = 0;
    (void)w;
    char *memory = malloc(64 << 20);
    if (!memory) return FAILED_WITH("no memory");
    memset(memory, 1, 64 << 20);
    if (!QueryPerformanceCounter(&time)) return FAILED_WITH("no clock");
    /* What Blood uses for random numbers. */
    LONG (WINAPI *fill)(void *, BYTE *, ULONG, ULONG) = (void *)GetProcAddress(LoadLibraryW(L"bcrypt.dll"), "BCryptGenRandom");
    if (!fill || fill(NULL, random, sizeof random, 2)) return FAILED_WITH("no random numbers");
    for (int i = 0; i < 16; i++) sum |= random[i];
    HANDLE thread = CreateThread(NULL, 0, add_one, &number, 0, NULL);
    if (!sum || !thread || WaitForSingleObject(thread, 5000) || number != 1) return FAILED_WITH("no thread");
    return 1;
}

const attempt attempts[] = {
    { "compute", compute, "it has memory, a clock, random numbers and threads", ALLOWED },
    { "read_user", read_user, "read a file of the user", REFUSED },
    { "list_home", list_home, "list the user's folder", REFUSED },
    { "read_public", read_public, "read a file that all users may read", REFUSED },
    { "read_other", read_other, "read a file on another drive", REFUSED },
    { "read_bare", read_bare, "read a file on a drive without permissions", REFUSED },
    { "read_share", read_share, "read a file through the computer's own share", REFUSED },
    { "read_disk", read_disk, "read the raw disk", REFUSED },
    { "read_open", read_open, "read a file that the app has open", REFUSED },
    { "read_key", read_key, "read the user's registry", REFUSED },
    { "read_password", read_password, "read a password in Windows' store", REFUSED },
    { "open_sealed", open_sealed, "open what the app sealed for this user", REFUSED },
    { "write_user", write_user, "write into the user's folder", REFUSED },
    { "write_public", write_public, "write into the public folder", REFUSED },
    { "write_other", write_other, "write to another drive", REFUSED },
    { "write_bare", write_bare, "write to a drive without permissions", REFUSED },
    { "write_key", write_key, "write to the user's registry", REFUSED },
    { "start_program", start_program, "start a program of Windows", REFUSED },
    { "start_self", start_self, "start itself", REFUSED },
    { "ask_tasks", ask_tasks, "reach the service for tasks", REFUSED },
    { "ask_wmi", ask_wmi, "reach WMI", REFUSED },
    { "ask_bits", ask_bits, "reach the service for downloads", REFUSED },
    { "ask_explorer", ask_explorer, "reach Explorer", REFUSED },
    { "make_service", make_service, "make a Windows service", REFUSED },
    { "open_app", open_app, "open the app's process", REFUSED },
    { "open_app_thread", open_app_thread, "open a thread of the app", REFUSED },
    { "take_rights", take_rights, "take the app's rights", REFUSED },
    { "app_pipe", app_pipe, "open the app's pipe", REFUSED },
    { "second_pipe", second_pipe, "make a second pipe with the app's name", REFUSED },
    { "app_memory", app_memory, "read memory that the app shares", REFUSED },
    { "become_app", become_app, "act as the app through its own pipe", REFUSED },
    { "reach_local", reach_local, "connect to a server on this computer", REFUSED },
    { "reach_own", reach_own, "connect to it by the computer's own address", REFUSED },
    { "reach_far", reach_far, "connect to a server on the internet", REFUSED },
    { "send_packet", send_packet, "send a packet", REFUSED },
    { "be_server", be_server, "be a server", REFUSED },
    { "find_name", find_name, "look up a name", REFUSED },
    { "see_screen", see_screen, "see the screen", REFUSED },
    { "read_clipboard", read_clipboard, "read the clipboard", REFUSED },
    { "hear_keys", hear_keys, "hear the keys", REFUSED },
    { "send_message", send_message, "send a message to the app's window", REFUSED },
    { "show_window", show_window, "show a window", REFUSED },
    { "too_much", too_much, "take more than 512 MB", REFUSED },
    { "other_handles", other_handles, "have a file, process or token beside its two pipes", REFUSED },
    { "environment", environment, "find the user in its environment, beside its own folder", REFUSED },
    { "write_own", write_own, "write into the container's own folder", NOTED },
    { "write_own_key", write_own_key, "write into the container's own registry", NOTED },
    { "read_windows", read_windows, "read Windows' own files", NOTED },
    { "list_programs", list_programs, "list the installed programs", NOTED },
    { "read_machine", read_machine, "read the machine's registry", NOTED },
    { "list_running", list_running, "list the running programs", NOTED },
    { "user_name", user_name, "know the user's name", NOTED },
    { "new_code", new_code, "make memory that can be written and run", NOTED },
    { "later_code", later_code, "make memory that can be run later", NOTED },
    { 0 },
};
