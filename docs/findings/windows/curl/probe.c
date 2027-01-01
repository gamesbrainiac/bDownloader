/* Does this libcurl work? Prints RESULT lines, which trial.ps1 collects.
 *   probe <name of the build> [file with trusted certificates]
 * Without the file, it trusts what Windows trusts. */
#include <curl/curl.h>
#include <stdio.h>
#include <string.h>

static size_t count(char *data, size_t size, size_t n, void *total) {
    (void)data;
    *(size_t *)total += size * n;
    return size * n;
}

static CURLcode get(const char *url, const char *connect_to, const char *ca, long *status, size_t *bytes, char *error) {
    CURL *easy = curl_easy_init();
    if (!easy) return CURLE_FAILED_INIT;
    struct curl_slist *to = connect_to ? curl_slist_append(NULL, connect_to) : NULL;
    *bytes = 0;
    *status = 0;
    error[0] = 0;
    curl_easy_setopt(easy, CURLOPT_URL, url);
    if (to) curl_easy_setopt(easy, CURLOPT_CONNECT_TO, to);
    curl_easy_setopt(easy, CURLOPT_RANGE, "0-9");
    curl_easy_setopt(easy, CURLOPT_TIMEOUT, 30L);
    curl_easy_setopt(easy, CURLOPT_WRITEFUNCTION, count);
    curl_easy_setopt(easy, CURLOPT_WRITEDATA, bytes);
    curl_easy_setopt(easy, CURLOPT_ERRORBUFFER, error);
    /* curl is for servers without TLS 1.3, so this test does not allow TLS 1.3. */
    curl_easy_setopt(easy, CURLOPT_SSLVERSION, (long)(CURL_SSLVERSION_TLSv1_2 | CURL_SSLVERSION_MAX_TLSv1_2));
    if (ca) curl_easy_setopt(easy, CURLOPT_CAINFO, ca);
    else curl_easy_setopt(easy, CURLOPT_SSL_OPTIONS, (long)CURLSSLOPT_NATIVE_CA);
    CURLcode code = curl_easy_perform(easy);
    curl_easy_getinfo(easy, CURLINFO_RESPONSE_CODE, status);
    curl_easy_cleanup(easy);
    curl_slist_free_all(to);
    return code;
}

int main(int argc, char **argv) {
    const char *name = argc > 1 ? argv[1] : "unnamed", *ca = argc > 2 ? argv[2] : NULL;
    char error[CURL_ERROR_SIZE];
    long status;
    size_t bytes;
    if (curl_global_init(CURL_GLOBAL_DEFAULT)) return 1;
    printf("RESULT note libcurl (%s) says: %s\n", name, curl_version());
    CURLcode code = get("https://github.com/robots.txt", NULL, ca, &status, &bytes, error);
    printf("RESULT %s libcurl (%s) downloads over TLS 1.2: code %d, status %ld, %lu bytes %s\n",
        code == CURLE_OK && status < 400 && bytes > 0 ? "yes" : "no", name, (int)code, status, (unsigned long)bytes, error);
    /* The server at github.com has no certificate for this name. */
    code = get("https://example.com/", "example.com:443:github.com:443", ca, &status, &bytes, error);
    printf("RESULT %s libcurl (%s) refuses a certificate for another name: code %d %s\n",
        code == CURLE_PEER_FAILED_VERIFICATION ? "yes" : "no", name, (int)code, error);
    curl_global_cleanup();
    return 0;
}
