/* Starts with the libraries that the app's window needs, as the app would if it were its own worker. */
#include "start.h"
#include <objbase.h>

/* By hand, because some of Microsoft's headers for them are only for C++. */
HRESULT WINAPI D3D12CreateDevice(void *, int, const IID *, void **);
HRESULT WINAPI CreateDXGIFactory2(UINT, const IID *, void **);
HRESULT WINAPI DWriteCreateFactory(int, const IID *, void **);

int main(void)
{
    /* Never true, and the compiler does not know it: the program only has to need them. */
    volatile int never = 0;
    DWORD done;
    if (never) {
        void *got = NULL;
        IID any = { 0 };
        GetDC(NULL), GetPixel(NULL, 0, 0), CoInitialize(NULL);
        D3D12CreateDevice(NULL, 0, &any, &got);
        CreateDXGIFactory2(0, &any, &got);
        DWriteCreateFactory(0, &any, &got);
    }
    WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), "begun", 5, &done, NULL);
    return 0;
}
