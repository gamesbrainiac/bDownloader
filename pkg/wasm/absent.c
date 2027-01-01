/* In the place of the engine on Windows: a worker there cannot give up its rights yet, so it opens no plugin file. */
#include <stdint.h>
#include <stdio.h>

void *bd_wasm_open(const uint8_t *file, size_t size, uint32_t pages, uint8_t *err, size_t cap)
{
    (void)file, (void)size, (void)pages;
    if (cap) snprintf((char *)err, cap, "plugin files do not work on Windows yet");
    return NULL;
}

/* Nothing is ever open. */
int64_t bd_wasm_sdk(void *p, uint8_t *err, size_t cap) { return (void)p, (void)err, (void)cap, -1; }
int64_t bd_wasm_call(void *p, int32_t which, const uint8_t *in, size_t size, uint8_t *out, size_t out_cap, uint8_t *err, size_t cap)
{
    return (void)p, (void)which, (void)in, (void)size, (void)out, (void)out_cap, (void)err, (void)cap, -1;
}
void bd_wasm_close(void *p) { (void)p; }
