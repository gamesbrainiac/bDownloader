# The libcurl that bDownloader ships. Read by ./build, ./compile.sh and tools/libcurl-check.mjs.
# To change it, change the version and the checksum together, and run ./build and the check.
CURL_VERSION=8.24.0
CURL_SHA256=fc2186817a3966cc99567da5d7284bcd5ed0538d654a634f666ebeeeebe4b174
# The fingerprint that the signature of the archive must have. The key is curl-key.asc.
CURL_SIGNER=27EDEAF22F3ABCEB50DB9A125CC908FDB71E12C2
