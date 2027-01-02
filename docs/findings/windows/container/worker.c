/* The engine that we ship, as the worker for one plugin file: reads the file, its length in front, and says what came of it. It
 * opens no file unless it is confined. */
#include "start.h"
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct plugin plugin;
plugin *bd_wasm_open(const uint8_t *file, size_t size, uint32_t pages, uint8_t *err, size_t cap);
int64_t bd_wasm_sdk(plugin *p, uint8_t *err, size_t cap);
int64_t bd_wasm_call(plugin *p, int32_t which, const uint8_t *in, size_t in_size, uint8_t *out, size_t out_size, uint8_t *err, size_t cap);

/* In the place of pkg/wasm/rights.c: here the app has taken the rights, and the worker only looks. */
const char *bd_wasm_give_up_rights(void) { return confined(); }
/* In the place of WAMR's win_socket.c: the engine needs no network, and the container may not even let it ask for one. */
int init_winsock(void) { return 0; }
void deinit_winsock(void) { }

static uint8_t out[256 * 1024], err[200];

static int say(const char *what, const void *text, size_t size)
{
    DWORD done;
    HANDLE to = GetStdHandle(STD_OUTPUT_HANDLE);
    WriteFile(to, what, (DWORD)strlen(what), &done, NULL);
    WriteFile(to, text, (DWORD)size, &done, NULL);
    return 0;
}
static size_t get(void *to, size_t size)
{
    size_t got = 0;
    DWORD done;
    while (got < size && ReadFile(GetStdHandle(STD_INPUT_HANDLE), (char *)to + got, (DWORD)(size - got), &done, NULL) && done) got += done;
    return got;
}

int main(int argc, char **argv)
{
    (void)argv;
    if (argc > 1) {
        char names[240];
        int found = window_libraries(names, sizeof names);
        return say(found ? "yes " : "no ", names, strlen(names));
    }
    static const char call[] = "{\"task\":\"ListHosts\",\"event\":\"Start\"}";
    uint32_t size;
    if (get(&size, 4) != 4 || size > 32 << 20) return 3;
    uint8_t *file = malloc(size + 1);
    if (!file || get(file, size) != size) return 3;
    plugin *p = bd_wasm_open(file, size, 1024, err, sizeof err);
    if (!p || bd_wasm_sdk(p, err, sizeof err) < 0 || bd_wasm_call(p, 0, NULL, 0, out, sizeof out, err, sizeof err) < 0)
        return say("refused ", err, strlen((char *)err));
    int64_t length = bd_wasm_call(p, 1, (const uint8_t *)call, sizeof call - 1, out, sizeof out, err, sizeof err);
    if (length < 0) return say("fault ", err, strlen((char *)err));
    return say("answer ", out, (size_t)length);
}
