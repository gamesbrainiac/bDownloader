#!/usr/bin/env bash
# Checks what a built archive or installer holds, once it is unpacked. The packaging scripts run it on
# every file that they make, and refuse to keep one that fails. Must work with the bash 3.2 of macOS.
#
#   packaging/check.sh <unpacked folder> [<licences folder in it>]
#
# Always: nothing of the tests is in it, neither the fake host nor its plugin.
# With BD_SYMBOLS, unless the program is for arm64: a released x86-64 program runs on processors without AVX. No function of Blood's or of
# our C code in it uses AVX, AVX2 or another instruction above x86-64-v2. BD_SYMBOLS is the same program
# with its names, as packaging/app/build keeps it.
# With a licences folder: it has bundled.txt, a licence for each part that it names, and libcurl's.
#
# Exit: 0 passed, 1 not, 2 could not check.
set -euo pipefail
export LC_ALL=C
[ $# -ge 1 ] && [ -d "$1" ] || { echo "usage: $0 <unpacked folder> [<licences folder in it>]" >&2; exit 2; }
failed=0
n=0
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
# Instructions of x86-64-v3 and above: those with a VEX or EVEX prefix (their names start with v, without the
# four of virtualisation), BMI1, BMI2, LZCNT and MOVBE. TZCNT is not one: older processors run it as BSF.
newer='^(v[a-z0-9]+|andn|bextr|blsi|blsmsk|blsr|bzhi|mulx|pdep|pext|rorx|sarx|shlx|shrx|lzcnt|movbe)$'
if [ -n "${BD_SYMBOLS:-}" ]; then
    [ -f "$BD_SYMBOLS" ] || { echo "check: no such file: $BD_SYMBOLS" >&2; exit 2; }
    scratch=$(mktemp -d)
    trap 'rm -rf "$scratch"' EXIT
    program=$(cd "$1" && find . -type f -name bdownloader | head -n 1)
    [ -n "$program" ] || { echo "check: no program to look at" >&2; exit 2; }
    # AVX is x86's. An arm64 program, ELF machine 183, is not looked at, and these tools could not.
    [ "$(od -An -j18 -N2 -tu2 "$1/$program" | tr -d ' ')" != 183 ] || { [ $failed = 0 ]; exit; }
    # The names are only right for this program if the code is the same.
    for file in "$1/$program" "$BD_SYMBOLS"; do
        objcopy -O binary --only-section=.text "$file" "$scratch/$((++n))" || exit 2
    done
    if ! [ -s "$scratch/1" ] || ! cmp -s "$scratch/1" "$scratch/2"; then
        refuse "BD_SYMBOLS does not have the code of $program"
    else
        # Blood's functions are named blood$.., __blood.. or blood_.., and our C code's bd_.. .
        found=$(objdump -d --no-show-raw-insn "$BD_SYMBOLS" | awk -v newer="$newer" '
            /^[0-9a-f]+ <.*>:$/ {
                name = substr($2, 2, length($2) - 3)
                ours = name ~ /^(blood[$_]|__blood|bd_)/
                if (ours) total++
                next
            }
            ours && NF > 1 && $2 ~ newer && $2 !~ /^(verr|verw|vmcall|vmlaunch|vmresume|vmxoff)$/ {
                if (!(name in bad)) { bad[name] = $2; count++; if (count <= 3) first = first " " name " (" $2 ")" }
            }
            END {
                if (!total) print "no function of Blood is in it"
                else if (count) print count " functions, such as" first
            }') || exit 2
        [ -z "$found" ] || refuse "$program needs a newer processor than x86-64-v2: $found"
    fi
fi
[ $failed = 0 ]
