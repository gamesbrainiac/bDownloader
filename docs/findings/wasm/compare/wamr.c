const int eng_runs_constructors = 1;
#include "engine.h"
#include <wasm_export.h>
#include <stdlib.h>
#include <string.h>
static wasm_module_t m;
static wasm_module_inst_t in;
static wasm_exec_env_t ee;
static char err[128];
static uint8_t *copy;
static int inited;
static int64_t steps_;
const char *eng_load(const uint8_t *b, size_t n, uint64_t mem, int64_t steps) {
    steps_ = steps;
    if (!inited) {
        RuntimeInitArgs a;
        memset(&a, 0, sizeof a);
        a.mem_alloc_type = Alloc_With_System_Allocator;
        if (!wasm_runtime_full_init(&a)) return "init";
        wasm_runtime_set_log_level(WASM_LOG_LEVEL_FATAL);
        inited = 1;
    }
    copy = malloc(n);
    memcpy(copy, b, n);
    m = wasm_runtime_load(copy, n, err, sizeof err);
    if (!m) return err;
    if (wasm_runtime_get_import_count(m)) return "has imports";
    InstantiationArgs ia = {1 << 20, 0, mem / 65536};
    in = wasm_runtime_instantiate_ex(m, &ia, err, sizeof err);
    if (!in) return err;
    ee = wasm_runtime_create_exec_env(in, 1 << 20);
    return 0;
}
const char *eng_call(const char *name, const char *sig, const uint32_t *a, uint64_t *res) {
    wasm_function_inst_t f = wasm_runtime_lookup_function(in, name);
    if (!f) return "no such function";
    uint32_t av[8] = {0};
    int n = 0;
    while (sig[n] != ':') {
        av[n] = a[n];
        n++;
    }
    if (steps_ > 0) wasm_runtime_set_instruction_count_limit(ee, (int)steps_);
    if (!wasm_runtime_call_wasm(ee, f, n, av)) return wasm_runtime_get_exception(in);
    *res = 0;
    if (sig[n + 1]) memcpy(res, av, sig[n + 1] == 'I' ? 8 : 4);
    return 0;
}
uint8_t *eng_mem(size_t *s) {
    wasm_memory_inst_t x = wasm_runtime_get_default_memory(in);
    *s = wasm_memory_get_cur_page_count(x) * wasm_memory_get_bytes_per_page(x);
    return wasm_memory_get_base_address(x);
}
void eng_free(void) {
    if (ee) wasm_runtime_destroy_exec_env(ee);
    if (in) wasm_runtime_deinstantiate(in);
    if (m) wasm_runtime_unload(m);
    free(copy);
    ee = 0;
    in = 0;
    m = 0;
}
