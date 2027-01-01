/* Opens a plugin file, and steps it with pages of three sizes: BINARY FILE. */
#include "engine.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <sys/resource.h>
static double now(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec * 1e6 + t.tv_nsec / 1e3;
}
#define DO(x)                                                                                                \
    do {                                                                                                     \
        const char *e_ = (x);                                                                                \
        if (e_) {                                                                                            \
            printf("FAILED %s: %s\n", #x, e_);                                                               \
            return 1;                                                                                        \
        }                                                                                                    \
    } while (0)
static char out[262145];
static const char *step(const char *js, size_t n, int64_t *len) {
    uint64_t p, o, r;
    uint32_t a[4] = {n, 16};
    const char *e;
    if ((e = eng_call("blood_alloc", "ii:i", a, &p))) return e;
    a[0] = 262144;
    if ((e = eng_call("blood_alloc", "ii:i", a, &o))) return e;
    size_t ms;
    uint8_t *m = eng_mem(&ms);
    if (!p || !o || p + n > ms || o + 262144 > ms) return "bad pointer";
    memcpy(m + p, js, n);
    uint32_t b[4] = {p, n, o, 262144};
    if ((e = eng_call("bd_step", "iiii:I", b, &r))) return e;
    *len = (int64_t)r;
    m = eng_mem(&ms);
    if (*len > 0) {
        memcpy(out, m + o, *len);
        out[*len] = 0;
    }
    uint32_t c[2] = {p, n};
    eng_call("blood_free", "ii:", c, &r);
    c[0] = o;
    c[1] = 262144;
    eng_call("blood_free", "ii:", c, &r);
    return 0;
}
static char *call(size_t n, size_t *len) {
    char *s = malloc(n + 500);
    *len = sprintf(s, "{\"task\":{\"Download\":{\"url\":\"https://sample.test/f/"
                      "1\"}},\"event\":{\"Answered\":{\"answer\":{\"status\":200,\"url\":\"https://"
                      "sample.test/f/1\",\"headers\":[],\"body\":\"");
    memset(s + *len, 'a', n);
    *len += n;
    *len += sprintf(s + *len, "\"}}},\"then\":\"page\",\"secrets\":[]}");
    return s;
}
int main(int c, char **v) {
    FILE *f = fopen(v[1], "rb");
    static uint8_t b[1 << 22];
    size_t n = fread(b, 1, sizeof b, f);
    int64_t steps = c > 2 ? atoll(v[2]) : 0;
    double t = now();
    DO(eng_load(b, n, 64 << 20, steps));
    double t1 = now();
    uint64_t r;
    if (!eng_runs_constructors) DO(eng_call("__wasm_call_ctors", ":", 0, &r));
    const char *st = "{\"task\":{\"Download\":{\"url\":\"https://sample.test/f/"
                     "1\"}},\"event\":\"Start\",\"then\":\"\",\"secrets\":[]}";
    int64_t len;
    DO(step(st, strlen(st), &len));
    double t2 = now();
    printf("load %.0f us, first call %.0f us, answer %lld: %.60s\n", t1 - t, t2 - t1, (long long)len, out);
    size_t sz[] = {100, 100000, 2000000};
    for (int i = 0; i < 3; i++) {
        size_t k;
        char *s = call(sz[i], &k);
        int N = i == 2 ? 8 : 40;
        t = now();
        for (int j = 0; j < N; j++) DO(step(s, k, &len));
        printf("  page %zu: %.2f ms  (%.40s)\n", sz[i], (now() - t) / N / 1000, out);
    }
    size_t ms;
    eng_mem(&ms);
    struct rusage u;
    getrusage(RUSAGE_SELF, &u);
    printf("  module memory %zu KB, rss %ld KB\n", ms / 1024, u.ru_maxrss);
    eng_free();
}
