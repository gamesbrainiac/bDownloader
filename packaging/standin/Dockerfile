# syntax=docker/dockerfile:1
# Compiles the Linux stand-in program. TEST ONLY.
FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09 AS build
ARG APT_HTTPS=0
RUN --mount=type=secret,id=ca,mode=0444 <<'SH'
set -eu
opts=""
if [ "$APT_HTTPS" = 1 ]; then
    sed -i 's|http://|https://|g' /etc/apt/sources.list.d/*
    if [ -f /run/secrets/ca ]; then opts="-o Acquire::https::CaInfo=/run/secrets/ca"; fi
fi
apt-get $opts update
DEBIAN_FRONTEND=noninteractive apt-get $opts install -y --no-install-recommends \
    gcc libc6-dev libwayland-dev libxcb1-dev libxcb-randr0-dev libxkbcommon-dev \
    libfreetype-dev libharfbuzz-dev libfontconfig-dev
SH
COPY standin.c /src/
RUN mkdir /out && gcc -O2 -s -o /out/bdownloader /src/standin.c -Wl,--no-as-needed \
    -lwayland-client -lxcb -lxcb-randr -lxkbcommon -lfreetype -lharfbuzz -lfontconfig -lgcc_s

FROM scratch
COPY --from=build /out/bdownloader /
