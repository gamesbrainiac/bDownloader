# syntax=docker/dockerfile:1
# Builds libcurl (./build). The same pinned base as docker/Dockerfile, and the same build arguments.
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
    ca-certificates clang-18 cmake gnupg libc6-dev make xz-utils
ln -s /usr/bin/clang-18 /usr/local/bin/clang
rm -rf /etc/apt/sources.list.d /var/lib/apt/lists/*
mv /tmp/sources.orig /etc/apt/sources.list.d
SH
ENV CC=clang
