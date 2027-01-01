/* The few functions that pkg/wasm needs of WAMR. The module's memory is only ever reached through
 * wasm_runtime_validate_app_addr, so a wrong address from the module is an error and not an access. */
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "platform_api_vmcore.h"
#include "rights.h"
#include "wasm_export.h"

#define STACK (1024 * 1024)

typedef struct {
    uint8_t *file;
    wasm_module_t module;
    wasm_module_inst_t instance;
    wasm_exec_env_t env;
    wasm_function_inst_t alloc, release, sdk, manifest, step;
} plugin;

/* WAMR prints some failures to the standard output, which is the worker's pipe to the app. */
int bd_wasm_print(const char *format, va_list args)
{
    (void)format, (void)args;
    return 0;
}

/* All that the engine takes for a file, apart from the file's own memory: its code, tables and variables. A small file can
 * ask for gigabytes of these, and macOS has no limit for a process. The size of each piece is in front of it. */
#define ENGINE_MEMORY (256u * 1024 * 1024)
#define FRONT 16
static size_t taken;

static void *more(void *old, unsigned int size)
{
    uint8_t *from = old ? (uint8_t *)old - FRONT : NULL;
    size_t before = from ? *(size_t *)from : 0;
    if (size > ENGINE_MEMORY - (taken - before)) return NULL;
    uint8_t *at = realloc(from, (size_t)size + FRONT);
    if (!at) return NULL;
    *(size_t *)at = size;
    taken = taken - before + size;
    return at + FRONT;
}
static void *fresh(unsigned int size) { return more(NULL, size); }
static void give_back(void *old)
{
    if (!old) return;
    taken -= *(size_t *)((uint8_t *)old - FRONT);
    free((uint8_t *)old - FRONT);
}

static void say(uint8_t *err, size_t cap, const char *why)
{
    if (cap) snprintf((char *)err, cap, "%s", why && *why ? why : "no reason given");
}

void bd_wasm_close(plugin *p)
{
    if (p->env) wasm_runtime_destroy_exec_env(p->env);
    if (p->instance) wasm_runtime_deinstantiate(p->instance);
    if (p->module) wasm_runtime_unload(p->module);
    free(p->file);
    free(p);
}

/* The function with this type, such as "ii:I". i is i32, I is i64. */
static wasm_function_inst_t find(plugin *p, const char *name, const char *type)
{
    wasm_function_inst_t f = wasm_runtime_lookup_function(p->instance, name);
    wasm_valkind_t got[8];
    const char *colon = strchr(type, ':');
    uint32_t params = (uint32_t)(colon - type), results = (uint32_t)strlen(colon + 1);
    if (!f || wasm_func_get_param_count(f, p->instance) != params || wasm_func_get_result_count(f, p->instance) != results)
        return NULL;
    wasm_func_get_param_types(f, p->instance, got);
    for (uint32_t i = 0; i < params; i++)
        if (got[i] != (type[i] == 'I' ? WASM_I64 : WASM_I32)) return NULL;
    wasm_func_get_result_types(f, p->instance, got);
    for (uint32_t i = 0; i < results; i++)
        if (got[i] != (colon[1 + i] == 'I' ? WASM_I64 : WASM_I32)) return NULL;
    return f;
}

/* The pages that the exported memory starts with. WAMR's own limit does not cover them: it raises the limit
 * to this number. There is at most one memory, so one that is not exported is no plugin's. */
static uint32_t first_pages(wasm_module_t module)
{
    int32_t count = wasm_runtime_get_export_count(module);
    for (int32_t i = 0; i < count; i++) {
        wasm_export_t export;
        wasm_runtime_get_export_type(module, i, &export);
        if (export.kind == WASM_IMPORT_EXPORT_KIND_MEMORY)
            return wasm_memory_type_get_init_page_count(export.u.memory_type);
    }
    return UINT32_MAX;
}

/* Whether the loader refused the module for SIMD: the prefix of its instructions, or the type v128. */
static bool is_simd(const char *why) { return strstr(why, "opcode fd") || strstr(why, "requires simd"); }

