/* For comparison only: a blocking easy handle that runs on the calling worker.
 * `stop` is a shared flag, read from curl's progress callback, the only way to cancel. */
#define _POSIX_C_SOURCE 200809L
#include <curl/curl.h>
#include <stdatomic.h>
#include <stdint.h>
#include <string.h>

static size_t drop(char *p, size_t size, size_t n, void *user) {
    (void)p;
    *(uint64_t *)user += size * n;
    return size * n;
}
static int progress(void *user, curl_off_t a, curl_off_t b, curl_off_t c, curl_off_t d) {
    (void)a; (void)b; (void)c; (void)d;
    return atomic_load((_Atomic uint64_t *)user) != 0;
}

static _Atomic uint64_t stop;

/* op 1: raise the stop flag. op 2: lower it. op 0: run the transfer. Returns the CURLcode. */
int32_t bd_easy_get(int32_t op, const char *url, size_t url_n, const char *ca, size_t ca_n, uint64_t *got) {
    *got = 0;
    if (op) { atomic_store(&stop, op == 1); return 0; }
    char u[256];
    if (url_n >= sizeof u) return -1;
    memcpy(u, url, url_n);
    u[url_n] = 0;
    CURL *e = curl_easy_init();
    struct curl_blob roots = { (void *)ca, ca_n, CURL_BLOB_COPY };
    curl_easy_setopt(e, CURLOPT_URL, u);
    curl_easy_setopt(e, CURLOPT_PROXY, "");
    curl_easy_setopt(e, CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(e, CURLOPT_CAINFO_BLOB, &roots);
    curl_easy_setopt(e, CURLOPT_WRITEFUNCTION, drop);
    curl_easy_setopt(e, CURLOPT_WRITEDATA, got);
    curl_easy_setopt(e, CURLOPT_NOPROGRESS, 0L);
    curl_easy_setopt(e, CURLOPT_XFERINFOFUNCTION, progress);
    curl_easy_setopt(e, CURLOPT_XFERINFODATA, &stop);
    CURLcode rc = curl_easy_perform(e);
    curl_easy_cleanup(e);
    return (int32_t)rc;
}
