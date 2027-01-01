#!/bin/sh
# Opens the spike in a virtual X11 screen, uses it like a person would and takes screenshots.
set -eu
out=$1 kind=${2:-static}
export DISPLAY=:7
Xvfb :7 -screen 0 800x600x24 >/tmp/xvfb.log 2>&1 &
for _ in $(seq 50); do xdotool getdisplaygeometry >/dev/null 2>&1 && break; sleep 0.1; done
/opt/spike/"$kind"/uispike &
app=$!
win=$(timeout 20 xdotool search --sync --onlyvisible --name 'bDownloader spike' | head -1)
sleep 1
shot() { import -window root "$out/$1.png"; }
shot 1-open
# No input here, and the idle wait is 2 s: only the background task can change the picture.
import -window root /tmp/a.png; sleep 0.4; import -window root /tmp/b.png
cmp -s /tmp/a.png /tmp/b.png && { echo "FAIL: no update from the background task"; exit 1; }
echo "updated by the background task"
printf 'https://example.test/pasted.bin' | xclip -selection clipboard
xdotool mousemove --window "$win" 200 32 click 1 sleep 0.3 key ctrl+v sleep 0.5
shot 2-pasted
xdotool mousemove --window "$win" 200 300 click --repeat 15 5 sleep 0.7
shot 3-scrolled
xdotool mousemove --window "$win" 200 32 click 1 key ctrl+a key ctrl+c sleep 0.3
echo "clipboard after copy: $(timeout 2 xclip -o -selection clipboard || echo none)"
xdotool mousemove --window "$win" 520 32 click 1 sleep 0.5
shot 4-added
xdotool key ctrl+v sleep 0.5
shot 5-pasted-anywhere
set -- $(ps -o time=,rss= -p $app); echo "cpu time $1, resident $2 KiB, window $win"
kill -0 $app && kill $app
