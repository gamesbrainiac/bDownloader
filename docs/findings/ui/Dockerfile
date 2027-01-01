# syntax=docker/dockerfile:1
# Spike P1F-203: builds the spike window on Ubuntu 24.04 and opens it with no GPU and no screen.
# Behind a proxy that re-signs TLS: pass HTTPS_PROXY, APT_HTTPS=1 and a secret "ca". None is kept.
FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09 AS base
ARG APT_HTTPS=0
RUN --mount=type=secret,id=ca,mode=0444 <<'SH'
set -eu
cat > /usr/local/bin/apt-add <<'ADD'
#!/bin/sh
set -eu
cp -a /etc/apt/sources.list.d /tmp/sources.orig
opts=""
if [ "${APT_HTTPS:-0}" = 1 ]; then
    sed -i 's|http://|https://|g' /etc/apt/sources.list.d/*
    if [ -f /run/secrets/ca ]; then opts="-o Acquire::https::CaInfo=/run/secrets/ca"; fi
fi
apt-get $opts update
DEBIAN_FRONTEND=noninteractive apt-get $opts install -y --no-install-recommends "$@"
rm -rf /etc/apt/sources.list.d /var/lib/apt/lists/*
mv /tmp/sources.orig /etc/apt/sources.list.d
ADD
chmod +x /usr/local/bin/apt-add
SH

FROM base AS build
ARG APT_HTTPS=0
ARG TARGETARCH
RUN --mount=type=secret,id=ca,mode=0444 APT_HTTPS=$APT_HTTPS apt-add \
    ca-certificates curl git unzip xz-utils clang-19 lld-19 libc6-dev \
    libwayland-dev libxcb1-dev libxcb-randr0-dev libxkbcommon-dev \
    libfreetype-dev libharfbuzz-dev libfontconfig-dev \
    && ln -s /usr/bin/clang-19 /usr/local/bin/clang && ln -s /usr/bin/ld.lld-19 /usr/local/bin/ld.lld
RUN --mount=type=secret,id=ca,mode=0444 <<'SH'
set -eu
[ ! -f /run/secrets/ca ] || export CURL_CA_BUNDLE=/run/secrets/ca
case "$TARGETARCH" in
    amd64) arch=x86_64 blood=634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab
           garch=x86_64 gpu=95a4d90c071005a98d03eab348beaa6b07e16eb00d1dcdb9f8348f75eb97ec5a ;;
    arm64) arch=arm64 blood=db755c912a1de54152ba1cb7bebcc0cf7266356416df4f29e650df3bae96a387
           garch=aarch64 gpu=015fcdf1dbae82e614a783cc38017e5399ae0927a889fe9b69c9b664bc61b47a ;;
    *) exit 1 ;;
esac
get() { curl -fsSL --proto '=https' --retry 3 -o "$1" "$2"; echo "$3  $1" | sha256sum -c -; }
get /tmp/blood.tgz "https://github.com/anomalyco/blood/releases/download/v0.0.30/blood-0.0.30-linux-$arch.tar.gz" "$blood"
mkdir /opt/blood && tar -xzf /tmp/blood.tgz -C /opt/blood --no-same-owner
get /tmp/gpu.zip "https://github.com/gfx-rs/wgpu-native/releases/download/v29.0.1.1/wgpu-linux-$garch-release.zip" "$gpu"
mkdir /opt/wgpu && unzip -q /tmp/gpu.zip -d /opt/wgpu
cp -r /opt/wgpu/include/webgpu /usr/local/include/
cp /opt/wgpu/lib/libwgpu_native.so /usr/local/lib/
rm /tmp/blood.tgz /tmp/gpu.zip
SH
ENV PATH=/opt/blood:$PATH BLOOD_TOOLCHAIN=local

COPY spike/ /src/
WORKDIR /src
RUN --mount=type=secret,id=ca,mode=0444 <<'SH'
set -eu
[ ! -f /run/secrets/ca ] || export GIT_SSL_CAINFO=/run/secrets/ca SSL_CERT_FILE=/run/secrets/ca
blood pkg fetch
blood test
# 1. wgpu-native as a shared library in a folder beside the program.
BLOOD_CC=/src/clang-origin blood build uispike.main --release -o /out/shared/uispike
mkdir -p /out/shared/lib && cp /usr/local/lib/libwgpu_native.so /out/shared/lib/
# 2. wgpu-native linked in: the linker takes the static library when the shared one is absent.
rm /usr/local/lib/libwgpu_native.so && cp /opt/wgpu/lib/libwgpu_native.a /usr/local/lib/
blood build uispike.main --release -o /out/static/uispike
SH

# Only what a user's machine needs, plus the virtual screen and the tools that drive it.
FROM base AS run
ARG APT_HTTPS=0
RUN --mount=type=secret,id=ca,mode=0444 APT_HTTPS=$APT_HTTPS apt-add \
    libwayland-client0 libxcb1 libxcb-randr0 libxkbcommon0 libfreetype6 libharfbuzz0b libfontconfig1 \
    libgcc-s1 libvulkan1 fonts-dejavu-core
ARG GPU_PACKAGE=mesa-vulkan-drivers
RUN --mount=type=secret,id=ca,mode=0444 APT_HTTPS=$APT_HTTPS apt-add \
    $GPU_PACKAGE xvfb xdotool xclip imagemagick weston wl-clipboard procps
COPY --from=build /out /opt/spike
COPY drive.sh /usr/local/bin/drive
COPY wayland.sh /usr/local/bin/wayland
RUN useradd -m user
USER user
CMD ["drive", "/out"]
