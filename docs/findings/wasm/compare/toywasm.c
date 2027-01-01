const int eng_runs_constructors = 0;
#include "engine.h"
#include <toywasm/exec_context.h>
#include <toywasm/instance.h>
#include <toywasm/load_context.h>
#include <toywasm/mem.h>
#include <toywasm/module.h>
#include <toywasm/name.h>
#include <toywasm/type.h>
#include <stdio.h>
static struct mem_context mc;
static struct module *m;
static struct instance *in;
static char err[200];
const char *eng_load(const uint8_t *b, size_t n, uint64_t mem, int64_t steps) {
    (void)steps;
    mem_context_init(&mc);
    if (mem_context_setlimit(&mc, mem)) return "limit";
    struct load_context l;
    load_context_init(&l, &mc);
    int r = module_create(&m, b, b + n, &l);
    if (r) {
        snprintf(err, 200, "%s", report_getmessage(&l.report));
        return err;
    }
    load_context_clear(&l);
    if (m->nimports) return "has imports";
    struct report rp;
    report_init(&rp);
    r = instance_create(&mc, m, &in, 0, &rp);
    if (r) {
        snprintf(err, 200, "%d %s", r, report_getmessage(&rp));
        return err;
    }
    return 0;
}
const char *eng_call(const char *name, const char *sig, const uint32_t *a, uint64_t *res) {
    uint32_t fi;
    struct name nm;
    set_name_cstr(&nm, name);
    if (module_find_export(m, &nm, EXTERNTYPE_FUNC, &fi)) return "no such function";
    const struct functype *ft = module_functype(m, fi);
    struct val v[8];
    int n = 0;
    while (sig[n] != ':') {
        v[n].u.i32 = a[n];
        n++;
    }
    struct exec_context e;
    exec_context_init(&e, in, &mc);
    int r = exec_push_vals(&e, &ft->parameter, v);
    if (r) return "push";
    r = instance_execute_func(&e, fi, &ft->parameter, &ft->result);
    r = instance_execute_handle_restart(&e, r);
    if (r) {
        snprintf(err, 200, "%d %s", r, report_getmessage(e.report));
        exec_context_clear(&e);
        return err;
    }
    *res = 0;
    if (sig[n + 1]) {
        exec_pop_vals(&e, &ft->result, v);
        *res = sig[n + 1] == 'I' ? v[0].u.i64 : v[0].u.i32;
    }
    exec_context_clear(&e);
    return 0;
}
uint8_t *eng_mem(size_t *s) {
    struct meminst *x = VEC_ELEM(in->mems, 0);
    *s = x->allocated;
    return x->data;
}
void eng_free(void) {}
