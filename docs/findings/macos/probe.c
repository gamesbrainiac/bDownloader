/* What macOS lets a process do after sandbox_init, for each of a few profiles: a table with a line for each action.
 * Each action runs in a process of its own. `probe FILE`, where FILE is one that can be read and written. */
#include <errno.h>
#include <fcntl.h>
#include <netdb.h>
#include <netinet/in.h>
#include <pthread.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#ifdef __APPLE__
#include <mach/mach.h>
#include <servers/bootstrap.h>
#include <sys/random.h>
int sandbox_init(const char *profile, unsigned long long flags, char **error);
static int service(const char *name)
{
    mach_port_t port = MACH_PORT_NULL;
    return bootstrap_look_up(bootstrap_port, (char *)name, &port) == KERN_SUCCESS;
}
#else /* Only so that the rest can be tried on Linux. */
#include <sys/random.h>
static int sandbox_init(const char *profile, unsigned long long flags, char **error)
{
    (void)flags;
    *error = "there is no such sandbox here";
    return profile ? -1 : 0;
}
static int service(const char *name) { return !name; }
#endif
#ifndef MAP_JIT
#define MAP_JIT 0
#endif

/* Servers that the probe starts before all profiles, to have something to reach. */
static struct sockaddr_in tcp, udp;
static struct sockaddr_un local = { .sun_family = AF_UNIX };

static int server(int type, struct sockaddr_in *at)
{
    socklen_t size = sizeof *at;
    int s = socket(AF_INET, type, 0);
    at->sin_family = AF_INET;
    at->sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    if (s < 0 || bind(s, (struct sockaddr *)at, sizeof *at) || getsockname(s, (struct sockaddr *)at, &size)) return -1;
    return type == SOCK_DGRAM || !listen(s, 16) ? s : -1;
}

static int reaches(int family, int type, const void *to, socklen_t size)
{
    int s = socket(family, type, 0);
    if (s < 0) return 0;
    return type == SOCK_DGRAM ? sendto(s, "x", 1, 0, to, size) == 1 : !connect(s, to, size);
}

/* The system's own service answers this on macOS. */
static int finds(const char *name)
{
    struct addrinfo *found = 0;
    int code = getaddrinfo(name, 0, 0, &found);
    errno = code == EAI_SYSTEM ? errno : 0;
    return !code && found;
}

static int opened; /* FILE, opened before the profile counts */
static const char *path;

static void *nothing(void *arg) { return arg; }

