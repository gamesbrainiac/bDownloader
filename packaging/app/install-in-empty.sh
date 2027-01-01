#!/usr/bin/env bash
# Runs as root in an empty container of a distribution, before ../test-app.sh uses the app there: installs
# the package, or only the documented requirements of the .tar.gz and the AppImage and unpacks it.
#
#   install-in-empty.sh deb|rpm|tar.gz|AppImage      /pkg has the files
#
# Leaves the command that starts the app in /usr/local/etc/app-command.
set -euo pipefail
fail() { echo "FAIL: $*" >&2; exit 1; }
kind=$1

if command -v apt-get >/dev/null; then
    opts=()
    if [ -n "${HTTPS_PROXY:-}" ]; then
        sed -i 's|http://|https://|g' /etc/apt/sources.list /etc/apt/sources.list.d/* 2>/dev/null || :
        if [ -f /run/ca.crt ]; then opts=(-o Acquire::https::CaInfo=/run/ca.crt); fi
    fi
    export DEBIAN_FRONTEND=noninteractive
    pm() { apt-get ${opts[@]+"${opts[@]}"} -qq "$@" >/tmp/pm.log 2>&1 || { cat /tmp/pm.log; fail "apt-get $*"; }; }
    pm update
    # Only what is declared may be what makes it start.
    install() { pm install -y --no-install-recommends "$@"; }
    requirements="ca-certificates libgcc-s1 libwayland-client0 libxcb1 libxcb-randr0 libxkbcommon0 libfreetype6
        libharfbuzz0b libfontconfig1 libvulkan1 mesa-vulkan-drivers fonts-dejavu-core"
else
    opts=(--setopt=install_weak_deps=False)
    if [ -f /run/ca.crt ]; then
        opts+=(--setopt=sslcacert=/run/ca.crt)
        sed -i 's|^metalink=.*|&\&protocol=https|' /etc/yum.repos.d/*.repo
    fi
    pm() { dnf "${opts[@]}" -y -q "$@" >/tmp/pm.log 2>&1 || { cat /tmp/pm.log; fail "dnf $*"; }; }
    install() { pm --nogpgcheck install "$@"; }
    requirements="ca-certificates libgcc libwayland-client libxcb libxkbcommon freetype harfbuzz fontconfig
        vulkan-loader mesa-vulkan-drivers dejavu-sans-fonts"
fi

useradd -m tester
(cd /pkg && sha256sum -c --quiet ./*.sha256) || fail "checksums"
case $kind in
    deb) install /pkg/*.deb; command=/usr/bin/bdownloader ;;
    rpm) install /pkg/*.rpm; command=/usr/bin/bdownloader ;;
    tar.gz)
        # shellcheck disable=SC2086 # one word for each package
        install $requirements
        tar -xzf /pkg/*.tar.gz -C /home/tester
        command=$(echo /home/tester/bdownloader-*/bin/bdownloader)
        ;;
    AppImage)
        # shellcheck disable=SC2086
        install $requirements
        cp /pkg/*.AppImage /home/tester/app && chmod +x /home/tester/app
        # A container has no FUSE, so the AppImage unpacks itself.
        command="/home/tester/app --appimage-extract-and-run"
        ;;
    *) fail "unknown kind: $kind" ;;
esac
echo "$command" >/usr/local/etc/app-command
