/* Starts a worker with the app's own code, pkg/windows/contained.c, and not with a copy of it. So what is tried here is what the app does. */
#include "start.h"

/* Nobody can make a process that does not end. So one wait of the app's code can be told so, and all others go on to Windows. */
static HANDLE endless;
static DWORD wait_or_not(HANDLE h, DWORD ms) { return endless && h == endless ? WAIT_TIMEOUT : WaitForSingleObject(h, ms); }
#define WaitForSingleObject wait_or_not
#include "../../../../pkg/windows/contained.c"
#undef WaitForSingleObject

static worker *of(const started *s) { return (worker *)(intptr_t)s->app; }

DWORD app_start(const wchar_t *command, started *s)
{
    char line[2048];
    int size = WideCharToMultiByte(CP_UTF8, 0, command, (int)wcslen(command), line, sizeof line, NULL, NULL);
    memset(s, 0, sizeof *s);
    start_call = "bd_windows_contain";
    /* The app's own limit, WORKER_MEMORY in apps/bdownloader/engine.blood. */
    int64_t made = size > 0 ? bd_windows_contain((const uint8_t *)line, (size_t)size, 536870912) : -ERROR_INVALID_PARAMETER;
    if (made < 0) return (DWORD)-made;
    s->app = made;
    s->process = of(s)->process;
    s->number = GetProcessId(s->process);
    return 0;
}
int64_t app_write(const started *s, const void *from, size_t size) { return bd_windows_contained_write(s->app, from, size); }
int64_t app_read(const started *s, void *to, size_t room, DWORD ms) { return bd_windows_contained_read(s->app, to, room, ms); }
int app_ended(const started *s) { return bd_windows_contained_ended(s->app) != 0; }
void app_end(const started *s) { TerminateJobObject(of(s)->job, 1); }
/* As when the app is gone: Windows then closes its handles. */
void app_lose(const started *s) { shut(&of(s)->job); }
void app_stop(started *s)
{
    bd_windows_contained_stop(s->app);
    memset(s, 0, sizeof *s);
}
HANDLE app_stop_in_vain(started *s)
{
    HANDLE number = of(s)->number;
    endless = s->process;
    app_stop(s);
    endless = NULL;
    return number;
}
int app_forget(void) { return bd_windows_forget_containers() == 0; }
const wchar_t *app_container(const started *s) { return of(s)->name; }
int app_numbers(void) { return CONTAINERS; }
static void pipe_name(HANDLE pipe, wchar_t to[MAX_PATH])
{
    union { FILE_NAME_INFO name; BYTE space[2 * MAX_PATH]; } found = { 0 };
    *to = 0;
    if (GetFileInformationByHandleEx(pipe, FileNameInfo, &found, sizeof found - 2)) swprintf(to, MAX_PATH, L"\\\\.\\pipe%ls", found.name.FileName);
}
void app_pipes(const started *s, wchar_t to[MAX_PATH], wchar_t from[MAX_PATH])
{
    pipe_name(of(s)->to, to);
    pipe_name(of(s)->from, from);
}
