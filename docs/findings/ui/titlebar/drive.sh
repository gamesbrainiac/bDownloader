#!/bin/sh
# Uses the trial window like a person would, with a real pointer, and measures what the desktop
# shows: drive OUT weston|mutter|labwc. Each desktop runs in a window of a virtual X11 screen.
# Exit 0 when every check holds.
set -eu
out=$1 desktop=$2
export XDG_RUNTIME_DIR=/tmp/run DISPLAY=:7
mkdir -p -m 700 $XDG_RUNTIME_DIR
Xvfb :7 -screen 0 1100x800x24 >/tmp/xvfb.log 2>&1 &
for _ in $(seq 50); do xdotool getdisplaygeometry >/dev/null 2>&1 && break; sleep 0.1; done
case $desktop in
    weston) weston --backend=x11 --renderer=pixman --width=1000 --height=700 --socket=wl-trial ;;
    mutter) MUTTER_DEBUG_DUMMY_MODE_SPECS=1000x700 dbus-run-session -- mutter --wayland --nested --no-x11 --wayland-display=wl-trial ;;
    labwc)  WLR_BACKENDS=x11 WLR_RENDERER=pixman labwc ;;
esac >/tmp/desktop.log 2>&1 &
sleep 4
case $desktop in labwc) socket=$(cd $XDG_RUNTIME_DIR && ls -d wayland-? | head -1) ;; *) socket=wl-trial ;; esac

failed=0
check() { # check NAME ACTUAL EXPECTED
    if [ "$2" = "$3" ]; then echo "ok    $1: $2"; else echo "FAIL  $1: $2, not $3"; failed=1; fi
}
# The last thing the app said, once it is $1 or 5 seconds have gone by.
said() {
    for _ in $(seq 50); do [ "$(tail -1 /tmp/app.log)" != "$1" ] || break; sleep 0.1; done
    tail -1 /tmp/app.log
}
says() { check "$1" "$(said "$2")" "$2"; }
shot() { import -window root "$out/$desktop-$1.png"; }
# Sets x y w h to what differs from the empty desktop, below its panel. All 0 when nothing does.
# The pointer rests in the last rows, which are not compared: some desktops draw it themselves.
# One left behind by a nested Mutter is smaller than a window, and Open removes what is so small.
top=0; [ "$desktop" != weston ] || top=32
rest() { xdotool mousemove 9 695 sleep 0.5 mousemove 5 698; sleep 1; }
where() {
    rest
    import -window root /tmp/now.png
    box=$(convert /tmp/empty.png /tmp/now.png -compose difference -composite -crop 1100x$((690 - top))+0+$top +repage \
        -colorspace gray -threshold 1% -morphology Open Square:12 -bordercolor black -border 1 -trim -format '%w %h %X %Y' info: 2>/dev/null || echo 0 0 0 0)
    set -- $(echo "$box" | tr -d +)
    w=$1 h=$2 x=$(($3 - 1)) y=$(($4 + top - 1))
    [ "$w" -gt 1 ] || { w=0 h=0; }
}
drag() { xdotool mousemove "$1" "$2" sleep 0.3 mousedown 1 sleep 0.3 mousemove_relative 1 1 sleep 0.05 mousemove_relative 1 1 sleep 0.05 mousemove_relative 8 8 sleep 0.1 mousemove_relative -- $(($3 - 10)) $(($4 - 10)) sleep 0.3 mouseup 1; }
click() { xdotool mousemove "$1" "$2" sleep 0.4 click 1 sleep 0.5; }

rest
import -window root /tmp/empty.png
env -u DISPLAY WAYLAND_DISPLAY="$socket" /opt/barspike 2>/tmp/app.log &
app=$!
sleep 4
where; shot 1-open
echo "window ${w}x${h} at $x,$y; the app says: $(tail -1 /tmp/app.log)"

if [ "$desktop" = labwc ]; then
    says "who draws the bar" ""
    kill -0 $app && kill $app
    exit $failed
fi

check "size" "${w}x${h}" 480x320
says "who draws the bar" "WaylandFrame { app_draws: true, maximized: false }"
x0=$x y0=$y
drag $((x + 150)) $((y + 18)) 60 50
where; shot 2-moved
check "dragging the bar moves the window" "$((x - x0)),$((y - y0)) ${w}x${h}" "60,50 480x320"
drag $((x + w - 2)) $((y + h - 2)) 50 30
where; shot 3-resized
check "dragging the corner resizes it" "${w}x${h}" 530x350
x0=$x
drag $((x + 2)) $((y + 100)) 40 0
where
check "dragging the left edge resizes it" "$((x - x0)) ${w}x${h}" "40 490x350"
before="${w}x${h} $x,$y"
click $((x + w - 39)) $((y + 18))
where; shot 4-maximised
says "maximise" "WaylandFrame { app_draws: true, maximized: true }"
[ "$w" = 1000 ] && echo "ok    it fills the desktop: ${w}x${h}" || { echo "FAIL  maximised to ${w}x${h}"; failed=1; }
click $((x + w - 39)) $((y + 18))
where; shot 5-restored
check "restore" "${w}x${h} $x,$y" "$before"
# A hand holds the button for a moment, long enough for the desktop to start a move.
twice() { xdotool mousemove $((x + 150)) $((y + 18)) sleep 0.3 mousedown 1 sleep 0.08 mouseup 1 sleep 0.1 mousedown 1 sleep 0.08 mouseup 1 sleep 0.5; }
twice
says "pressing twice maximises" "WaylandFrame { app_draws: true, maximized: true }"
where; twice
where
check "and restores" "${w}x${h} $x,$y" "$before"
click $((x + w - 13)) $((y + 18))
where; shot 6-close-asked
kill -0 $app || { echo "FAIL  the window closed without asking"; exit 1; }
says "close asks the app first" "close asked"
click $((x + w - 65)) $((y + 18))
where; shot 7-minimised
check "minimise" "${w}x${h}" 0x0
kill -0 $app && kill $app
exit $failed
