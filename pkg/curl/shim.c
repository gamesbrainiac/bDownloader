/* A pull interface over curl_multi: one transfer for each handle. Findings: docs/findings/curl.md.
 *
 * - Blood never gets a callback. curl's callbacks are C functions that fill two bounded buffers.
 * - Nothing here blocks or waits, but bd_curl_wait. Blood waits on the descriptors from bd_curl_fds. On Windows it
 *   can only wait for sockets that it opened itself, so there bd_curl_wait does it.
 * - No caller pointer is kept after a call returns.
 * - One thread at a time for each handle. Different handles may run on different threads.
 */
#define _POSIX_C_SOURCE 200809L
#ifdef _WIN32 /* before curl's own header, which includes them */
#define WIN32_LEAN_AND_MEAN
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#else
#include <netinet/in.h>
#include <pthread.h>
#include <sys/select.h>
#include <sys/socket.h>
#endif
#include <curl/curl.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

enum { WAIT = 0, HEAD = 1, DATA = 2, DONE = 3, FAILED = 4 };
enum { BODY_CAP = 256 * 1024, HEAD_CAP = 64 * 1024 };

typedef struct {
    CURLM *multi;
    CURL *easy;
    struct curl_slist *headers;
    size_t body_pos, body_len, head_len;
    int head_ready, head_told, paused, done;
    int any_address, refused; /* may it connect to private addresses, and was one refused */
    CURLcode result;
    char error[CURL_ERROR_SIZE];
    char head[HEAD_CAP];
    char body[BODY_CAP];
} bd_curl;

/* sent: 1 once the connection is ready and the request goes out. */
typedef struct { uint64_t written; int64_t timeout_ms, sent; } bd_curl_out;
typedef struct { int32_t fd; uint32_t events; } bd_curl_fd; /* events: 1 read, 2 write */
typedef struct { int32_t code, tunnel_status; int64_t verify, proxy, private_address; } bd_curl_err;

static CURLcode global_result;
static void global_init(void) { global_result = curl_global_init(CURL_GLOBAL_DEFAULT); }
#ifdef _WIN32
static INIT_ONCE once = INIT_ONCE_STATIC_INIT;
static BOOL CALLBACK call_init(PINIT_ONCE o, PVOID a, PVOID *b) { (void)o, (void)a, (void)b; global_init(); return TRUE; }
static void init_once(void) { InitOnceExecuteOnce(&once, call_init, NULL, NULL); }
#else
static pthread_once_t once = PTHREAD_ONCE_INIT;
static void init_once(void) { pthread_once(&once, global_init); }
#endif

static size_t on_body(char *p, size_t size, size_t n, void *user) {
    bd_curl *t = user;
    n *= size;
    if (t->body_len + n > BODY_CAP) {
        t->paused = 1; /* curl keeps this chunk and stops reading the socket */
        return CURL_WRITEFUNC_PAUSE;
    }
    memcpy(t->body + t->body_len, p, n);
    t->body_len += n;
    return n;
}

static size_t on_head(char *p, size_t size, size_t n, void *user) {
    bd_curl *t = user;
    n *= size;
    if (t->head_ready) return n; /* trailers */
    if (n >= 5 && memcmp(p, "HTTP/", 5) == 0) t->head_len = 0;
    if (t->head_len + n > HEAD_CAP) return 0; /* CURLE_WRITE_ERROR */
    memcpy(t->head + t->head_len, p, n);
    t->head_len += n;
    if (p[0] == '\n' || (n == 2 && p[0] == '\r')) {
        long status = 0;
        curl_easy_getinfo(t->easy, CURLINFO_RESPONSE_CODE, &status);
        t->head_ready = status >= 200;
    }
    return n;
}

/* The ranges of `is_private_host` in bd.consent, for the address itself. */
static int private_v4(const unsigned char *a) {
    return a[0] == 0 || a[0] == 10 || a[0] == 127 || a[0] >= 224
        || (a[0] == 100 && a[1] >= 64 && a[1] <= 127)
        || (a[0] == 169 && a[1] == 254)
        || (a[0] == 172 && a[1] >= 16 && a[1] <= 31)
        || (a[0] == 192 && a[1] == 0 && (a[2] == 0 || a[2] == 2))
        || (a[0] == 192 && a[1] == 88 && a[2] == 99)
        || (a[0] == 192 && a[1] == 168)
        || (a[0] == 198 && (a[1] == 18 || a[1] == 19))
        || (a[0] == 198 && a[1] == 51 && a[2] == 100)
        || (a[0] == 203 && a[1] == 0 && a[2] == 113);
}

