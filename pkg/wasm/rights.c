/* Takes from this process what an engine does not need, before it sees a plugin file. An error in the engine's C code
 * could run code of the file, and that code could then do as much as the user. Afterwards it can only compute, answer
 * on the pipe to the app, and end. Nothing gives the rights back. docs/findings/wasm.md has the trial. */
#include "rights.h"

#if defined(__linux__)

#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <stddef.h>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <unistd.h>

#if defined(__x86_64__)
#define ARCH AUDIT_ARCH_X86_64
#elif defined(__aarch64__)
#define ARCH AUDIT_ARCH_AARCH64
#else
#error "no list of system calls for this processor"
#endif

#define DATA(field) BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, field))
/* Both processors are little endian, so the low half of an argument comes first. */
#define ARGUMENT(n) BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, args[n]))
#define GIVE(what) BPF_STMT(BPF_RET | BPF_K, what)
#define ALLOW(name) BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_##name, 0, 1), GIVE(SECCOMP_RET_ALLOW)
/* Only if this argument is the number. */
#define ALLOW_IF(name, n, number) \
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_##name, 0, 4), ARGUMENT(n), \
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, number, 0, 1), GIVE(SECCOMP_RET_ALLOW), GIVE(SECCOMP_RET_KILL_PROCESS)
/* Only if this argument has none of the bits. */
#define ALLOW_WITHOUT(name, n, bits) \
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_##name, 0, 4), ARGUMENT(n), \
    BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, bits, 1, 0), GIVE(SECCOMP_RET_ALLOW), GIVE(SECCOMP_RET_KILL_PROCESS)

/* mmap for memory that cannot be run, and with no file: the number of the file must be -1. */
#define ALLOW_NEW_MEMORY \
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_mmap, 0, 6), ARGUMENT(2), \
    BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, PROT_EXEC, 3, 0), ARGUMENT(4), \
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, 0xffffffff, 0, 1), GIVE(SECCOMP_RET_ALLOW), GIVE(SECCOMP_RET_KILL_PROCESS)

const char *bd_wasm_give_up_rights(void)
{
    struct sock_filter list[] = {
        DATA(arch), BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, ARCH, 1, 0), GIVE(SECCOMP_RET_KILL_PROCESS),
        DATA(nr),
        /* The pipes to the app. No other open file can be read, written or mapped. */
        ALLOW_IF(read, 0, STDIN_FILENO), ALLOW_IF(write, 0, STDOUT_FILENO),
        /* Memory, but none that can be run. */
        ALLOW(brk), ALLOW(munmap), ALLOW(mremap), ALLOW(madvise),
        ALLOW_NEW_MEMORY, ALLOW_WITHOUT(mprotect, 2, PROT_EXEC),
        ALLOW(futex), ALLOW(clock_gettime), ALLOW(getrandom), ALLOW(restart_syscall), ALLOW(rt_sigreturn),
        ALLOW(exit), ALLOW(exit_group),
        /* Everything else ends the process, so the link of this plugin fails as with any crash. */
        GIVE(SECCOMP_RET_KILL_PROCESS),
    };
    struct sock_fprog program = { sizeof list / sizeof list[0], list };
    if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)) return "the process can still get more rights";
    /* For all threads of the process. It gives the number of one that it cannot change. */
    if (syscall(__NR_seccomp, SECCOMP_SET_MODE_FILTER, SECCOMP_FILTER_FLAG_TSYNC, &program))
        return "the process cannot give up its rights";
    return 0;
}

#elif defined(__APPLE__)

/* Apple marks this function as deprecated, and has no other for a process outside an app sandbox. It takes back no file
 * that is open: bd.worker starts a worker with its two pipes and /dev/null.
 * The second rule refuses memory that can be written and run at once. packaging/wamr/add keeps WAMR from asking for it. */
int sandbox_init(const char *profile, unsigned long long flags, char **error);

const char *bd_wasm_give_up_rights(void)
{
    char *error = 0;
    return sandbox_init("(version 1)(deny default)(deny dynamic-code-generation)", 0, &error) ? "the process cannot give up its rights" : 0;
}

#elif defined(_WIN32)

/* A process cannot give up its rights there. So the app starts it without them (pkg/windows/contained.c), and it only looks whether that is so: in
 * a container without capabilities, and in a job that lets it start no other process. */
#include <windows.h>

const char *bd_wasm_give_up_rights(void)
{
    HANDLE token;
    DWORD inside = 0, size;
    union { TOKEN_GROUPS groups; BYTE space[4096]; } capabilities;
    JOBOBJECT_BASIC_LIMIT_INFORMATION limits;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return "the process cannot see its rights";
    BOOL read = GetTokenInformation(token, TokenIsAppContainer, &inside, sizeof inside, &size)
        && GetTokenInformation(token, TokenCapabilities, &capabilities, sizeof capabilities, &size);
    CloseHandle(token);
    if (!read || !inside || capabilities.groups.GroupCount) return "the process was started with rights";
    if (!QueryInformationJobObject(NULL, JobObjectBasicLimitInformation, &limits, sizeof limits, NULL)
        || !(limits.LimitFlags & JOB_OBJECT_LIMIT_ACTIVE_PROCESS) || limits.ActiveProcessLimit != 1) return "the process may start others";
    return 0;
}

/* In the place of WAMR's win_socket.c. The engine needs no network, and the container may not even let it ask for one. */
int init_winsock(void) { return 0; }
void deinit_winsock(void) { }

#else

const char *bd_wasm_give_up_rights(void) { return "there is no way yet to take rights from a process on this system"; }

#endif
