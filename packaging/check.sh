#!/usr/bin/env bash
# Checks what a built archive or installer holds, once it is unpacked. The packaging scripts run it on
# every file that they make, and refuse to keep one that fails. Must work with the bash 3.2 of macOS.
#
#   packaging/check.sh <unpacked folder> [<licences folder in it>]
#
# Always: nothing of the tests is in it, neither the fake host nor its plugin.
# With a licences folder: it has bundled.txt, a licence for each part that it names, and libcurl's.
#
# Exit: 0 passed, 1 not, 2 could not check.
set -euo pipefail
export LC_ALL=C
[ $# -ge 1 ] && [ -d "$1" ] || { echo "usage: $0 <unpacked folder> [<licences folder in it>]" >&2; exit 2; }
failed=0
refuse() { echo "check: $1" >&2; failed=1; }

# The fake host and its plugin are named so in file names, in the plugin's manifest and in its code.
marks='fakehost|fake-host|testregistry'
names=$(cd "$1" && find . | grep -iE "$marks" || true)
[ -z "$names" ] || refuse "a test part is in it: ${names//$'\n'/ }"
holding=$(cd "$1" && { grep -rliaE "$marks" . || [ $? = 1 ]; }) || { echo "check: cannot read $1" >&2; exit 2; }
[ -z "$holding" ] || refuse "a test part is inside: ${holding//$'\n'/ }"

if [ -n "${2:-}" ]; then
    list=$1/$2/bundled.txt
    if [ ! -s "$list" ]; then
        refuse "no list of what is bundled: $2/bundled.txt"
    else
        # Each line: a part, a tab, and its licence files.
        while IFS="$(printf '\t')" read -r part files; do
            [ -n "$files" ] || refuse "no licence is named for $part"
            for file in $files; do
                [ -s "$1/$2/$file" ] || refuse "the licence of $part is missing: $file"
            done
        done <"$list"
        grep -q "^curl$(printf '\t')curl$" "$list" || refuse "libcurl is not in the list of what is bundled"
    fi
fi
[ $failed = 0 ]
