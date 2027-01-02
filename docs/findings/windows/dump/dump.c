/* Crashes in the ways that the app could, to see whether Windows writes the memory of the program to a file.
 *
 *   dump plain KIND          crashes as a program that does nothing about it
 *   dump ours KIND           the same after the app's own bd_own_keep_memory
 *   dump remote KIND PID     has a running program crash, by a thread that is started inside it
 *
 * KIND: access (memory that is not there), abort (what C code calls when it gives up), failfast (what the system and the
 * compiler's checks use, and no program can catch). */
#include "../../../../apps/bdownloader/own.c"

#include <stdio.h>
#include <string.h>

static int remote(const char *kind, DWORD id)
{
    /* The libraries of Windows are at the same place in every process. */
    HMODULE c = LoadLibraryW(L"ucrtbase.dll");
    LPTHREAD_START_ROUTINE at = (LPTHREAD_START_ROUTINE)1;
    if (!strcmp(kind, "abort")) at = c ? (LPTHREAD_START_ROUTINE)(void (*)(void))GetProcAddress(c, "abort") : NULL;
    HANDLE process = OpenProcess(PROCESS_CREATE_THREAD | PROCESS_QUERY_INFORMATION | PROCESS_VM_OPERATION | PROCESS_VM_READ | PROCESS_VM_WRITE | SYNCHRONIZE, FALSE, id);
    HANDLE thread = at && process ? CreateRemoteThread(process, NULL, 0, at, NULL, 0, NULL) : NULL;
    DWORD code = 0;
    if (!thread || WaitForSingleObject(process, 20000) != WAIT_OBJECT_0 || !GetExitCodeProcess(process, &code)) {
        printf("it goes on, error %lu\n", GetLastError());
        return 1;
    }
    printf("it ended with code %lu\n", code);
    return 0;
}

int main(int count, char **args)
{
    if (count == 4 && !strcmp(args[1], "remote")) return remote(args[2], (DWORD)strtoul(args[3], NULL, 10));
    if (count != 3) return 2;
    /* Each program gets this from the one that started it. */
    SetErrorMode(0);
    if (!strcmp(args[1], "ours")) {
        int32_t failed = bd_own_keep_memory();
        printf("bd_own_keep_memory: %ld\n", (long)failed);
        fflush(stdout);
    }
    /* Not seen by the compiler, which would leave it out. */
    volatile intptr_t nowhere = count;
    if (!strcmp(args[2], "access")) *(volatile int *)nowhere = 1;
    if (!strcmp(args[2], "abort")) abort();
    if (!strcmp(args[2], "failfast")) __fastfail(7);
    return 2;
}
