# syntax=docker/dockerfile:1
# The container that docker/extract/check runs in: the base of the project's image, with 7-Zip from
# the Ubuntu archive. The `check` script passes the base image and the same optional proxy settings
# as scripts/docker-build.
ARG BASE
FROM ${BASE}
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
DEBIAN_FRONTEND=noninteractive apt-get $opts install -y --no-install-recommends 7zip
rm -rf /etc/apt/sources.list.d /var/lib/apt/lists/*
mv /tmp/sources.orig /etc/apt/sources.list.d
SH
