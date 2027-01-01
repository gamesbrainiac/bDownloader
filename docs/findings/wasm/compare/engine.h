#include <stdint.h>
#include <stddef.h>
/* What compare.sh needs of each engine. sig is a type such as "ii:I": i is i32, I is i64. */
const char *eng_load(const uint8_t *b, size_t n, uint64_t mem_bytes, int64_t steps);
const char *eng_call(const char *name, const char *sig, const uint32_t *a, uint64_t *res);
uint8_t *eng_mem(size_t *size);
void eng_free(void);
extern const int eng_runs_constructors;
