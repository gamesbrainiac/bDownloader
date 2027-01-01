#!/usr/bin/env bash
# The real app, installed from its packages in empty containers, downloads a file from the fake host.
#
#   packaging/test-app.sh <folder with the packages> <scratch folder>
#
# Each case starts from an image of a distribution with nothing in it. It installs the .deb or .rpm, which
# brings its dependencies, or only the documented requirements, and unpacks the .tar.gz or AppImage. The app
# then runs there as a user, with no test tool in its container and no way out of the test's network. Its screen
# is in a second container (docker/window, target `desktop`), and the fake host in a third. The file that it
# saves must be byte for byte the fake host's. A .deb or .rpm is removed again, and only the user's files stay.
#
# A case says how the download is started:
#   line    with the app's setting "start automatically" on, by `bdownloader add` alone
#   window  with a new app, by `bdownloader add` and then as a person would: refuse web pages, open the link
#           grabber and press "Start all". The places are those of the window as it opens, 900 x 600.
#
# BD_CASES      cases as "image kind how" lines (default: below)
# FAKEHOST_BIN  a bd.fakehost binary to use instead of building one
# HTTPS_PROXY, BUILD_CA_FILE or SSL_CERT_FILE  used if set
#
# Needs Docker, and the packages of packaging/linux.sh. Exit: 0 all passed, 1 a check failed, 2 could not run.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
root=$(dirname "$here")
[ $# = 2 ] || { echo "usage: $0 <folder with the packages> <scratch folder>" >&2; exit 2; }
packages=$(cd "$1" && pwd)
mkdir -p "$2"
scratch=$(cd "$2" && pwd)

ubuntu22=ubuntu:22.04@sha256:f8094bc50f643efc04935a4bc01e4050c7e117cfaefc6653c8215aa876f7762f
ubuntu24=ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09
trixie=debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
fedora=fedora:44@sha256:15da97ed9aa94dd3d92c3925eb89520f6c80e07ea7ee24cba848d1f8b6912b3e
cases=${BD_CASES:-"$ubuntu22 deb window
$ubuntu24 deb line
$trixie deb line
$fedora rpm line
$ubuntu22 tar.gz line
$ubuntu24 AppImage line"}

name=bd-installed-$$
# The version of the app's saved files.
format=$(sed -n 's/^pub const FORMAT: u64 = \([0-9]*\)$/\1/p' "$root/pkg/store/lib.blood")
file=first.bin
size=3000000
url=http://direct.test:8080/files/$size/$file
cannot() { echo "test-app: $1" >&2; exit 2; }
clean() {
    docker rm -f "$name-host" "$name-screen" "$name-app" "$name-prepare" >/dev/null 2>&1 || :
    docker network rm "$name" >/dev/null 2>&1 || :
    docker volume rm "$name-x" >/dev/null 2>&1 || :
    docker rmi "$name-installed" >/dev/null 2>&1 || :
}
trap clean EXIT

# shellcheck source=docker-args.sh
. "$here/docker-args.sh"
DOCKER_BUILDKIT=1 docker build ${build_args[@]+"${build_args[@]}"} --target desktop -t bd-window-desktop \
    "$root/docker/window" >"$scratch/desktop.log" 2>&1 || { cat "$scratch/desktop.log" >&2; cannot "no screen image"; }

# The fake host, which is no part of any package.
if [ -n "${FAKEHOST_BIN:-}" ]; then
    mkdir -p "$scratch/host" && cp "$FAKEHOST_BIN" "$scratch/host/fakehost"
else
    "$here/app/build-fakehost" "$scratch/host" || cannot "the fake host does not build"
fi

# What the container that installs needs to reach the distribution's servers.
online=()
proxy=${HTTPS_PROXY:-${https_proxy:-}}
if [ -n "$proxy" ]; then
    online+=(-e "HTTPS_PROXY=$proxy" -e "https_proxy=$proxy")
    case $proxy in *//127.0.0.1:* | *//localhost:*) online+=(--network host) ;; esac
fi
ca=${BUILD_CA_FILE:-${SSL_CERT_FILE:-}}
if [ -n "$ca" ] && [ -f "$ca" ]; then online+=(-v "$ca:/run/ca.crt:ro"); fi

"$root/docker/public-network" "$name" || cannot "no network"
docker run -d --init --name "$name-host" --network "$name" --network-alias direct.test -v "$scratch/host:/host:ro" \
    bd-window-desktop /host/fakehost >/dev/null || cannot "the fake host does not start"

in_app() { docker exec --user tester "$name-app" bash -c "$1"; }
hands() { docker exec -e DISPLAY=:7 "$name-screen" bash -c "$1"; }
click() { hands "xdotool mousemove --window $window $1 $2 click 1" && sleep 0.5; }
within() { # within SECONDS COMMAND...: whether it works in this time
    local n=$(($1 * 2))
    shift
    while [ "$n" -gt 0 ]; do "$@" && return 0; n=$((n - 1)); sleep 0.5; done
    return 1
}
# The fake host says what the checksum of the file is.
expected() {
    hands "exec 3<>/dev/tcp/direct.test/8080; printf 'GET /sha256/$size/$file HTTP/1.1\r\nHost: direct.test:8080\r\n\r\n' >&3; sed '1,/^\r\$/d' <&3"
}
downloaded() {
    local got
    got=$(in_app "sha256sum 2>/dev/null </home/tester/Downloads/$file" 2>/dev/null | cut -d' ' -f1) || return 1
    [ -n "$got" ] && [ "$got" = "$want" ]
}

# The shell of the app's container: the processes of the app that have not ended. The image has no pgrep.
running='running() { for p in /proc/[0-9]*; do
    ! grep -qxE "bdownloader|AppRun" "$p/comm" 2>/dev/null || grep -qE "^State:.Z" "$p/status" || echo "${p#/proc/}"; done; }'

# One case. Says why on failure and returns 1.
empty_system() { # IMAGE KIND HOW
    local image=$1 kind=$2 how=$3 command window files
    echo "=== ${image%@*} $kind, started by the $([ "$how" = window ] && echo window || echo command line)"
    docker rm -f "$name-screen" "$name-app" "$name-prepare" >/dev/null 2>&1 || :
    docker volume rm "$name-x" >/dev/null 2>&1 || :
    docker run --name "$name-prepare" ${online[@]+"${online[@]}"} -v "$packages:/pkg:ro" \
        -v "$here/app/install-in-empty.sh:/install.sh:ro" "$image" bash /install.sh "$kind" ||
        { echo "FAIL  it does not install" >&2; return 1; }
    docker commit "$name-prepare" "$name-installed" >/dev/null
    # The hands are in the container of the screen, which shares its socket and its shared memory with the app.
    docker run -d --init --name "$name-screen" --network "$name" --ipc shareable -v "$name-x:/tmp/.X11-unix" \
        bd-window-desktop Xvfb :7 -screen 0 1100x800x24 >/dev/null
    docker run -d --init --name "$name-app" --network "$name" --ipc "container:$name-screen" -v "$name-x:/tmp/.X11-unix" \
        -e DISPLAY=:7 -e XDG_RUNTIME_DIR=/tmp/run -e HOME=/home/tester "$name-installed" sleep 600 >/dev/null
    in_app 'mkdir -p -m 700 /tmp/run && mkdir -p ~/Downloads && echo mine >~/Downloads/mine'
    command=$(in_app 'cat /usr/local/etc/app-command')
    within 30 hands 'xdotool getdisplaygeometry >/dev/null 2>&1' || { echo "FAIL  no screen" >&2; return 1; }
    # The setting, as a saved file of the app has it. A setting that a file lacks keeps its first value.
    [ "$how" != line ] || in_app "mkdir -p -m 700 ~/.local/share/bdownloader &&
        echo '{\"version\":$format,\"app\":\"test\",\"data\":{\"start_automatically\":true}}' >~/.local/share/bdownloader/settings.json"
    docker exec -d --user tester "$name-app" bash -c "$command >/tmp/app.log 2>&1"
    window=$(hands "timeout 60 xdotool search --sync --onlyvisible --name '^bDownloader\$' | head -1") || window=
    [ -n "$window" ] || { in_app 'cat /tmp/app.log' >&2; echo "FAIL  no window" >&2; return 1; }
    sleep 3
    [ "$how" != window ] || click 129 546 # do not allow web pages
    in_app "timeout 30 $command add '$url'" || { echo "FAIL  the command line takes no link" >&2; return 1; }
    if [ "$how" = window ]; then
        click 160 22 # Link grabber
        sleep 2
        click 140 67 # Start all
    fi
    want=$(expected)
    [ ${#want} = 64 ] || { echo "FAIL  the fake host gives no checksum" >&2; return 1; }
    within 60 downloaded || {
        in_app "cat /tmp/app.log; ls -l ~/Downloads; timeout 10 $command list" >&2 || :
        echo "FAIL  the file from the fake host is not there, or differs" >&2
        return 1
    }
    echo "ok    the app downloads a file from the fake host, byte for byte"
    # As the system does at the end of a session. In the AppImage the program's name is AppRun. A worker that the
    # AppImage's start has not yet collected (state Z) has ended.
    in_app "$running"'; [ -n "$(running)" ] && kill $(running)' || { echo "FAIL  the app was no longer running" >&2; return 1; }
    within 30 in_app "$running"'; [ -z "$(running)" ]' ||
        { in_app 'grep -H -E "^(Name|State|PPid)" /proc/[0-9]*/status; cat /tmp/app.log' >&2; echo "FAIL  the app does not end" >&2; return 1; }
    case $kind in
        deb | rpm)
            if [ "$kind" = deb ]; then files=$(docker exec "$name-app" dpkg -L bdownloader); else files=$(docker exec "$name-app" rpm -ql bdownloader); fi
            files=$(docker exec "$name-app" bash -c 'for f; do [ -d "$f" ] || echo "$f"; done' _ $files)
            if [ "$kind" = deb ]; then
                docker exec "$name-app" dpkg -r bdownloader >/dev/null
            else
                docker exec "$name-app" rpm -e bdownloader
            fi
            docker exec "$name-app" bash -c 'for f; do [ ! -e "$f" ] || { echo "FAIL  left: $f" >&2; exit 1; }; done' _ $files /usr/share/licenses/bdownloader ||
                return 1
            in_app "grep -q mine ~/Downloads/mine && test -f ~/Downloads/$file" || { echo "FAIL  a user file is gone" >&2; return 1; }
            echo "ok    removed, and the user's files stay"
            ;;
    esac
}

status=0
while read -r image kind how; do
    [ -n "$image" ] || continue
    empty_system "$image" "$kind" "${how:-line}" </dev/null || status=1
    docker rm -f "$name-screen" "$name-app" "$name-prepare" >/dev/null 2>&1 || :
    docker rmi "$name-installed" >/dev/null 2>&1 || :
done <<EOC
$cases
EOC
if [ $status = 0 ]; then echo "test-app: passed"; else echo "test-app: FAILED"; fi
exit $status
