# shellcheck shell=bash
# The `docker build` arguments for a machine behind a proxy, as in scripts/docker-build.
# Sets build_args. Nothing of this is kept in an image.
build_args=()
proxy=${HTTPS_PROXY:-${https_proxy:-}}
if [ -n "$proxy" ]; then
    build_args+=(--build-arg "HTTPS_PROXY=$proxy" --build-arg "https_proxy=$proxy" --build-arg APT_HTTPS=1)
    case $proxy in
        *//127.0.0.1:* | *//localhost:*) build_args+=(--network host) ;;
    esac
fi
ca=${BUILD_CA_FILE:-${SSL_CERT_FILE:-}}
if [ -n "$ca" ] && [ -f "$ca" ]; then
    build_args+=(--secret "id=ca,src=$ca")
fi
