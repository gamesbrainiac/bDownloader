/* Tries apps/bdownloader/own.c: own FOLDER. Exit 0 if all is as it should be. On Linux it only tries the memory. */
#include "../../../apps/bdownloader/own.c"

#include <stdio.h>
#include <string.h>

static int failed;
static void check(const char *what, int yes)
{
    printf("%-4s %s\n", yes ? "yes" : "no", what);
    if (!yes) failed = 1;
}

#ifdef __APPLE__
static ssize_t mark_of(const char *path, char to[1024]) { return getxattr(path, MARK, to, 1023, 0, XATTR_NOFOLLOW); }

static void marks(const char *folder)
{
    char archive[PATH_MAX], file[PATH_MAX], final[PATH_MAX], plain[PATH_MAX], first[1024] = { 0 }, second[1024] = { 0 };
    snprintf(archive, sizeof archive, "%s/a.zip.part", folder);
    snprintf(final, sizeof final, "%s/a.zip", folder);
    snprintf(file, sizeof file, "%s/unpacked", folder);
    snprintf(plain, sizeof plain, "%s/plain", folder);
    const char *all[] = { archive, file, plain };
    for (int i = 0; i < 3; i++) {
        FILE *f = fopen(all[i], "w");
        if (!f || fclose(f)) { check("the files can be made", 0); return; }
    }
    check("a file without a mark gives none", bd_own_copy_mark((const uint8_t *)plain, strlen(plain), (const uint8_t *)file, strlen(file)) != 0 && mark_of(file, second) < 0);
    check("a file can be marked", bd_own_mark((const uint8_t *)archive, strlen(archive)) == 0);
    check("it keeps the mark with another name", rename(archive, final) == 0 && mark_of(final, first) > 0);
    printf("     %s\n", first);
    check("the mark has the app's name", strstr(first, ";bDownloader;") != NULL);
    check("and ends there", strlen(first) > 13 && strcmp(first + strlen(first) - 13, ";bDownloader;") == 0);
    check("another file gets the same", bd_own_copy_mark((const uint8_t *)final, strlen(final), (const uint8_t *)file, strlen(file)) == 0 && mark_of(file, second) > 0 && strcmp(first, second) == 0);
    unlink(final); unlink(file); unlink(plain);
}
#endif

static void folders(const char *parent)
{
    char folder[PATH_MAX];
    struct stat now;
    snprintf(folder, sizeof folder, "%s/open-folder", parent);
    if (mkdir(folder, 0700) || chmod(folder, 0777)) { check("a folder can be made", 0); return; }
    check("an open folder of the user is closed to others", bd_own_close_folder((const uint8_t *)folder, strlen(folder)) == 0 && stat(folder, &now) == 0 && (now.st_mode & 0777) == 0700);
    rmdir(folder);
    /* It belongs to the system. */
    check("a folder of another user is refused", geteuid() == 0 || bd_own_close_folder((const uint8_t *)"/usr", 4) == 1);
}

int main(int count, char **args)
{
    struct rlimit now;
    if (count != 2) return 2;
    folders(args[1]);
    check("a crash writes no memory to a file", bd_own_keep_memory() == 0 && getrlimit(RLIMIT_CORE, &now) == 0 && now.rlim_cur == 0 && now.rlim_max == 0);
#ifdef __APPLE__
    marks(args[1]);
#endif
    return failed;
}
