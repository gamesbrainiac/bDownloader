# syntax=docker/dockerfile:1
# What ../build compiles the release of the app in, on Linux: the compiler, Blood and wgpu-native of
# docker/window (its target `build`, bd-window-build), and the C library and desktop libraries of the
# oldest system that the app supports. A program built against them runs on that system and on newer ones.
FROM ubuntu:22.04@sha256:f8094bc50f643efc04935a4bc01e4050c7e117cfaefc6653c8215aa876f7762f AS sysroot
ARG APT_HTTPS=0
RUN --mount=type=secret,id=ca,mode=0444 <<'SH'
set -eu
cp -a /etc/apt/sources.list /tmp/sources.list
opts=""
if [ "$APT_HTTPS" = 1 ]; then
    sed -i 's|http://|https://|g' /etc/apt/sources.list
    if [ -f /run/secrets/ca ]; then opts="-o Acquire::https::CaInfo=/run/secrets/ca"; fi
fi
apt-get $opts update
DEBIAN_FRONTEND=noninteractive apt-get $opts install -y --no-install-recommends \
    libc6-dev libgcc-11-dev libwayland-dev libxcb1-dev libxcb-randr0-dev libxkbcommon-dev \
    libfreetype-dev libharfbuzz-dev libfontconfig-dev
mv /tmp/sources.list /etc/apt/sources.list
# arm64 has none, and the copy below asks for it.
mkdir -p /usr/lib64
rm -rf /var/lib/apt/lists/*
SH

FROM bd-window-build
# The headers must be where a compiler looks by itself: Blood refuses a package whose C code reads others
# outside its own folder. So the old system's take the place of the image's.
RUN rm -rf /usr/include
COPY --from=sysroot /usr/include /usr/include
COPY --from=sysroot /usr/include /sysroot/usr/include
COPY --from=sysroot /usr/lib /sysroot/usr/lib
COPY --from=sysroot /usr/lib64 /sysroot/usr/lib64
# Ubuntu keeps these as links into /usr, and the linker scripts name them.
RUN ln -s usr/lib /sysroot/lib && ln -s usr/lib64 /sysroot/lib64 && cp /usr/local/lib/libwgpu_native.a /sysroot/usr/lib/
# An absolute link in the sysroot would lead to this image's own libraries.
COPY --chmod=755 sysroot-links /usr/local/bin/sysroot-links
RUN sysroot-links /sysroot
# The compiler that Blood calls (BLOOD_CC): it compiles as usual, and links against the old system. Relocations
# are not packed, which glibc 2.35 cannot load. Each link leaves a map of what it took from where, for glibc-check.
RUN <<'SH'
set -eu
cat > /usr/local/bin/bd-cc <<'CC'
#!/bin/sh
for arg in "$@"; do
    case $arg in -c | -E) exec clang-19 "$@" ;; esac
done
exec clang-19 --sysroot=/sysroot --gcc-toolchain=/sysroot/usr -fuse-ld=lld \
    -Wno-unused-command-line-argument "$@" -Wl,-z,nopack-relative-relocs \
    -Wl,-Map=/work/link.map -Wl,--cref
CC
chmod 755 /usr/local/bin/bd-cc
SH
