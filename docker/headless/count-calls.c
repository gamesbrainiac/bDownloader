/* Runs a program and counts the system calls of all its threads and child processes.
 *   count-calls OUT PROGRAM [ARGUMENT...]
 * Writes the number to the file OUT, and ends with the program's exit code. Linux only. The program runs much
 * more slowly than usual. */
#include <errno.h>
#include <signal.h>
#include <stdio.h>
#include <sys/ptrace.h>
#include <sys/wait.h>
#include <unistd.h>

int main(int argc, char **argv) {
    if (argc < 3) return 2;
    pid_t child = fork();
    if (child < 0) return 2;
    if (child == 0) {
        if (ptrace(PTRACE_TRACEME, 0, 0, 0) != 0) _exit(126);
        raise(SIGSTOP);
        execv(argv[2], argv + 2);
        _exit(127);
    }
    int status;
    if (waitpid(child, &status, 0) != child || !WIFSTOPPED(status)) return 2;
    long options = PTRACE_O_TRACESYSGOOD | PTRACE_O_TRACECLONE | PTRACE_O_TRACEFORK | PTRACE_O_TRACEVFORK |
                   PTRACE_O_TRACEEXEC | PTRACE_O_EXITKILL;
    if (ptrace(PTRACE_SETOPTIONS, child, 0, options) != 0) return 2;
    ptrace(PTRACE_SYSCALL, child, 0, 0);
    unsigned long long stops = 0;
    int code = 2;
    for (;;) {
        pid_t at = waitpid(-1, &status, __WALL);
        if (at < 0) {
            if (errno == EINTR) continue;
            break; /* no one is left */
        }
        if (WIFEXITED(status) || WIFSIGNALED(status)) {
            if (at == child) code = WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
            continue;
        }
        int sig = WSTOPSIG(status);
        if (sig == (SIGTRAP | 0x80)) {
            stops++; /* once when a call begins, and once when it ends */
            sig = 0;
        } else if (sig == SIGTRAP || sig == SIGSTOP) {
            sig = 0; /* a new thread, or exec */
        }
        ptrace(PTRACE_SYSCALL, at, 0, (long)sig);
    }
    FILE *out = fopen(argv[1], "w");
    if (!out) return 2;
    fprintf(out, "%llu\n", stops / 2);
    return fclose(out) == 0 ? code : 2;
}
