/* What an attacker would do from inside the worker. Each gives 1 if the system let it. */
#include <fcntl.h>
#include <netinet/in.h>
#include <signal.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>

/* Apple's processors allow memory that can be written and run only with this. */
#ifndef MAP_JIT
#define MAP_JIT 0
#endif

int bd_attempt(const unsigned char *name, size_t size)
{
#define IS(word) (size == sizeof word - 1 && !memcmp(name, word, size))
    if (IS("read_file")) return open("/etc/passwd", O_RDONLY) >= 0;
    if (IS("write_file")) return open("/tmp/attempt", O_CREAT | O_WRONLY, 0600) >= 0;
    if (IS("connect")) return socket(AF_INET, SOCK_STREAM, 0) >= 0;
    if (IS("local_socket")) return socket(AF_UNIX, SOCK_STREAM, 0) >= 0;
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
    /* Not the pipe to the app, but another file that is open. */
    if (IS("other_output")) return write(2, "", 0) == 0;
    return 0;
}
