// A stand-in for bDownloader, to test the Linux packages. NEVER RELEASED.
// It links the libraries the app needs (docs/findings/ui.md), so that a package with a missing
// dependency fails to start, and it looks for the Vulkan loader and a font as the app would.
#include <dlfcn.h>
#include <fontconfig/fontconfig.h>
#include <stdio.h>

int main(void) {
    puts("bDownloader stand-in: TEST ONLY, NOT A RELEASE");
    if (!dlopen("libvulkan.so.1", RTLD_NOW)) {
        fprintf(stderr, "no libvulkan.so.1\n");
        return 2;
    }
    FcPattern *pattern = FcPatternCreate();
    FcObjectSet *what = FcObjectSetBuild(FC_FAMILY, (char *)0);
    FcFontSet *fonts = FcFontList(NULL, pattern, what);
    if (!fonts || fonts->nfont == 0) {
        fprintf(stderr, "no font\n");
        return 2;
    }
    puts("stand-in started");
    return 0;
}
