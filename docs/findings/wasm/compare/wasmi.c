const int eng_runs_constructors = 0;
#include "engine.h"
#include <wasm.h>
#include <wasmi.h>
#include <string.h>
static wasm_engine_t *e;
static wasmi_store_t *ws;
static wasm_store_t *s;
static wasm_module_t *m;
static wasm_instance_t *in;
static wasm_extern_vec_t ex;
static wasm_exporttype_vec_t et;
static wasm_memory_t *mem;
static char err[200];
static const char *msg(wasm_trap_t *t) {
    wasm_message_t k;
    wasm_trap_message(t, &k);
    size_t n = k.size < 199 ? k.size : 199;
    memcpy(err, k.data, n);
    err[n] = 0;
    return err;
}
const char *eng_load(const uint8_t *b, size_t n, uint64_t ml, int64_t steps) {
    wasm_config_t *c = wasm_config_new();
    (void)steps;
    e = wasm_engine_new_with_config(c);
    s = wasm_store_new(e);
    wasm_byte_vec_t v;
    wasm_byte_vec_new(&v, n, (const char *)b);
    m = wasm_module_new(s, &v);
    wasm_byte_vec_delete(&v);
    if (!m) return "invalid module";
    wasm_importtype_vec_t im;
    wasm_module_imports(m, &im);
    if (im.size) return "has imports";
    wasm_extern_vec_t none = WASM_EMPTY_VEC;
    wasm_trap_t *t = 0;
    in = wasm_instance_new(s, m, &none, &t);
    if (t) return msg(t);
    if (!in) return "no instance";
    wasm_instance_exports(in, &ex);
    wasm_module_exports(m, &et);
    for (size_t i = 0; i < ex.size; i++)
        if (wasm_extern_kind(ex.data[i]) == WASM_EXTERN_MEMORY) mem = wasm_extern_as_memory(ex.data[i]);
    return 0;
}
const char *eng_call(const char *name, const char *sig, const uint32_t *a, uint64_t *res) {
    for (size_t i = 0; i < ex.size; i++) {
        const wasm_name_t *n = wasm_exporttype_name(et.data[i]);
        if (n->size != strlen(name) || memcmp(n->data, name, n->size)) continue;
        wasm_val_t av[8];
        int k = 0;
        while (sig[k] != ':') {
            av[k] = (wasm_val_t)WASM_I32_VAL((int32_t)a[k]);
            k++;
        }
        wasm_val_t rv[1] = {WASM_INIT_VAL};
        wasm_val_vec_t A = {k, av}, R = {sig[k + 1] ? 1 : 0, rv};
        wasm_trap_t *t = wasm_func_call(wasm_extern_as_func(ex.data[i]), &A, &R);
        if (t) return msg(t);
        *res = 0;
        if (sig[k + 1] == 'I')
            *res = rv[0].of.i64;
        else if (sig[k + 1])
            *res = (uint32_t)rv[0].of.i32;
        return 0;
    }
    return "no such function";
}
uint8_t *eng_mem(size_t *z) {
    *z = wasm_memory_data_size(mem);
    return (uint8_t *)wasm_memory_data(mem);
}
void eng_free(void) {}
