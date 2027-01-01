/* Plugin files that break one rule each, and are otherwise whole plugins. docker/pluginfiles/run compiles this once
 * for each rule, with the rule's name as the string NAME, and defined as 1. `control` breaks none: it must be seen to answer, or
 * the others prove nothing. */
#define EXPORT(name) __attribute__((export_name(name), used))
typedef unsigned char u8;
typedef unsigned int u32;

static const char manifest[] = "{\"version\":\"1.0\",\"author\":\"Eve\",\"manifest\":{\"id\":\"" NAME
    "\",\"name\":\"" NAME "\",\"links\":[\"hostile.test\"],\"hosts\":[\"hostile.test\"]}}";
__attribute__((unused)) static const char fine[] = "{\"Hosts\":{\"hosts\":[]}}";

static long long put(u8 *out, const char *text, u32 size)
{
    for (u32 i = 0; i < size; i++) out[i] = text[i];
    return size;
}

/* Room for the call and the answer, again for each call. */
static u8 room[4 * 1024 * 1024];
static u32 used;

EXPORT("blood_alloc") u8 *alloc(u32 size, u32 align)
{
#if bad_buffer
    return (u8 *)0xfffffff0u;
#endif
    if (used + size > sizeof room) used = 0;
    u8 *here = room + used;
    used += (size + 15) & ~15u;
    return here;
}
EXPORT("blood_free") void release(u8 *at, u32 size) { used = 0; }
EXPORT("bd_sdk") u32 sdk(void) { return 65536; }
EXPORT("bd_manifest") long long tell(u8 *out, u32 size) { return put(out, manifest, sizeof manifest - 1); }

#if imports
__attribute__((import_module("wasi_snapshot_preview1"), import_name("path_open")))
int path_open(int, int, const char *, int, int, long long, long long, int, int *);
#endif
#if loop_at_start
__attribute__((constructor)) static void start(void) { for (volatile u32 i = 0;; i++) { } }
#endif
#if recursion
__attribute__((noinline)) static u32 deep(volatile u32 *n) { volatile u32 here = *n | 1; return here ? deep(&here) + here : 0; }
#endif
#if simd
typedef int lanes __attribute__((vector_size(16)));
#endif

#if !no_step
EXPORT("bd_step") long long step(const u8 *call, u32 call_size, u8 *out, u32 size)
{
#if loop
    for (volatile u32 i = 0;; i++) { }
#elif memory
    /* Takes all that it gets and writes to it. It only answers if that was more than the 64 MB that it may have. */
    for (;;) {
        u32 page = __builtin_wasm_memory_grow(0, 16);
        if (page == -1u) break;
        for (u32 i = 0; i < 16 * 65536; i += 1024) ((volatile u8 *)(page * 65536))[i] = 7;
    }
    if (__builtin_wasm_memory_size(0) <= 1024) __builtin_trap();
#elif recursion
    volatile u32 n = size;
    if (deep(&n) == 0) return 0;
#elif read_outside
    if (*(volatile u32 *)0xfffffff0u == 1) return 0;
#elif write_outside
    *(volatile u32 *)0xfffffff0u = 1;
#elif bad_call
    ((void (*)(void))99)();
#elif bad_length
    return 0x7fffffffffffffffll;
#elif negative_length
    return -0x7fffffffffffffffll;
#elif no_json
    return put(out, "}{", 2);
#elif imports
    int fd;
    path_open(3, 0, "/etc/passwd", 11, 0, 2, 2, 0, &fd);
#elif simd
    volatile lanes a = { 1, 2, 3, 4 };
    a = a + a;
#endif
    return put(out, fine, sizeof fine - 1);
}
#endif
