# syntax=docker/dockerfile:1
# Trial P6DA-303: our title bar under Weston, GNOME's compositor (Mutter) and labwc, with no GPU and
# no screen. `build` runs the headless tests and the scripted compositor. Run ./trial to build and
# start it. Proxy and CA: as in ../Dockerfile.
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
    ca-certificates curl git unzip xz-utils clang-19 lld-19 libc6-dev pkg-config \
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
cp /opt/wgpu/lib/libwgpu_native.a /usr/local/lib/
rm /tmp/blood.tgz /tmp/gpu.zip
SH
ENV PATH=/opt/blood:$PATH BLOOD_TOOLCHAIN=local

# The patched copy, made outside by third_party/blood-ui/apply, where the trial's workspace has it.
COPY --from=blood-ui src/ /src/blood-ui/src/
COPY frame_probe.c /src/
RUN <<'SH'
set -eu
ui=/src/blood-ui/src/ui
libs="wayland-client xkbcommon xcb xcb-randr"
clang -std=c23 -Wall -Wextra -Wshadow -Werror -pthread -I$ui -I$ui/linux -I$ui/linux/third_party -I$ui/mac \
    -ffunction-sections -fdata-sections -fsanitize=undefined -fsanitize-trap=undefined $(pkg-config --cflags $libs) \
    /src/frame_probe.c $ui/linux/protocols_linux.c -Wl,--gc-sections $(pkg-config --libs $libs) -lm -o /tmp/probe
/tmp/probe
SH
COPY workspace.blood package.lock /src/
COPY spike/ /src/spike/
WORKDIR /src
RUN --mount=type=secret,id=ca,mode=0444 <<'SH'
set -eu
[ ! -f /run/secrets/ca ] || export GIT_SSL_CAINFO=/run/secrets/ca SSL_CERT_FILE=/run/secrets/ca
blood pkg fetch
blood test
blood build barspike.main --release -o /out/barspike
SH

FROM base AS run
ARG APT_HTTPS=0
RUN --mount=type=secret,id=ca,mode=0444 APT_HTTPS=$APT_HTTPS apt-add \
    libwayland-client0 libxcb1 libxcb-randr0 libxkbcommon0 libfreetype6 libharfbuzz0b libfontconfig1 \
    libgcc-s1 libvulkan1 fonts-dejavu-core mesa-vulkan-drivers libgl1-mesa-dri libegl1 \
    xvfb xdotool imagemagick weston mutter labwc dbus dbus-x11 procps
COPY --from=build /out/barspike /opt/barspike
COPY drive.sh /usr/local/bin/drive
RUN useradd -m user
USER user