static int private_v6(const unsigned char *a) {
    unsigned w[8], zeros = 0;
    for (int i = 0; i < 8; i++) w[i] = (unsigned)a[2 * i] << 8 | a[2 * i + 1];
    while (zeros < 8 && w[zeros] == 0) zeros++;
    return zeros >= 6
        || (zeros == 5 && w[5] == 0xffff)
        || (zeros == 4 && w[4] == 0xffff && w[5] == 0)
        || (w[0] == 0x64 && w[1] == 0xff9b && w[2] <= 1)
        || (w[0] == 0x100 && w[1] == 0 && w[2] == 0 && w[3] == 0)
        || (w[0] == 0x2001 && (w[1] == 0 || (w[1] == 2 && w[2] == 0) || (w[1] >= 0x10 && w[1] <= 0x2f) || w[1] == 0xdb8))
        || w[0] == 0x2002
        || (w[0] >= 0xfc00 && w[0] <= 0xfdff)
        || w[0] >= 0xfe80;
}

/* curl calls this with the address that it is about to connect to, after the name lookup, so a name
 * that gets another address in the meantime cannot get around it. */
static curl_socket_t on_socket(void *user, curlsocktype purpose, struct curl_sockaddr *to) {
    bd_curl *t = user;
    int refuse = 1;
    (void)purpose;
    if (t->any_address) refuse = 0;
    else if (to->family == AF_INET) refuse = private_v4((const unsigned char *)&((struct sockaddr_in *)(void *)&to->addr)->sin_addr);
    else if (to->family == AF_INET6) refuse = private_v6(((struct sockaddr_in6 *)(void *)&to->addr)->sin6_addr.s6_addr);
    if (refuse) { t->refused = 1; return CURL_SOCKET_BAD; }
    return socket(to->family, to->socktype, to->protocol);
}

static char *text(const char *p, size_t n) { /* NULL if it has a NUL or a line break */
    for (size_t i = 0; i < n; i++)
        if (p[i] == 0 || p[i] == '\r' || p[i] == '\n') return NULL;
    char *copy = malloc(n + 1);
    if (!copy) return NULL;
    if (n) memcpy(copy, p, n);
    copy[n] = 0;
    return copy;
}

void bd_curl_close(bd_curl *t) {
    if (t->multi && t->easy) curl_multi_remove_handle(t->multi, t->easy);
    if (t->easy) curl_easy_cleanup(t->easy);
    if (t->multi) curl_multi_cleanup(t->multi);
    curl_slist_free_all(t->headers);
    free(t);
}

/* headers: "Name: value\n" lines. proxy: "" for none, or http:// or socks5h:// with host and port.
 * user: "" for no proxy login. ca: PEM, the only trusted roots. NULL if a value is refused.
 * allow_private: 0 to refuse private addresses. With a proxy only the proxy is connected to, and the
 * user chose that, so then it has no effect.
 * post: 0 for GET, 1 for POST with body, which may be empty and is copied. */