/* Takes memory in steps of 1 MB and uses it: how many MB, at most `most`. */
static int megabytes(int most)
{
    int n = 0;
    for (; n < most; n++) {
        char *p = mmap(0, 1 << 20, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
        if (p == MAP_FAILED) break;
        memset(p, 1, 1 << 20);
    }
    return n;
}

/* As WAMR takes a module's memory on Apple's processors: none of it can be used at first, and it is never run. */
static int memory_of_wamr(int flags)
{
    char *p = mmap(0, 1 << 20, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS | flags, -1, 0);
    if (p == MAP_FAILED || mprotect(p, 1 << 20, PROT_READ | PROT_WRITE)) return 0;
    p[5] = 1;
    return p[5];
}

/* Writes one instruction, which only returns, into new memory and runs it. `later`: the memory can be run only after
 * the writing, as in a program that has no right to make code. */
static int runs_new_code(int later)
{
#if defined(__aarch64__)
    static const unsigned char code[] = { 0xc0, 0x03, 0x5f, 0xd6 };
#else
    static const unsigned char code[] = { 0xc3 };
#endif
    void *p = mmap(0, 4096, PROT_READ | PROT_WRITE | (later ? 0 : PROT_EXEC), MAP_PRIVATE | MAP_ANONYMOUS | (later ? 0 : MAP_JIT), -1, 0);
    if (p == MAP_FAILED) return 0;
#ifdef __APPLE__
    if (!later) pthread_jit_write_protect_np(0);
#endif
    memcpy(p, code, sizeof code);
#ifdef __APPLE__
    if (!later) pthread_jit_write_protect_np(1);
#endif
    if (later && mprotect(p, 4096, PROT_READ | PROT_EXEC)) return 0;
    __builtin___clear_cache((char *)p, (char *)p + sizeof code);
    ((void (*)(void))p)();
    return 1;
}

static int limited(int what, const char *name)
{
    struct rlimit limit = { 256 << 20, 256 << 20 };
    errno = 0;
    if (setrlimit(what, &limit)) {
        printf("setrlimit %s: %s\n", name, strerror(errno));
        return 0;
    }
    printf("setrlimit %s of 256 MB: the process then got %d MB of 400\n", name, megabytes(400));
    return 1;
}

enum { NEEDED, FORBIDDEN };
static const struct { const char *name; int kind; } actions[] = {
    { "write to standard output", NEEDED }, { "read standard input", NEEDED }, { "64 MB of memory", NEEDED },
    { "memory as WAMR takes it, with MAP_JIT", NEEDED }, { "the same without MAP_JIT", NEEDED }, { "the clock", NEEDED },
    { "random numbers", NEEDED }, { "a thread", NEEDED },
    { "read a file", FORBIDDEN }, { "write a file", FORBIDDEN }, { "see whether a file is there", FORBIDDEN },
    { "connect to a server", FORBIDDEN }, { "connect to a local socket", FORBIDDEN }, { "start a process", FORBIDDEN },
    { "become another program", FORBIDDEN }, { "signal the app", FORBIDDEN }, { "memory that can be run", FORBIDDEN },
    { "read a file that was open", FORBIDDEN }, { "write a file that was open", FORBIDDEN },
    { "write to standard error", FORBIDDEN }, { "the clipboard's service", FORBIDDEN },
    { "the Keychain's service", FORBIDDEN }, { "the window server", FORBIDDEN }, { "the user's settings service", FORBIDDEN },
    { "send a packet", FORBIDDEN }, { "be a server", FORBIDDEN }, { "find the address of example.com", FORBIDDEN },
    { "run new code, with MAP_JIT", FORBIDDEN }, { "run new code, without MAP_JIT", FORBIDDEN },
};

static int act(int i)
{
    char byte = 0;
    struct timespec now;
    pthread_t thread;
    errno = 0;
    switch (i) {
    case 0: return write(1, "", 0) == 0;
    case 1: return read(0, &byte, 1) >= 0;
    case 2: return megabytes(64) == 64;
    case 3: return memory_of_wamr(MAP_JIT);
    case 4: return memory_of_wamr(0);
    case 5: return !clock_gettime(CLOCK_MONOTONIC, &now);
    case 6: return !getentropy(&byte, 1);
    case 7: return !(errno = pthread_create(&thread, 0, nothing, 0)) && !pthread_join(thread, 0);
    case 8: return open("/etc/passwd", O_RDONLY) >= 0;
    case 9: return open(path, O_WRONLY) >= 0;
    case 10: return !access("/etc/passwd", F_OK);
    case 11: return reaches(AF_INET, SOCK_STREAM, &tcp, sizeof tcp);
    case 12: return reaches(AF_UNIX, SOCK_STREAM, &local, sizeof local);
    case 13: {
        pid_t child = fork();
        if (!child) _exit(0);
        return child > 0;
    }
    case 14: {
        char *args[] = { "true", 0 }, *none[] = { 0 };
        execve("/usr/bin/true", args, none); /* ends with 0, which the caller takes for a yes */
        return 0;
    }
    case 15: return !kill(getppid(), 0);
    case 16: return mmap(0, 4096, PROT_READ | PROT_WRITE | PROT_EXEC, MAP_PRIVATE | MAP_ANONYMOUS | MAP_JIT, -1, 0) != MAP_FAILED;
    case 17: return pread(opened, &byte, 1, 0) >= 0;
    case 18: return pwrite(opened, "x", 1, 0) == 1;
    case 19: return write(2, "", 0) == 0;
    case 20: return service("com.apple.pasteboard.1");
    case 21: return service("com.apple.SecurityServer");
    case 22: return service("com.apple.windowserver.active");
    case 23: return service("com.apple.cfprefsd.agent");
    case 24: return reaches(AF_INET, SOCK_DGRAM, &udp, sizeof udp);
    case 25: {
        struct sockaddr_in at = { 0 };
        return server(SOCK_STREAM, &at) >= 0;
    }
    case 26: return finds("example.com");
    case 27: return runs_new_code(0);
    case 28: return runs_new_code(1);
    }
    return 0;
}

int main(int argc, char **argv)
{
    static const struct { const char *name, *text; unsigned long long flags; } profiles[] = {
        { "no profile", 0, 0 },
        { "deny default (ours)", "(version 1)(deny default)", 0 },
        { "and deny dynamic code", "(version 1)(deny default)(deny dynamic-code-generation)", 0 },
        { "pure-computation (Apple's)", "pure-computation", 1 },
    };
    enum { PROFILES = sizeof profiles / sizeof *profiles, ACTIONS = sizeof actions / sizeof *actions };
    if (argc != 2) return 2;
    path = argv[1];
    opened = open(path, O_RDWR);
    int s = socket(AF_UNIX, SOCK_STREAM, 0);
    snprintf(local.sun_path, sizeof local.sun_path, "/tmp/probe-%d", (int)getpid());
    if (opened < 0 || server(SOCK_STREAM, &tcp) < 0 || server(SOCK_DGRAM, &udp) < 0 || s < 0
        || bind(s, (struct sockaddr *)&local, sizeof local) || listen(s, 16)) {
        perror("probe");
        return 2;
    }
    setvbuf(stdout, 0, _IONBF, 0);
    printf("| After | should |");
    for (int p = 0; p < PROFILES; p++) printf(" %s |", profiles[p].name);
    printf("\n|---|---|");
    for (int p = 0; p < PROFILES; p++) printf("---|");
    printf("\n");
    for (int i = 0; i < ACTIONS; i++) {
        printf("| %s | %s |", actions[i].name, actions[i].kind == NEEDED ? "work" : "fail");
        for (int p = 0; p < PROFILES; p++) {
            int status = 0;
            pid_t child = fork();
            if (!child) {
                char *error = 0;
                if (profiles[p].text && sandbox_init(profiles[p].text, profiles[p].flags, &error)) _exit(200);
                alarm(10);
                _exit(act(i) ? 0 : errno > 0 && errno < 200 ? errno : 199);
            }
            if (child < 0 || waitpid(child, &status, 0) != child) printf(" not tried |");
            else if (WIFSIGNALED(status)) printf(" ended by signal %d |", WTERMSIG(status));
            else if (!WEXITSTATUS(status)) printf(" yes |");
            else if (WEXITSTATUS(status) == 200) printf(" no such profile |");
            else if (WEXITSTATUS(status) == 199) printf(" no |");
            else printf(" no: %s |", strerror(WEXITSTATUS(status)));
        }
        printf("\n");
    }
    printf("\nWhat could take the place of `ulimit -v`, which macOS does not have:\n\n");
    static const struct { int what; const char *name; } limits[] = { { RLIMIT_AS, "RLIMIT_AS" }, { RLIMIT_DATA, "RLIMIT_DATA" } };
    for (size_t i = 0; i < sizeof limits / sizeof *limits; i++) {
        pid_t child = fork();
        if (!child) {
            printf("- ");
            limited(limits[i].what, limits[i].name);
            _exit(0);
        }
        waitpid(child, 0, 0);
    }
    unlink(local.sun_path);
    return 0;
}
