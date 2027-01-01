/* Gives the curl shim's own check every address, without curl and without a name lookup, because curl
 * uses no IPv6 address on a machine without IPv6.
 *
 *   addresses private ADDRESS... public ADDRESS...
 */
#include "../pkg/curl/shim.c"
#include <arpa/inet.h>
#include <stdio.h>

static int refused(const char *address) {
    bd_curl *t = calloc(1, sizeof *t);
    struct curl_sockaddr to = { 0 };
    struct sockaddr_in *v4 = (void *)&to.addr;
    /* struct sockaddr is too short for IPv6, and curl puts more room behind it, as here */
    union { struct curl_sockaddr head; char room[sizeof(struct curl_sockaddr) + sizeof(struct sockaddr_in6)]; } big = { 0 };
    struct sockaddr_in6 *v6 = (void *)&big.head.addr;
    struct curl_sockaddr *used = &to;
    if (!t) exit(2);
    if (inet_pton(AF_INET, address, &v4->sin_addr) == 1) to.family = AF_INET;
    else if (inet_pton(AF_INET6, address, &v6->sin6_addr) == 1) { used = &big.head; used->family = AF_INET6; }
    else { fprintf(stderr, "not an address: %s\n", address); exit(2); }
    used->socktype = SOCK_STREAM;
    curl_socket_t fd = on_socket(t, CURLSOCKTYPE_IPCXN, used);
    int result = t->refused;
    if (result && fd != CURL_SOCKET_BAD) { fprintf(stderr, "refused, but with a socket: %s\n", address); exit(2); }
    free(t);
    return result;
}

int main(int argc, char **argv) {
    int want = 1, failed = 0;
    for (int i = 1; i < argc; i++) {
        if (!strcmp(argv[i], "private")) { want = 1; continue; }
        if (!strcmp(argv[i], "public")) { want = 0; continue; }
        if (refused(argv[i]) == want) printf("ok   the shim %s %s\n", want ? "refuses" : "allows", argv[i]);
        else { printf("FAIL the shim %s %s\n", want ? "allows" : "refuses", argv[i]); failed++; }
    }
    printf("%d failed\n", failed);
    return failed != 0 || argc < 3;
}