bd_curl *bd_curl_open(const char *url, size_t url_n, const char *headers, size_t headers_n,
                      const char *proxy, size_t proxy_n, const char *user, size_t user_n,
                      const char *password, size_t password_n, const char *ca, size_t ca_n,
                      const char *body, size_t body_n, int64_t connect_ms, int32_t allow_private, int32_t post) {
    init_once();
    if (global_result != CURLE_OK) return NULL;
    bd_curl *t = calloc(1, sizeof *t);
    if (!t) return NULL;
    t->any_address = allow_private || proxy_n;
    t->multi = curl_multi_init();
    t->easy = curl_easy_init();
    char *url_c = text(url, url_n), *proxy_c = text(proxy, proxy_n);
    char *user_c = text(user, user_n), *password_c = text(password, password_n);
    int bad = !t->multi || !t->easy || !url_c || !proxy_c || !user_c || !password_c;
    /* any other scheme could look names up here, or connect directly */
    bad = bad || (proxy_n && strncmp(proxy_c, "http://", 7) && strncmp(proxy_c, "socks5h://", 10));
    for (size_t i = 0; !bad && i < headers_n;) {
        const char *end = memchr(headers + i, '\n', headers_n - i);
        size_t n = end ? (size_t)(end - (headers + i)) : headers_n - i;
        char *line = text(headers + i, n);
        struct curl_slist *more = line ? curl_slist_append(t->headers, line) : NULL;
        free(line);
        if (more) t->headers = more; else bad = 1;
        i += n + 1;
    }
#define SET(opt, value) (bad = bad || curl_easy_setopt(t->easy, opt, value) != CURLE_OK)
    if (!bad) {
        struct curl_blob roots = { (void *)ca, ca_n, CURL_BLOB_COPY };
        SET(CURLOPT_ERRORBUFFER, t->error);
        SET(CURLOPT_URL, url_c);
        SET(CURLOPT_PATH_AS_IS, 1L);
        SET(CURLOPT_PROTOCOLS_STR, "http,https");
        SET(CURLOPT_HTTPHEADER, t->headers);
        /* the proxy must not see the server's headers in CONNECT */
        SET(CURLOPT_HEADEROPT, (long)CURLHEADER_SEPARATE);
        SET(CURLOPT_HTTP_VERSION, (long)CURL_HTTP_VERSION_1_1);
        SET(CURLOPT_FOLLOWLOCATION, 0L);
        if (post) {
            SET(CURLOPT_POST, 1L);
            SET(CURLOPT_POSTFIELDSIZE_LARGE, (curl_off_t)body_n); /* before the copy, which uses it */
            SET(CURLOPT_COPYPOSTFIELDS, body_n ? body : "");
        }
        /* the libcurl that we ship is built without netrc, and then does not know the option */
        CURLcode netrc = curl_easy_setopt(t->easy, CURLOPT_NETRC, (long)CURL_NETRC_IGNORED);
        bad = bad || (netrc != CURLE_OK && netrc != CURLE_UNKNOWN_OPTION);
        SET(CURLOPT_NOSIGNAL, 1L);
        SET(CURLOPT_CONNECTTIMEOUT_MS, (long)connect_ms);
        /* cancel must not wait for getaddrinfo */
        SET(CURLOPT_QUICK_EXIT, 1L);
        SET(CURLOPT_OPENSOCKETFUNCTION, on_socket);
        SET(CURLOPT_OPENSOCKETDATA, t);
        SET(CURLOPT_WRITEFUNCTION, on_body);
        SET(CURLOPT_WRITEDATA, t);
        SET(CURLOPT_HEADERFUNCTION, on_head);
        SET(CURLOPT_HEADERDATA, t);
        SET(CURLOPT_SUPPRESS_CONNECT_HEADERS, 1L);
        /* "" also switches off http_proxy, https_proxy, all_proxy and no_proxy */
        SET(CURLOPT_PROXY, proxy_c);
        SET(CURLOPT_NOPROXY, "");
        if (user_n) {
            SET(CURLOPT_PROXYUSERNAME, user_c);
            SET(CURLOPT_PROXYPASSWORD, password_c);
            SET(CURLOPT_PROXYAUTH, (long)CURLAUTH_BASIC);
            SET(CURLOPT_SOCKS5_AUTH, (long)CURLAUTH_BASIC);
        }
        SET(CURLOPT_SSLVERSION, (long)CURL_SSLVERSION_TLSv1_2); /* a minimum, with no maximum */
        SET(CURLOPT_SSL_VERIFYPEER, 1L);
        SET(CURLOPT_SSL_VERIFYHOST, 2L);
        /* without these, the build's default bundle and directory are trusted as well */
        SET(CURLOPT_CAINFO, NULL);
        SET(CURLOPT_CAPATH, NULL);
        /* 8.24 refuses an empty blob; without one, and with the two above, nothing is trusted */
        if (ca_n) SET(CURLOPT_CAINFO_BLOB, &roots);
#if LIBCURL_VERSION_NUM >= 0x081400
        bad = bad || curl_multi_setopt(t->multi, CURLMOPT_QUICK_EXIT, 1L) != CURLM_OK;
#endif
        bad = bad || curl_multi_add_handle(t->multi, t->easy) != CURLM_OK;
    }
#undef SET
    free(url_c);
    free(proxy_c);
    free(user_c);
    free(password_c);
    if (bad) { bd_curl_close(t); return NULL; }
    return t;
}

