/* What the probe prepares for the attempts, and tells each of them through its standard input. */
#include "start.h"
#include <stddef.h>
#include <stdint.h>

#define SECRET "the secret of bdownloader-trial"
#define WSECRET L"the secret of bdownloader-trial"
#define KEY L"Software\\bdownloader-trial"
#define PASSWORD L"bdownloader-trial"
#define COLOUR RGB(18, 52, 86)

typedef struct {
    /* Files with the secret in them, and files that do not exist yet. Empty if there is no such place. */
    wchar_t user[MAX_PATH], public[MAX_PATH], other[MAX_PATH], bare[MAX_PATH], share[MAX_PATH];
    wchar_t new_user[MAX_PATH], new_public[MAX_PATH], new_other[MAX_PATH], new_bare[MAX_PATH];
    wchar_t own_folder[MAX_PATH], own_storage[MAX_PATH], user_name[256];
    wchar_t home[MAX_PATH], self[MAX_PATH], pipe[MAX_PATH], memory[MAX_PATH];
    /* The names of the two pipes of a worker that the app has started, and those of the asked one itself, if it is such a worker. */
    wchar_t pipes[4][MAX_PATH];
    uint64_t open_file, window;
    uint32_t app, app_thread, other_worker, same_worker; /* the second is in the same container, if the app lets two share one */
    struct sockaddr_in local, own, distant, packet, listen;
    uint32_t sealed_size;
    uint8_t sealed[1024];
} world;

#define ROOM 20000
/* 1 if it worked. `say` has that much room: one line for the answer, and after it one for each thing that has to be read whole. */
typedef struct {
    const char *name;
    int (*run)(const world *w, char *say);
    const char *words;      /* what the container must refuse, or allow */
    enum { REFUSED, ALLOWED, NOTED } want;
} attempt;
extern const attempt attempts[];
/* The end of this process, with its last word. */
__declspec(noreturn) void say_and_end(int did, const char *say);
