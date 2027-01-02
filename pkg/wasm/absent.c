/* In the place of the engine in the app for Windows. A process there cannot give up its rights, so another program runs plugin files, which the app
 * starts without any. This one opens none. */
#include <stdint.h>
#include <stdio.h>

void *bd_wasm_open(const uint8_t *file, size_t size, uint32_t pages, uint8_t *err, size_t cap)
{
    (void)file, (void)size, (void)pages;
    if (cap) snprintf((char *)err, cap, "this program does not run plugin files");
    return NULL;
}

/* Nothing is ever open. */
int64_t bd_wasm_sdk(void *p, uint8_t *err, size_t cap) { return (void)p, (void)err, (void)cap, -1; }
int64_t bd_wasm_call(void *p, int32_t which, const uint8_t *in, size_t size, uint8_t *out, size_t out_cap, uint8_t *err, size_t cap)
{
    return (void)p, (void)which, (void)in, (void)size, (void)out, (void)out_cap, (void)err, (void)cap, -1;
}
void bd_wasm_close(void *p) { (void)p; }
