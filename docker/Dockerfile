# syntax=docker/dockerfile:1
# The development and verification image. Build it with scripts/docker-build.
#
# Every download is fixed: images by digest, archives by version and SHA-256, git by commit, npm
# packages by the lockfile's integrity hashes. Ubuntu packages come from the signed Ubuntu archive
# and take the newest security update; they are not version-pinned. Two are for pkg/curl: its tests
# link libcurl4-openssl-dev, and docker/curl uses AddressSanitizer from libclang-rt-18-dev. Plugin files
# are linked by wasm-ld from lld-18.
#
# Optional, for builds behind a proxy that re-signs TLS: the standard HTTPS_PROXY build args, a
# secret with id "ca" (the CA bundle), and APT_HTTPS=1. None of them is kept in the image.

FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09 AS base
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
    ca-certificates clang-18 curl git libc6-dev libclang-rt-18-dev libcurl4-openssl-dev lld-18 xz-utils
ln -s /usr/bin/clang-18 /usr/local/bin/clang
ln -s /usr/bin/wasm-ld-18 /usr/local/bin/wasm-ld
rm -rf /etc/apt/sources.list.d /var/lib/apt/lists/*
mv /tmp/sources.orig /etc/apt/sources.list.d
SH

FROM base AS blood
ARG TARGETARCH
RUN --mount=type=secret,id=ca,mode=0444 <<'SH'
set -eu
[ ! -f /run/secrets/ca ] || export CURL_CA_BUNDLE=/run/secrets/ca
version=0.0.30
case "$TARGETARCH" in
    amd64) arch=x86_64 sum=634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab ;;
    arm64) arch=arm64 sum=db755c912a1de54152ba1cb7bebcc0cf7266356416df4f29e650df3bae96a387 ;;
    *) echo "unsupported architecture: $TARGETARCH" >&2; exit 1 ;;
esac
curl -fsSL --proto '=https' --retry 3 -o /tmp/blood.tar.gz \
    "https://github.com/anomalyco/blood/releases/download/v$version/blood-$version-linux-$arch.tar.gz"
echo "$sum  /tmp/blood.tar.gz" | sha256sum -c -
mkdir -p /opt/blood
tar -xzf /tmp/blood.tar.gz -C /opt/blood --no-same-owner
chmod -R a+rX,go-w /opt/blood
rm /tmp/blood.tar.gz
SH

FROM blood AS haemo
RUN --mount=type=secret,id=ca,mode=0444 <<'SH'
set -eu
[ ! -f /run/secrets/ca ] || export GIT_SSL_CAINFO=/run/secrets/ca SSL_CERT_FILE=/run/secrets/ca
export PATH="/opt/blood:$PATH" BLOOD_TOOLCHAIN_AUTO=0
commit=05fc30424655710681977557dff42ea7bdf1719a
git init -q /src
cd /src
git fetch -q --depth 1 https://github.com/gamesbrainiac/haemoglobin "$commit"
git checkout -q FETCH_HEAD
[ "$(git rev-parse HEAD)" = "$commit" ]
blood pkg fetch
blood build haemo.cli.main --release -o /out/haemo
SH

FROM base AS node
ARG TARGETARCH
COPY docker/npm/package.json docker/npm/package-lock.json /opt/npm/
RUN --mount=type=secret,id=ca,mode=0444 <<'SH'
set -eu
[ ! -f /run/secrets/ca ] || export CURL_CA_BUNDLE=/run/secrets/ca NODE_EXTRA_CA_CERTS=/run/secrets/ca
version=22.24.0
case "$TARGETARCH" in
    amd64) arch=x64 sum=d97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2 ;;
    arm64) arch=arm64 sum=2c80687029b236cb3db838be270e061391b6cee0bf32ac9aa303a3f15c405152 ;;
    *) echo "unsupported architecture: $TARGETARCH" >&2; exit 1 ;;
esac
curl -fsSL --proto '=https' --retry 3 -o /tmp/node.tar.xz \
    "https://nodejs.org/dist/v$version/node-v$version-linux-$arch.tar.xz"
echo "$sum  /tmp/node.tar.xz" | sha256sum -c -
mkdir -p /opt/node
tar -xJf /tmp/node.tar.xz -C /opt/node --strip-components=1 --no-same-owner
PATH="/opt/node/bin:$PATH" npm ci --prefix /opt/npm --ignore-scripts --no-audit --no-fund
SH

# gitleaks' own multi-architecture image, v8.30.1.
FROM zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f AS gitleaks

FROM base
ARG DEV_UID=1000
ARG DEV_GID=1000
COPY --from=blood /opt/blood /opt/blood
COPY --from=haemo /out/haemo /usr/local/bin/haemo
COPY --from=node /opt/node /opt/node
COPY --from=node /opt/npm /opt/npm
COPY --from=gitleaks /usr/bin/gitleaks /usr/local/bin/gitleaks
# HOME is world-writable (sticky), so `docker run --user <any uid>` also works.
RUN <<'SH'
set -eu
userdel -r ubuntu
groupadd -o -g "$DEV_GID" dev
useradd -o -u "$DEV_UID" -g dev -m -s /bin/bash dev
chmod 1777 /home/dev
git config --system --add safe.directory /work
mkdir /work
chown dev:dev /work
SH
# BLOOD_TOOLCHAIN_AUTO=0: a different toolchain pin fails instead of downloading one.
ENV PATH=/opt/blood:/opt/node/bin:/opt/npm/node_modules/.bin:$PATH \
    HOME=/home/dev \
    BLOOD_TOOLCHAIN_AUTO=0 \
    OPENSPEC_TELEMETRY=0 \
    DO_NOT_TRACK=1
USER dev
WORKDIR /work
CMD ["bash"]
