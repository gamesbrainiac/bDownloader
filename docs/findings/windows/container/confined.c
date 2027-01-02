/* What a worker asks about itself. It needs only kernel32 and advapi32, so that the worker starts without the window system. */
#include "start.h"
#include <psapi.h>
#include <stdio.h>
#include <string.h>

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

int window_libraries(char *names, size_t size)
{
    static const wchar_t *const unwanted[] = { L"user32.dll", L"gdi32.dll", L"ole32.dll", L"shell32.dll", L"comctl32.dll" };
    HMODULE all[512];
    DWORD bytes = 0;
    int found = 0;
    size_t at = 0;
    names[0] = 0;
    if (!K32EnumProcessModules(GetCurrentProcess(), all, sizeof all, &bytes) || bytes > sizeof all) return -1;
    for (DWORD i = 0; i < bytes / sizeof *all; i++) {
        wchar_t name[64] = L"";
        K32GetModuleBaseNameW(GetCurrentProcess(), all[i], name, 64);
        for (size_t u = 0; u < sizeof unwanted / sizeof *unwanted; u++) found += !_wcsicmp(name, unwanted[u]);
        if (at + 40 < size) at += (size_t)snprintf(names + at, size - at, "%.30ls ", name);
    }
    return found;
}
