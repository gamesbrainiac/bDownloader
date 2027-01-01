/* Refuses a libcurl that speaks more than HTTP and HTTPS, or lacks a proxy kind or TLS. Used by compile.sh. */
#include <curl/curl.h>
#include <stdio.h>
#include <string.h>

int main(void) {
    const curl_version_info_data *v = curl_version_info(CURLVERSION_NOW);
    int http = 0, https = 0, other = 0;
    for (const char *const *p = v->protocols; *p; p++) {
        if (!strcmp(*p, "http")) http = 1;
        else if (!strcmp(*p, "https")) https = 1;
        else other = 1;
        printf("protocol %s\n", *p);
    }
    printf("version %s\ntls %s\n", v->version, v->ssl_version ? v->ssl_version : "none");
    int proxies = (v->features & CURL_VERSION_HTTPS_PROXY) != 0;
    printf("https proxy %s\n", proxies ? "yes" : "no");
    return !(http && https && !other && proxies && v->ssl_version && strstr(v->ssl_version, "AWS-LC"));
}
