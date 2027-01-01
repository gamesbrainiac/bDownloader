const int eng_runs_constructors = 0;
#include "engine.h"
#include <wasm3.h>
#include <m3_env.h>
#include <string.h>
static IM3Environment env;
static IM3Runtime rt;
static IM3Module mod;
const char *eng_load(const uint8_t *b, size_t n, uint64_t mem, int64_t steps) {
    env = m3_NewEnvironment();
    rt = m3_NewRuntime(env, 1 << 20, 0);
#ifdef LIMITS
    M3Result l = m3_SetResourceLimit(rt, c_m3Limit_MemoryBytes, mem);
    if (l) return l;
    if (steps > 0) {
        l = m3_SetResourceLimit(rt, c_m3Limit_GasUnits, steps);
        if (l) return l;
    }
#else
    rt->memoryLimit = (uint32_t)mem;
#endif
    M3Result r = m3_ParseModule(env, &mod, b, n);
    if (r) return r;
    r = m3_LoadModule(rt, mod);
    if (r) {
        m3_FreeModule(mod);
        return r;
    }
    r = m3_CompileModule(mod);
    if (r) return r;
    return m3_RunStart(mod);
}
const char *eng_call(const char *name, const char *sig, const uint32_t *a, uint64_t *res) {
    IM3Function f;
    M3Result r = m3_FindFunction(&f, rt, name);
    if (r) return r;
    const void *p[8];
    int n = 0;
    while (sig[n] != ':') {
        p[n] = &a[n];
        n++;
    }
    r = m3_Call(f, n, p);
    if (r) return r;
    *res = 0;
    if (sig[n + 1]) {
        const void *q[1] = {res};
        r = m3_GetResults(f, 1, q);
    }
    return r;
}
uint8_t *eng_mem(size_t *s) {
#ifdef LIMITS
    return m3_GetMemory(mod, s, 0);
#else
    uint32_t t;
    uint8_t *p = m3_GetMemory(rt, &t, 0);
    *s = t;
    return p;
#endif
}
void eng_free(void) {
    m3_FreeRuntime(rt);
    m3_FreeEnvironment(env);
}
