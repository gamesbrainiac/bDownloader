// Routes everything to the recorder and prints one JSON line for every attempt to send something.
// It runs in the network namespace that the tested program joins, so it sees each packet as it
// leaves, whatever the address or port. Needs CAP_NET_ADMIN and CAP_NET_RAW.
//   watch <recorder IPv4>
#include <arpa/inet.h>
#include <linux/if_ether.h>
#include <linux/if_packet.h>
#include <net/if.h>
#include <net/route.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/socket.h>
#include <unistd.h>

static void stop(int signal) { (void)signal; _exit(0); }

static void die(const char *what) { perror(what); exit(2); }

static void found(const char *proto, int family, const void *dst, int port) {
    char text[INET6_ADDRSTRLEN] = "?";
    if (dst) inet_ntop(family, dst, text, sizeof text);
    printf("{\"proto\":\"%s\",\"dst\":\"%s\",\"port\":%d}\n", proto, text, port);
}

// TCP: only the opening SYN. UDP: every datagram. ICMP and the rest: every packet.
static void transport(int family, const void *dst, int proto, const unsigned char *p, int n) {
    if (proto == 6 && n >= 14) {
        if ((p[13] & 0x12) == 0x02) found("tcp", family, dst, p[2] << 8 | p[3]);
    } else if (proto == 17 && n >= 4) {
        found("udp", family, dst, p[2] << 8 | p[3]);
    } else if (proto == 1) {
        if (n < 1 || p[0] != 3) found("icmp", family, dst, 0);
    } else if (proto == 58) {
        // Neighbour and multicast-listener messages are sent by the kernel on its own.
        if (n < 1 || !((p[0] >= 130 && p[0] <= 137) || p[0] == 143)) found("icmp6", family, dst, 0);
    } else {
        found("ip", family, dst, proto);
    }
}

int main(int argc, char **argv) {
    struct in_addr recorder;
    if (argc != 2 || inet_pton(AF_INET, argv[1], &recorder) != 1) {
        fprintf(stderr, "usage: watch <recorder IPv4>\n");
        return 2;
    }
    signal(SIGTERM, stop);
    setvbuf(stdout, NULL, _IOLBF, 0);

    // The default route, so that an address outside the network still produces a packet.
    struct rtentry route;
    memset(&route, 0, sizeof route);
    struct sockaddr_in any = {.sin_family = AF_INET}, via = {.sin_family = AF_INET, .sin_addr = recorder};
    memcpy(&route.rt_dst, &any, sizeof any);
    memcpy(&route.rt_genmask, &any, sizeof any);
    memcpy(&route.rt_gateway, &via, sizeof via);
    route.rt_flags = RTF_UP | RTF_GATEWAY;
    int control = socket(AF_INET, SOCK_DGRAM, 0);
    if (control < 0 || ioctl(control, SIOCADDRT, &route) < 0) die("default route");

    int fd = socket(AF_PACKET, SOCK_DGRAM, htons(ETH_P_ALL));
    if (fd < 0) die("packet socket");
    int room = 8 << 20;
    setsockopt(fd, SOL_SOCKET, SO_RCVBUFFORCE, &room, sizeof room);
    unsigned loopback = if_nametoindex("lo");
    printf("{\"ready\":true}\n");

    for (;;) {
        static unsigned char b[65536];
        struct sockaddr_ll from;
        socklen_t size = sizeof from;
        int n = recvfrom(fd, b, sizeof b, 0, (struct sockaddr *)&from, &size);
        if (n < 0) die("recvfrom");
        if (from.sll_pkttype != PACKET_OUTGOING) continue;
        int local = (unsigned)from.sll_ifindex == loopback;
        int type = ntohs(from.sll_protocol);
        if (type == ETH_P_IP && n >= 20) {
            int head = (b[0] & 15) * 4;
            // On loopback only Docker's own resolver matters: it is a way out of the container.
            if (local && memcmp(b + 16, "\x7f\x00\x00\x0b", 4) != 0) continue;
            if (n >= head) transport(AF_INET, b + 16, b[9], b + head, n - head);
        } else if (type == ETH_P_IPV6 && n >= 40) {
            if (!local) transport(AF_INET6, b + 24, b[6], b + 40, n - 40);
        } else if (type == ETH_P_ARP && n >= 28) {
            // Asking for a neighbour other than the recorder is an attempt to reach it.
            if (b[7] == 1 && memcmp(b + 14, b + 24, 4) != 0 && memcmp(b + 24, &recorder, 4) != 0)
                found("arp", AF_INET, b + 24, 0);
        } else if (!local) {
            found("ethertype", AF_INET, NULL, type);
        }
    }
}