/* pages: the most memory that it may have. NULL with a reason if it cannot be used. */
plugin *bd_wasm_open(const uint8_t *file, size_t size, uint32_t pages, uint8_t *err, size_t cap)
{
    static int ready;
    char why[160] = "";
    plugin *p = NULL;
    if (!ready) {
        RuntimeInitArgs init;
        memset(&init, 0, sizeof init);
        init.mem_alloc_type = Alloc_With_Allocator;
        init.mem_alloc_option.allocator.malloc_func = (void *)fresh;
        init.mem_alloc_option.allocator.realloc_func = (void *)more;
        init.mem_alloc_option.allocator.free_func = (void *)give_back;
        if (!wasm_runtime_full_init(&init)) goto fail;
        wasm_runtime_set_log_level(WASM_LOG_LEVEL_FATAL);
        /* WAMR asks for this later, and remembers it. On Linux the answer is in a file. */
        os_thread_get_stack_boundary();
        const char *cannot = bd_wasm_give_up_rights();
        if (cannot) {
            snprintf(why, sizeof why, "%s", cannot);
            goto fail;
        }
        ready = 1;
    }
    /* A copy, because WAMR changes the bytes that it loads. */
    if (size > UINT32_MAX || !(p = calloc(1, sizeof *p)) || !(p->file = malloc(size + 1))) goto fail;
    memcpy(p->file, file, size);
    p->module = wasm_runtime_load(p->file, (uint32_t)size, why, sizeof why);
    if (!p->module) {
        if (is_simd(why)) snprintf(why, sizeof why, "needs SIMD");
        goto fail;
    }
    if (wasm_runtime_get_import_count(p->module) > 0) {
        wasm_import_t import;
        wasm_runtime_get_import_type(p->module, 0, &import);
        snprintf(why, sizeof why, "imports %s.%s", import.module_name, import.name);
        goto fail;
    }
    if (first_pages(p->module) > pages) {
        snprintf(why, sizeof why, "its memory is too large, or is not exported");
        goto fail;
    }
    InstantiationArgs args = { STACK, 0, pages };
    /* This already runs the module's start function and __wasm_call_ctors. */
    p->instance = wasm_runtime_instantiate_ex(p->module, &args, why, sizeof why);
    if (!p->instance) goto fail;
    p->env = wasm_runtime_create_exec_env(p->instance, STACK);
    p->alloc = find(p, "blood_alloc", "ii:i");
    p->release = find(p, "blood_free", "ii:");
    p->sdk = find(p, "bd_sdk", ":i");
    p->manifest = find(p, "bd_manifest", "ii:I");
    p->step = find(p, "bd_step", "iiii:I");
    if (!p->env || !p->alloc || !p->release || !p->sdk || !p->manifest || !p->step) {
        snprintf(why, sizeof why, "not a plugin: an export is missing");
        goto fail;
    }
    return p;
fail:
    say(err, cap, why);
    if (p) bd_wasm_close(p);
    return NULL;
}

static bool call(plugin *p, wasm_function_inst_t f, uint32_t argc, uint32_t *argv)
{
    return wasm_runtime_call_wasm(p->env, f, argc, argv);
}

/* The SDK's version, or -3 with a reason. */
int64_t bd_wasm_sdk(plugin *p, uint8_t *err, size_t cap)
{
    uint32_t argv[1] = { 0 };
    if (call(p, p->sdk, 0, argv)) return argv[0];
    say(err, cap, wasm_runtime_get_exception(p->instance));
    return -3;
}

/* A new buffer inside the module, or 0. */
static uint32_t take(plugin *p, size_t size)
{
    uint32_t argv[2] = { (uint32_t)size, 16 };
    if (size > INT32_MAX || !call(p, p->alloc, 2, argv)) return 0;
    return argv[0] && wasm_runtime_validate_app_addr(p->instance, argv[0], size) ? argv[0] : 0;
}

/* which: 0 is the manifest, 1 is a step. Gives the length of the answer, or -3 with a reason: then the
 * module must not be called again. -1 and -2 are the module's own answers. */
int64_t bd_wasm_call(plugin *p, int32_t which, const uint8_t *in, size_t in_size, uint8_t *out, size_t out_size,
                     uint8_t *err, size_t cap)
{
    uint32_t from = which ? take(p, in_size) : 0, to = 0, argv[4];
    int64_t length;
    if (!which || from) to = take(p, out_size);
    /* The second buffer can have been made anywhere, so both are checked after it. */
    if (!to || (which && !wasm_runtime_validate_app_addr(p->instance, from, in_size))) {
        const char *why = wasm_runtime_get_exception(p->instance);
        say(err, cap, why ? why : "the module's buffer is outside its memory");
        return -3;
    }
    if (which) {
        memcpy(wasm_runtime_addr_app_to_native(p->instance, from), in, in_size);
        argv[0] = from, argv[1] = (uint32_t)in_size, argv[2] = to, argv[3] = (uint32_t)out_size;
    }
    else
        argv[0] = to, argv[1] = (uint32_t)out_size;
    if (!call(p, which ? p->step : p->manifest, which ? 4 : 2, argv)) goto trap;
    memcpy(&length, argv, sizeof length);
    if (length > (int64_t)out_size) {
        say(err, cap, "the answer is longer than its buffer");
        return -3;
    }
    /* The memory can have moved, so the address is looked up again. It never shrinks. */
    if (length > 0) memcpy(out, wasm_runtime_addr_app_to_native(p->instance, to), (size_t)length);
    argv[0] = to, argv[1] = (uint32_t)out_size;
    if (!call(p, p->release, 2, argv)) goto trap;
    if (which) {
        argv[0] = from, argv[1] = (uint32_t)in_size;
        if (!call(p, p->release, 2, argv)) goto trap;
    }
    if (length < -3) length = -3;
    if (length == -3) say(err, cap, "the plugin gave a length that means nothing");
    return length;
trap:
    say(err, cap, wasm_runtime_get_exception(p->instance));
    return -3;
}
