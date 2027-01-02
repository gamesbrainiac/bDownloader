/* See own.blood. Each function gives 0 if it has done its work. None keeps a caller's pointer. */
#include <stddef.h>
#include <stdint.h>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdlib.h>

/* From werapi.h, which not every compiler for Windows has in one piece. */
__declspec(dllimport) HRESULT WINAPI WerSetFlags(DWORD flags);
enum { NO_HEAP_IN_REPORTS = 1 }; /* WER_FAULT_REPORTING_FLAG_NOHEAP */
#else
#include <fcntl.h>
#include <limits.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <unistd.h>

static int path_of(char to[PATH_MAX], const uint8_t *path, size_t size)
{
    if (size == 0 || size >= PATH_MAX || memchr(path, 0, size)) return -1;
    memcpy(to, path, size);
    to[size] = 0;
    return 0;
}
#endif
#ifdef __linux__
#include <sys/prctl.h>
#endif
#ifdef __GLIBC__
#include <malloc.h>
#endif
#ifdef __APPLE__
#include <stdio.h>
#include <sys/xattr.h>
#include <time.h>

/* Gatekeeper reads it. "0081" says: downloaded, and not opened yet. Then the time and the program. The number under which
 * macOS keeps a link could follow: there is none. */
#define MARK "com.apple.quarantine"
#endif

int32_t bd_own_keep_memory(void)
{
#ifdef _WIN32
    /* Windows Error Reporting writes the memory of a program that crashes, and may send it. With this mode Windows does not
     * start it for an error that no code of the program handles. */
    SetErrorMode(GetErrorMode() | SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX);
    /* abort() of C code would start it in another way. Now it only ends the process. */
    _set_abort_behavior(0, _WRITE_ABORT_MSG | _CALL_REPORTFAULT);
    /* No program can keep Windows out if the system itself ends it, as for a damaged heap. Then at least what the heap
     * holds stays out of the report. */
    return SUCCEEDED(WerSetFlags(NO_HEAP_IN_REPORTS)) ? 0 : -1;
#else
    struct rlimit none = { 0, 0 };
    int failed = setrlimit(RLIMIT_CORE, &none);
#ifdef __linux__
    /* A service such as systemd-coredump gets the memory in spite of the limit, but not that of a process like this. */
    if (prctl(PR_SET_DUMPABLE, 0, 0, 0, 0)) failed = -1;
#endif
    return failed;
#endif
}

/* 1: the folder belongs to somebody else. */
int32_t bd_own_close_folder(const uint8_t *path, size_t size)
{
#ifdef _WIN32
    /* The user's own profile keeps others out. */
    (void)path; (void)size;
    return 0;
#else
    char folder[PATH_MAX];
    struct stat now;
    if (path_of(folder, path, size)) return -1;
    /* All by one open folder, so that nobody can put another one in its place in between. */
    int open_folder = open(folder, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    if (open_folder < 0) return -1;
    int result = fstat(open_folder, &now) ? -1 : now.st_uid != geteuid() ? 1 : 0;
    if (result == 0 && (now.st_mode & 077) && fchmod(open_folder, 0700)) result = -1;
    close(open_folder);
    return result;
#endif
}

int32_t bd_own_mark(const uint8_t *path, size_t size)
{
#ifdef __APPLE__
    char file[PATH_MAX], mark[64];
    if (path_of(file, path, size)) return -1;
    int length = snprintf(mark, sizeof mark, "0081;%08llx;bDownloader;", (unsigned long long)time(NULL));
    return setxattr(file, MARK, mark, (size_t)length, 0, XATTR_NOFOLLOW);
#else
    /* Linux has no such mark, and for Windows there is bd.windows.mark_from_internet. */
    (void)path; (void)size;
    return -1;
#endif
}

int32_t bd_own_copy_mark(const uint8_t *from, size_t from_size, const uint8_t *to, size_t to_size)
{
#ifdef __APPLE__
    char archive[PATH_MAX], file[PATH_MAX], mark[1024];
    if (path_of(archive, from, from_size) || path_of(file, to, to_size)) return -1;
    ssize_t length = getxattr(archive, MARK, mark, sizeof mark, 0, XATTR_NOFOLLOW);
    if (length < 0) return -1;
    return setxattr(file, MARK, mark, (size_t)length, 0, XATTR_NOFOLLOW);
#else
    (void)from; (void)from_size; (void)to; (void)to_size;
    return -1;
#endif
}

int32_t bd_own_give_back(void)
{
#ifdef __GLIBC__
    /* A smaller limit would also have the buffers of downloads come from the system each time. */
    return mallopt(M_MMAP_THRESHOLD, 1 << 20) && mallopt(M_TRIM_THRESHOLD, 2 << 20) ? 0 : -1;
#else
    return -1;
#endif
}
