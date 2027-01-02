/* Starts a program with as few rights as Windows allows. If it holds, this is how the app would start a worker for plugin files. */
#define WIN32_LEAN_AND_MEAN
#undef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#include <winsock2.h>
#include <windows.h>
#include <stdint.h>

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
    LOCKED = 4096,      /* takes the container's own folder away from it */
    OWN_DESKTOP = 8192, /* a desktop where nothing else is: only if NO_WINDOWS does not work */
    SECOND = 16384,     /* in a second container, as two workers at the same time would be */
    HELD = 32768,       /* does not run yet: only to see what the start alone makes */
    APP = 65536,        /* by the code of the app itself, which then decides all of the above */
    PLAIN = CONTAINER | JOB | ONLY_PIPES,
    TIGHT = PLAIN | LESS | NO_CHILD | NO_WINDOWS | NO_NEW_CODE | OWN_LIBRARIES | LOCKED,
};

typedef struct {
    DWORD number;
    HDESK desktop;
    HANDLE process, job, to, from; /* `to` is its standard input, `from` its standard output */
    int64_t app;        /* for APP, in the place of the last three: what the app knows it by */
} started;

/* Which call failed last. */
extern const char *start_call;
/* 0, or the error of Windows: then nothing runs. `command` is changed by Windows. */
DWORD start(const wchar_t *program, wchar_t *command, int how, started *s);
/* Ends it, if it still runs, and closes everything. */
void stop(started *s);
/* For APP, see app.c. */
DWORD app_start(const wchar_t *command, started *s);
int64_t app_write(const started *s, const void *from, size_t size);
int64_t app_read(const started *s, void *to, size_t room, DWORD ms);
int app_ended(const started *s);
void app_end(const started *s);
void app_lose(const started *s);
void app_stop(started *s);
/* The same, but the app's code hears that the process does not end. Gives what holds the number, which closes when the app ends. */
HANDLE app_stop_in_vain(started *s);
int app_forget(void);
const wchar_t *app_container(const started *s);
int app_numbers(void);
/* The names of its two pipes. */
void app_pipes(const started *s, wchar_t to[MAX_PATH], wchar_t from[MAX_PATH]);
/* Takes away what PROFILE made. */
void forget_profile(void);
/* The folder that a registered container has of its own, where the registry names it, and its place there. Empty if there is none. */
void own_places(wchar_t folder[MAX_PATH], wchar_t key[MAX_PATH], wchar_t storage[MAX_PATH]);
/* The same for the container with this name. */
void places_of(const wchar_t *name, wchar_t folder[MAX_PATH], wchar_t key[MAX_PATH], wchar_t storage[MAX_PATH]);
/* The folder above it, which Windows makes too. 0 if it is not one of ours. */
int package_folder(const wchar_t *own, wchar_t to[MAX_PATH]);
/* For the worker: NULL if this process is in such a container and job, or what is missing. */
const char *confined(void);
/* For the worker: the libraries of the window system that it has loaded, into `names`. Their number, or -1. */
int window_libraries(char *names, size_t size);
