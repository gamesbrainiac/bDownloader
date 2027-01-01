#!/bin/sh
# The same window under Wayland: a Weston compositor inside the virtual X11 screen.
set -eu
out=$1 kind=${2:-static}
export XDG_RUNTIME_DIR=/tmp/run; mkdir -p -m 700 $XDG_RUNTIME_DIR
Xvfb :7 -screen 0 1024x768x24 >/tmp/xvfb.log 2>&1 &
sleep 2
DISPLAY=:7 weston --backend=x11 --renderer=pixman --width=900 --height=640 --socket=wl-spike >/tmp/weston.log 2>&1 &
sleep 2
WAYLAND_DEBUG=0 WAYLAND_DISPLAY=wl-spike /opt/spike/"$kind"/uispike &
app=$!
sleep 3
export DISPLAY=:7
import -window root "$out/wayland-1-open.png"
kill -0 $app && echo "running under Wayland"
printf 'https://example.test/wayland.bin' | WAYLAND_DISPLAY=wl-spike timeout 3 wl-copy
sleep 0.5
xdotool mousemove 300 135 sleep 0.3 click 1 sleep 0.5 key ctrl+v sleep 0.7
import -window root "$out/wayland-2-pasted.png"
