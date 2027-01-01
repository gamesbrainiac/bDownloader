# shellcheck shell=bash
# Shared by the packaging scripts. Must work with the bash 3.2 of macOS.

die() {
    echo "packaging: $*" >&2
    exit 1
}

# 1.2.3 or 1.2.3-rc.1
check_version() {
    local re='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z]+(\.[0-9A-Za-z]+)*)?$'
    [[ $1 =~ $re ]] || die "not a version like 1.2.3 or 1.2.3-rc.1: $1"
}

# Reads "<program> <version> <output folder>" into program, version and out (an absolute path).
read_arguments() {
    [ $# = 3 ] || die "usage: $0 <program> <version> <output folder>"
    [ -f "$1" ] || die "no such program: $1"
    program=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
    version=$2
    check_version "$version"
    mkdir -p "$3"
    out=$(cd "$3" && pwd)
}

# Marks a build that must never be released. BD_TEST=1 sets it.
test_mark() {
    if [ "${BD_TEST:-}" = 1 ]; then echo "-TEST-NOT-A-RELEASE"; fi
}

# The licences folder: ours, those of what is always in the app (packaging/licences), and those of everything else
# bundled, from the folder BD_LICENSES, which packaging/app/build makes.
# A real build without them fails.
copy_licences() {
    local root=$1 dest=$2
    mkdir -p "$dest"
    cp "$root/LICENSE" "$dest/bdownloader.txt"
    cp "$root"/packaging/licences/*.txt "$dest/"
    if [ -n "${BD_LICENSES:-}" ]; then
        [ -d "$BD_LICENSES" ] || die "BD_LICENSES is not a folder: $BD_LICENSES"
        cp -R "$BD_LICENSES/." "$dest/"
    elif [ "${BD_TEST:-}" != 1 ]; then
        die "BD_LICENSES must name the folder with the licences of everything bundled"
    fi
}

# What check.sh is given as the licences folder: none for a stand-in, which bundles nothing.
licences_to_check() {
    if [ -n "${BD_LICENSES:-}" ] || [ "${BD_TEST:-}" != 1 ]; then echo "$1"; fi
}

# Writes <file>.sha256 beside each file, naming the file without its folder.
checksum() {
    local file
    for file in "$@"; do
        if command -v sha256sum >/dev/null 2>&1; then
            (cd "$(dirname "$file")" && sha256sum "$(basename "$file")") > "$file.sha256"
        else
            (cd "$(dirname "$file")" && shasum -a 256 "$(basename "$file")") > "$file.sha256"
        fi
    done
}

# Runs a platform tool, or only prints it when BD_DRY_RUN=1.
run() {
    if [ "${BD_DRY_RUN:-}" = 1 ]; then
        echo "dry run: $*"
    else
        "$@"
    fi
}
