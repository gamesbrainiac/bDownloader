/* The two places where Windows keeps credentials for one user. Each function gives 0 or a Windows
 * error. The values are made up. */
#define WIN32_LEAN_AND_MEAN
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <dpapi.h>
#include <wincred.h>
#include <stdint.h>
#include <string.h>

enum { DIFFERENT = 20000 };

/* Credential Manager: writes, reads back and deletes one entry of `size` bytes. */
uint32_t bd_secret_manager(const uint8_t *value, size_t size) {
    wchar_t target[] = L"bdownloader-trial", user[] = L"made-up";
    CREDENTIALW entry = { 0 };
    entry.Type = CRED_TYPE_GENERIC;
    entry.TargetName = target;
    entry.UserName = user;
    entry.CredentialBlobSize = (DWORD)size;
    entry.CredentialBlob = (LPBYTE)value;
    entry.Persist = CRED_PERSIST_LOCAL_MACHINE;
    if (!CredWriteW(&entry, 0)) return GetLastError();
    PCREDENTIALW found = NULL;
    uint32_t result = 0;
    if (!CredReadW(target, CRED_TYPE_GENERIC, 0, &found)) result = GetLastError();
    else if (found->CredentialBlobSize != size || memcmp(found->CredentialBlob, value, size)) result = DIFFERENT;
    if (found) CredFree(found);
    if (!CredDeleteW(target, CRED_TYPE_GENERIC, 0) && !result) result = GetLastError();
    return result;
}

static uint32_t copy_out(DATA_BLOB *from, uint8_t *to, size_t room, uint32_t *size) {
    uint32_t result = from->cbData > room ? ERROR_MORE_DATA : 0;
    if (!result) { memcpy(to, from->pbData, from->cbData); *size = from->cbData; }
    SecureZeroMemory(from->pbData, from->cbData);
    LocalFree(from->pbData);
    return result;
}

/* DPAPI: encrypts for this user on this machine. The app keeps the result in a file. */
uint32_t bd_secret_seal(const uint8_t *value, size_t size, uint8_t *to, size_t room, uint32_t *written) {
    DATA_BLOB in = { (DWORD)size, (BYTE *)value }, out = { 0 };
    if (!CryptProtectData(&in, L"bDownloader trial", NULL, NULL, NULL, CRYPTPROTECT_UI_FORBIDDEN, &out)) return GetLastError();
    return copy_out(&out, to, room, written);
}

uint32_t bd_secret_open(const uint8_t *value, size_t size, uint8_t *to, size_t room, uint32_t *written) {
    DATA_BLOB in = { (DWORD)size, (BYTE *)value }, out = { 0 };
    if (!CryptUnprotectData(&in, NULL, NULL, NULL, NULL, CRYPTPROTECT_UI_FORBIDDEN, &out)) return GetLastError();
    return copy_out(&out, to, room, written);
}
