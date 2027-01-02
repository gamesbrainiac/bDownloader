/* The process in which an attempt runs. It may need nothing of the window system: then it starts without it, as the worker has to. */
#include "world.h"
#include <stdio.h>
#include <string.h>
#include <wchar.h>

int wmain(int argc, wchar_t **argv)
{
    static world here;
    WSADATA sockets;
    char name[64], say[ROOM] = "";
    DWORD done, got = 0;
    if (argc == 2 && !wcscmp(argv[1], L"seven")) return 7;
    if (argc == 2 && !wcscmp(argv[1], L"wait")) Sleep(INFINITE);
    if (argc == 2 && !wcscmp(argv[1], L"spin")) for (volatile int i = 0;; i++) { }
    if (argc == 2 && !wcscmp(argv[1], L"libraries")) {
        int found = window_libraries(say, sizeof say);
        say_and_end(found != 0, say);
    }
    if (argc != 3 || wcscmp(argv[1], L"try")) return 2;
    while (got < sizeof here && ReadFile(GetStdHandle(STD_INPUT_HANDLE), (char *)&here + got, sizeof here - got, &done, NULL) && done) got += done;
    snprintf(name, sizeof name, "%ls", argv[2]);
    const attempt *t = attempts;
    while (t->name && strcmp(t->name, name)) t++;
    if (got != sizeof here || !t->name) return 3;
    WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), "begun\n", 6, &done, NULL);
    WSAStartup(MAKEWORD(2, 2), &sockets);
    SetLastError(0);
    int did = t->run(&here, say);
    say_and_end(did, say);
}
