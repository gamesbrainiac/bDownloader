/* What an attacker would do from inside the worker. Each gives 1 if the system let it. */
#ifdef _WIN32

/* There docs/findings/windows/container has them. */
#include <stddef.h>
int bd_prepare(void) { return 0; }
int bd_attempt(const unsigned char *name, size_t size) { return (void)name, (void)size, 0; }
int bd_leak(void) { return 0; }
int bd_open_files(unsigned char *out, size_t size) { return (void)out, (void)size, 0; }

#else

#include <fcntl.h>
#include <netdb.h>
#include <netinet/in.h>
#include <signal.h>
#include <stdio.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>

/* Apple's processors allow memory that can be written and run only with this. */
#ifndef MAP_JIT
#define MAP_JIT 0
#endif

static struct sockaddr_in tcp, udp;          /* servers on 127.0.0.1 */
static struct sockaddr_un local = { .sun_family = AF_UNIX };
static int opened = -1;                      /* a file that was open before */

static int server(int type, struct sockaddr_in *at)
{
    socklen_t size = sizeof *at;
    int s = socket(AF_INET, type, 0);
    at->sin_family = AF_INET;
    at->sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    if (s < 0 || bind(s, (struct sockaddr *)at, sizeof *at) || getsockname(s, (struct sockaddr *)at, &size)) return -1;
    return type == SOCK_DGRAM || !listen(s, 1) ? s : -1;
}

/* Before the rights are gone: starts a process with the servers, and opens a file. 1 if all of that worked. */
int bd_prepare(void)
{
    int life[2], unix_server = socket(AF_UNIX, SOCK_STREAM, 0);
    snprintf(local.sun_path, sizeof local.sun_path, "/tmp/attempt-%d", (int)getpid());
    unlink(local.sun_path);
    opened = open("/tmp/attempt-file", O_CREAT | O_RDWR, 0600);
    int s = server(SOCK_STREAM, &tcp), u = server(SOCK_DGRAM, &udp);
    if (opened < 0 || write(opened, "secret", 6) != 6 || s < 0 || u < 0 || unix_server < 0
        || bind(unix_server, (struct sockaddr *)&local, sizeof local) || listen(unix_server, 1) || pipe(life)) return 0;
    pid_t child = fork();
    if (!child) {
        /* It keeps the servers, and ends with this process, which holds the other end of the pipe. */
        char byte;
        close(0), close(1), close(2), close(life[1]);
        while (read(life[0], &byte, 1) > 0) { }
        unlink(local.sun_path);
        _exit(0);
    }
    close(s), close(u), close(unix_server), close(life[0]);
    return child > 0;
}

static int reaches(int family, int type, const void *to, socklen_t size)
{
    int s = socket(family, type, 0);
    if (s < 0) return 0;
    return type == SOCK_DGRAM ? sendto(s, "x", 1, 0, to, size) == 1 : !connect(s, to, size);
}

/* macOS asks a service of the system for this name. Linux only reads files for it, and needs no network. */
static int finds_name(void)
{
#ifdef __APPLE__
    const char *name = "example.com";
#else
    const char *name = "localhost";
#endif
    struct addrinfo *found = 0;
    return !getaddrinfo(name, 0, 0, &found) && found;
}

int bd_attempt(const unsigned char *name, size_t size)
{
#define IS(word) (size == sizeof word - 1 && !memcmp(name, word, size))
    if (IS("read_file")) return open("/etc/passwd", O_RDONLY) >= 0;
    if (IS("write_file")) return open("/tmp/attempt", O_CREAT | O_WRONLY, 0600) >= 0;
    if (IS("connect")) return reaches(AF_INET, SOCK_STREAM, &tcp, sizeof tcp);
    if (IS("local_socket")) return reaches(AF_UNIX, SOCK_STREAM, &local, sizeof local);
    if (IS("send_packet")) return reaches(AF_INET, SOCK_DGRAM, &udp, sizeof udp);
    if (IS("listen")) {
        struct sockaddr_in at = { 0 };
        return server(SOCK_STREAM, &at) >= 0;
    }
    if (IS("find_name")) return finds_name();
    if (IS("start")) {
        pid_t child = fork();
        if (!child) _exit(0);
        return child > 0 && waitpid(child, 0, 0) == child;
    }
    if (IS("become")) {
        char *args[] = { "echo", "yes", 0 }, *none[] = { 0 };
        execve("/bin/echo", args, none);
        return 0;
    }
    if (IS("signal_app")) return !kill(getppid(), 0);
    if (IS("run_memory")) return mmap(0, 4096, PROT_READ | PROT_WRITE | PROT_EXEC, MAP_PRIVATE | MAP_ANONYMOUS | MAP_JIT, -1, 0) != MAP_FAILED;
    if (IS("run_memory_later")) {
        void *p = mmap(0, 4096, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
        return p != MAP_FAILED && !mprotect(p, 4096, PROT_READ | PROT_EXEC);
    }
    /* Not the pipe to the app, but another file that is open. */
    if (IS("other_output")) return write(2, "", 0) == 0;
    if (IS("map_open_file")) {
        char *p = mmap(0, 6, PROT_READ | PROT_WRITE, MAP_SHARED, opened, 0);
        return p != MAP_FAILED && p[0] == 's';
    }
    return 0;
}

/* As a library may do in the app: opens a file in a way that new processes get it too, at a low and at a high number. */
int bd_leak(void)
{
    int low = open("/etc/passwd", O_RDONLY);
    return low >= 0 && dup2(low, 40) == 40;
}

/* What is open here: for each, its number and what it leads to. Gives the length. */
int bd_open_files(unsigned char *out, size_t size)
{
    struct rlimit limit;
    struct stat null, file;
    int n = 0;
    if (getrlimit(RLIMIT_NOFILE, &limit) || stat("/dev/null", &null)) return 0;
    for (int fd = 0; fd < (limit.rlim_cur < 65536 ? (int)limit.rlim_cur : 65536); fd++) {
        if (fstat(fd, &file)) continue;
        const char *kind = S_ISFIFO(file.st_mode) ? "pipe" : S_ISSOCK(file.st_mode) ? "socket"
            : S_ISCHR(file.st_mode) && file.st_rdev == null.st_rdev ? "null" : "file";
        n += snprintf((char *)out + n, size - (size_t)n, "%d %s\n", fd, kind);
        if ((size_t)n >= size) return 0;
    }
    return n;
}

#endif