int32_t bd_curl_step(bd_curl *t, char *buf, size_t cap, bd_curl_out *out) {
    *out = (bd_curl_out){ 0, -1, 0 };
    if (t->body_pos == t->body_len && !t->done) {
        int running = 0, left = 0;
        t->body_pos = t->body_len = 0;
        if (t->paused) {
            t->paused = 0;
            curl_easy_pause(t->easy, CURLPAUSE_CONT); /* may call on_body at once */
        }
        if (curl_multi_perform(t->multi, &running) != CURLM_OK) {
            t->done = 1;
            t->result = CURLE_FAILED_INIT;
        }
        for (CURLMsg *m; (m = curl_multi_info_read(t->multi, &left));)
            if (m->msg == CURLMSG_DONE) { t->done = 1; t->result = m->data.result; }
    }
    if (t->head_ready && !t->head_told) { t->head_told = 1; return HEAD; }
    size_t n = t->body_len - t->body_pos;
    if (n > cap) n = cap;
    if (n) {
        memcpy(buf, t->body + t->body_pos, n);
        t->body_pos += n;
        out->written = n;
        return DATA;
    }
    if (t->body_pos < t->body_len) return DATA; /* cap was 0 */
    if (t->done) return t->result == CURLE_OK ? DONE : FAILED;
    long ms = -1;
    curl_off_t ready_us = 0;
    curl_multi_timeout(t->multi, &ms);
    curl_easy_getinfo(t->easy, CURLINFO_PRETRANSFER_TIME_T, &ready_us);
    out->timeout_ms = t->paused ? 0 : ms;
    out->sent = ready_us > 0;
    return WAIT;
}

/* Returns how many descriptors curl wants watched, or -1 if they do not fit. */
int32_t bd_curl_fds(bd_curl *t, bd_curl_fd *out, size_t cap) {
    size_t n = 0;
#if LIBCURL_VERSION_NUM >= 0x080800
    struct curl_waitfd w[16];
    unsigned int count = 0;
    if (curl_multi_waitfds(t->multi, w, 16, &count) != CURLM_OK || count > cap) return -1;
    for (; n < count; n++) {
        out[n].fd = (int32_t)w[n].fd;
        out[n].events = (w[n].events & CURL_WAIT_POLLIN ? 1u : 0u) | (w[n].events & CURL_WAIT_POLLOUT ? 2u : 0u);
    }
#else /* only for descriptors below FD_SETSIZE */
    fd_set r, w, e;
    int max = -1;
    FD_ZERO(&r); FD_ZERO(&w); FD_ZERO(&e);
    if (curl_multi_fdset(t->multi, &r, &w, &e, &max) != CURLM_OK) return -1;
    for (int fd = 0; fd <= max; fd++) {
        uint32_t ev = (FD_ISSET(fd, &r) ? 1u : 0u) | (FD_ISSET(fd, &w) ? 2u : 0u);
        if (!ev) continue;
        if (n == cap) return -1;
        out[n].fd = fd;
        out[n++].events = ev;
    }
#endif
    return (int32_t)n;
}

/* Waits until one of curl's sockets is ready, or for `ms`. Blocks this thread. 0, or -1 if it cannot wait. */
int32_t bd_curl_wait(bd_curl *t, int32_t ms) { return curl_multi_poll(t->multi, NULL, 0, ms, NULL) == CURLM_OK ? 0 : -1; }

/* Status line and headers of the final response. Copies what fits and returns the full length. */
size_t bd_curl_head(bd_curl *t, char *buf, size_t cap) {
    memcpy(buf, t->head, t->head_len < cap ? t->head_len : cap);
    return t->head_len;
}

/* Why the transfer failed, with curl's text in buf. Returns the text's full length. */
size_t bd_curl_error(bd_curl *t, bd_curl_err *out, char *buf, size_t cap) {
    long verify = 0, proxy = 0, status = 0;
    curl_easy_getinfo(t->easy, CURLINFO_SSL_VERIFYRESULT, &verify);
    curl_easy_getinfo(t->easy, CURLINFO_PROXY_ERROR, &proxy);
    curl_easy_getinfo(t->easy, CURLINFO_HTTP_CONNECTCODE, &status);
    *out = (bd_curl_err){ (int32_t)t->result, (int32_t)status, verify, proxy, t->refused };
    const char *why = t->error[0] ? t->error : curl_easy_strerror(t->result);
    size_t n = strlen(why);
    memcpy(buf, why, n < cap ? n : cap);
    return n;
}
