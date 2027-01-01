#!/usr/bin/env bash
# Runs in an empty container, as root as the system's package tool does. /pkg has the packages.
set -euo pipefail
fail() { echo "FAIL: $*" >&2; exit 1; }

if command -v apt-get >/dev/null; then
    family=deb
    opts=()
    if [ -n "${HTTPS_PROXY:-}" ]; then
        sed -i 's|http://|https://|g' /etc/apt/sources.list.d/*
        if [ -f /run/ca.crt ]; then opts=(-o Acquire::https::CaInfo=/run/ca.crt); fi
    fi
    export DEBIAN_FRONTEND=noninteractive
    pm() { apt-get ${opts[@]+"${opts[@]}"} -qq "$@" >/tmp/pm.log 2>&1 || { cat /tmp/pm.log; fail "apt-get $*"; }; }
    pm update
    # --no-install-recommends: only the declared dependencies may be what makes it start.
    install_package() { pm install -y --no-install-recommends /pkg/*.deb; }
    remove_package() { pm remove -y bdownloader; }
    owned() { dpkg -L bdownloader; }
    requirements="ca-certificates libgcc-s1 libwayland-client0 libxcb1 libxcb-randr0 libxkbcommon0 libfreetype6 libharfbuzz0b libfontconfig1 libvulkan1 mesa-vulkan-drivers fonts-dejavu-core"
else
    family=rpm
    opts=(--setopt=install_weak_deps=False)
    if [ -f /run/ca.crt ]; then
        opts+=(--setopt=sslcacert=/run/ca.crt)
        sed -i 's|^metalink=.*|&\&protocol=https|' /etc/yum.repos.d/*.repo
    fi
    pm() { dnf "${opts[@]}" -y -q "$@" >/tmp/pm.log 2>&1 || { cat /tmp/pm.log; fail "dnf $*"; }; }
    install_package() { pm --nogpgcheck install /pkg/*.rpm; }
    remove_package() { pm remove bdownloader; }
    owned() { rpm -ql bdownloader; }
    requirements="ca-certificates libgcc libwayland-client libxcb libxkbcommon freetype harfbuzz fontconfig vulkan-loader mesa-vulkan-drivers dejavu-sans-fonts"
fi

# Fedora's base image has no su. It is a tool of this test, not a dependency of ours.
command -v su >/dev/null || pm install util-linux
useradd -m tester
as_user() { su tester -c "$1"; }
as_user 'mkdir -p ~/.config/bdownloader ~/Downloads && echo mine > ~/.config/bdownloader/settings && echo mine > ~/Downloads/file'
user_files() { as_user 'grep -q mine ~/.config/bdownloader/settings && grep -q mine ~/Downloads/file'; }

echo "--- .$family"
! command -v bdownloader >/dev/null || fail "installed before the test"
install_package
as_user bdownloader | grep -q 'stand-in started' || fail "the installed program did not start"
files=$(owned | while read -r f; do [ -d "$f" ] || echo "$f"; done)
for f in /usr/bin/bdownloader /usr/share/applications/bdownloader.desktop \
    /usr/share/icons/hicolor/scalable/apps/bdownloader.svg /usr/share/licenses/bdownloader/bdownloader.txt \
    /usr/share/licenses/bdownloader/wamr.txt /usr/share/licenses/bdownloader/public-suffix-list.txt; do
    # Some base images leave out documentation and licence files when they install.
    echo "$files" | grep -qx "$f" || fail "$f is not in the package"
done
for f in /usr/bin/bdownloader /usr/share/applications/bdownloader.desktop; do
    [ -f "$f" ] || fail "$f was not installed"
done
remove_package
for f in $files /usr/share/licenses/bdownloader; do
    [ ! -e "$f" ] || fail "left after removal: $f"
done
user_files || fail "a user file changed"
echo "ok: .$family installs, starts and is removed; user files kept"

echo "--- .tar.gz and AppImage, with the documented requirements"
pm install $([ $family = deb ] && echo "-y --no-install-recommends") $requirements
as_user 'cd ~ && tar -xzf /pkg/*.tar.gz && ./bdownloader-*/bin/bdownloader' | grep -q 'stand-in started' || fail "tar.gz"
as_user 'rm -r ~/bdownloader-*'
# A container has no FUSE, so the AppImage unpacks itself.
as_user 'cp /pkg/*.AppImage ~/app && chmod +x ~/app && cd ~ && ./app --appimage-extract-and-run' |
    grep -q 'stand-in started' || fail "AppImage"
as_user 'rm ~/app'
user_files || fail "a user file changed"
(cd /pkg && sha256sum -c --quiet ./*.sha256) || fail "checksums"
echo "ok: .tar.gz and AppImage start and are removed; user files kept; checksums match"
