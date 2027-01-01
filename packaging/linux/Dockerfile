# syntax=docker/dockerfile:1
# The image that makes the Linux packages. Base by digest, downloads by release and SHA-256.
# Ubuntu packages come from the signed Ubuntu archive and take the newest security update.
FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09
ARG APT_HTTPS=0
RUN --mount=type=secret,id=ca,mode=0444 <<'SH'
set -eu
cp -a /etc/apt/sources.list.d /tmp/sources.orig
opts=""
if [ "$APT_HTTPS" = 1 ]; then
    sed -i 's|http://|https://|g' /etc/apt/sources.list.d/*
    if [ -f /run/secrets/ca ]; then opts="-o Acquire::https::CaInfo=/run/secrets/ca"; fi
fi
apt-get $opts update
DEBIAN_FRONTEND=noninteractive apt-get $opts install -y --no-install-recommends \
    binutils ca-certificates curl rpm squashfs-tools
rm -rf /etc/apt/sources.list.d /var/lib/apt/lists/*
mv /tmp/sources.orig /etc/apt/sources.list.d
SH
# The start of every AppImage, for each architecture (AppImage/type2-runtime, release 20251108).
RUN --mount=type=secret,id=ca,mode=0444 <<'SH'
set -eu
[ ! -f /run/secrets/ca ] || export CURL_CA_BUNDLE=/run/secrets/ca
mkdir /opt/appimage
get() {
    curl -fsSL --proto '=https' --retry 3 -o "/opt/appimage/runtime-$1" \
        "https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-$1"
    echo "$2  /opt/appimage/runtime-$1" | sha256sum -c -
}
get x86_64 2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d
get aarch64 00cbdfcf917cc6c0ff6d3347d59e0ca1f7f45a6df1a428a0d6d8a78664d87444
chmod -R a+rX /opt/appimage
SH
