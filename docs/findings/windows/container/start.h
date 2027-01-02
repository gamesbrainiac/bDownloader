/* Starts a program with as few rights as Windows allows. If it holds, this is how the app would start a worker for plugin files. */
#define WIN32_LEAN_AND_MEAN
#undef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#include <winsock2.h>
#include <windows.h>

enum {
    CONTAINER = 1,      /* an AppContainer without capabilities */
    JOB = 2,            /* one process, little memory, no clipboard and windows of others, ends with the app */
    ONLY_PIPES = 4,     /* gets no other handle */
    LESS = 8,           /* does not belong to "all application packages" */
    NO_CHILD = 16,      /* Windows' ban on child processes, beside that of the job */
    NO_WINDOWS = 32,    /* no calls to the window system */
    NO_NEW_CODE = 64,   /* no memory that can be run, except from program files */
    OWN_LIBRARIES = 128,/* no libraries from servers or places of low trust, and no extensions */
    PROFILE = 256,      /* registers the container first */
    /* What its environment has beside the place of Windows. Windows may want them, and puts its own in their place. */
    LOCAL = 512,        /* LOCALAPPDATA, which is the folder of Windows and not the user's */
    TEMPORARY = 1024,   /* TEMP and TMP, the same */
    INHERITED = 2048,   /* the app's own environment: only to find out why a start fails */
    PLAIN = CONTAINER | JOB | ONLY_PIPES,
    TIGHT = PLAIN | LESS | NO_CHILD | NO_WINDOWS | NO_NEW_CODE | OWN_LIBRARIES,
};

typedef struct {
    HANDLE process, job, to, from; /* `to` is its standard input, `from` its standard output */
} started;

/* Which call failed last. */
extern const char *start_call;
/* 0, or the error of Windows: then nothing runs. `command` is changed by Windows. */
DWORD start(const wchar_t *program, wchar_t *command, int how, started *s);
/* Ends it, if it still runs, and closes everything. */
void stop(started *s);
/* Takes away what PROFILE made. */
void forget_profile(void);
/* The folder that a registered container has of its own, and where the registry names it. Empty if there is none. */
void own_places(wchar_t folder[MAX_PATH], wchar_t key[MAX_PATH]);
/* For the worker: NULL if this process is in such a container and job, or what is missing. */
const char *confined(void);
