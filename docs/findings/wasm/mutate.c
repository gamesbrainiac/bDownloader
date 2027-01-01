/* Changes single bits of a plugin file and runs each result in the engine: FILE SEED COUNT. The first file
 * is not changed and must answer, or the rest says nothing. mutate.sh builds it with AddressSanitizer. */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
typedef struct plugin plugin;
plugin *bd_wasm_open(const uint8_t *, size_t, uint32_t, int32_t, uint8_t *, size_t);
int64_t bd_wasm_call(plugin *, int32_t, const uint8_t *, size_t, uint8_t *, size_t, uint8_t *, size_t);
void bd_wasm_close(plugin *);
int main(int c, char **v) {
    unsigned seed = atoi(v[2]);
    int N = atoi(v[3]);
    static uint8_t b[1 << 20], m[1 << 20], out[262144], err[200];
    FILE *f = fopen(v[1], "rb");
    size_t n = fread(b, 1, sizeof b, f);
    srand(seed);
    if (c != 4 || n == 0) return 2;
    int opened = 0, ran = 0;
    const char *js = "{\"task\":{\"Download\":{\"url\":\"https://sample.test/f/"
                     "1\"}},\"event\":\"Start\",\"then\":\"\",\"secrets\":[]}";
    for (int i = 0; i < N; i++) {
        memcpy(m, b, n);
        int k = i ? 1 + rand() % 2 : 0;
        for (int j = 0; j < k; j++) {
            size_t a = (rand() % 3) ? (size_t)rand() % n : (size_t)rand() % 4000;
            m[a % n] ^= (uint8_t)(1u << (rand() % 7));
        }
        size_t z = (!i || rand() % 20) ? n : (size_t)rand() % n;
        alarm(20);
        plugin *p = bd_wasm_open(m, z, 1024, 2000000, err, 200);
        if (!p) {
            if (i == 0) return printf("the unchanged file: %s\n", err), 1;
            continue;
        }
        opened++;
        if (bd_wasm_call(p, 0, 0, 0, out, sizeof out, err, 200) > 0 &&
            bd_wasm_call(p, 1, (const uint8_t *)js, strlen(js), out, sizeof out, err, 200) > 0)
            ran++;
        else if (i == 0)
            return printf("the unchanged file does not answer: %s\n", err), 1;
        bd_wasm_close(p);
    }
    printf("seed %u: %d files, %d opened, %d answered\n", seed, N, opened, ran);
}
