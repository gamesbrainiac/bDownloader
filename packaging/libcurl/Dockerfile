# syntax=docker/dockerfile:1
# Builds libcurl (./build), with the same build arguments as docker/Dockerfile. The base is the oldest glibc that the
# app supports (packaging/app): a library built against a newer one does not link there.
FROM ubuntu:22.04@sha256:f8094bc50f643efc04935a4bc01e4050c7e117cfaefc6653c8215aa876f7762f
ARG APT_HTTPS=0
RUN --mount=type=secret,id=ca,mode=0444 <<'SH'
set -eu
cp -a /etc/apt/sources.list /etc/apt/sources.list.d /tmp/
opts=""
if [ "$APT_HTTPS" = 1 ]; then
    sed -i 's|http://|https://|g' /etc/apt/sources.list
    if [ -f /run/secrets/ca ]; then opts="-o Acquire::https::CaInfo=/run/secrets/ca"; fi
fi
apt-get $opts update
DEBIAN_FRONTEND=noninteractive apt-get $opts install -y --no-install-recommends \
    ca-certificates clang-15 cmake gnupg libc6-dev make xz-utils
ln -s /usr/bin/clang-15 /usr/local/bin/clang
rm -rf /etc/apt/sources.list.d /var/lib/apt/lists/*
mv /tmp/sources.list /etc/apt/
mv /tmp/sources.list.d /etc/apt/
SH
ENV CC=clang
