# For bash in a container: a screen, the app and a user's hands. Used by ./inside and ./session.
# The places to click are of a window of 900 x 600, the size in which it opens.
# shellcheck shell=bash
export DISPLAY=:7 XDG_RUNTIME_DIR=/tmp/run HOME=/tmp/home
mkdir -p -m 700 $XDG_RUNTIME_DIR $HOME

screen() {
    Xvfb :7 -screen 0 1100x800x24 >/tmp/xvfb.log 2>&1 &
    for _ in $(seq 300); do xdotool getdisplaygeometry >/dev/null 2>&1 && break; sleep 0.1; done
}
click() { xdotool mousemove --window "$win" "$1" "$2" click 1; sleep 0.5; }
open() {
    /app/bdownloader "$@" >/tmp/app.log 2>&1 &
    app=$!
    win=$(timeout 30 xdotool search --sync --onlyvisible --name '^bDownloader$' | head -1)
    [ -n "$win" ] || { cat /tmp/app.log >&2; echo "FAIL  no window" >&2; exit 1; }
    for _ in $(seq 50); do
        import -window "$win" /tmp/now.png
        [ "$(identify -format %k /tmp/now.png)" -lt 20 ] || return 0
        sleep 0.1
    done
    echo "FAIL  the window stays empty" >&2
    exit 1
}
paste_link() {
    printf '%s' "$1" | xclip -selection clipboard
    click 160 22
    click 450 400
    xdotool key ctrl+v
    sleep 2
}
