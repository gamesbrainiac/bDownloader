#!/usr/bin/env python3
"""Writes licences/wgpu-native.txt: the licences of wgpu-native and of every Rust crate in its static library.

    packaging/app/wgpu-licences.py <folder with libwgpu_native.a> > packaging/app/licences/wgpu-native.txt

Run it again when docker/window pins another wgpu-native; the build refuses a crate that the file does not name.
The crates are those that name the library's own object files, their versions and checksums those of
wgpu-native's Cargo.lock at TAG, which is pinned here.
"""
import hashlib, io, re, subprocess, sys, tarfile, urllib.request

TAG = "v29.0.1.1"
LOCK_SHA256 = "9f780c3e7e792c19ae22e708cf899eb177b5696c9ab61215c6ae235adcecbdb0"
REPO = "https://raw.githubusercontent.com/gfx-rs/wgpu-native/" + TAG
# Crates of Rust's standard library, which Cargo.lock does not name. A version of each, for its notice.
OF_RUST = {
    "addr2line": ("0.25.1", "1b5d307320b3181d6d7954e663bd7c774a838b8220fe0593c86d9fb09f498b4b"),
    "adler2": ("2.0.1", "320119579fcad9c21884f5c4861d16174d0e06250625266f50fe6898340abefa"),
    "gimli": ("0.32.3", "e629b9b98ef3dd8afe6ca2bd0f89306cec16d43d907889945bc5d6687f2f13c7"),
    "miniz_oxide": ("0.8.9", "1fa76a2c86f704bdb222d66965fb3d63269ce38518b83cb0575fca855ebb6316"),
    "object": ("0.37.3", "ff76201f031d8863c38aa7f905eca4f53abbfa15f609db4277d44cd8938f33fe"),
    "rustc_demangle": ("0.1.26", "56f7d92ca342cea22a06f2121d944b4fd82af56988c270852495420f961d4ace"),
}
# Only the standard library itself: these have no crate of their own to take a notice from.
RUST = {"alloc", "core", "panic_unwind", "std", "std_detect", "unwind", "compiler_builtins",
        "rustc_std_workspace_alloc", "rustc_std_workspace_core"}


def get(url, sha256=None):
    request = urllib.request.Request(url, headers={"User-Agent": "licence-collector"})
    data = urllib.request.urlopen(request, timeout=60).read()
    if sha256 and hashlib.sha256(data).hexdigest() != sha256:
        sys.exit("wrong checksum: " + url)
    return data


def crate_names(folder):
    members = subprocess.run(["ar", "t", folder + "/libwgpu_native.a"], capture_output=True, text=True, check=True)
    names = {re.sub(r"-[0-9a-f]{16}.*", "", line.split(".")[0]) for line in members.stdout.splitlines()}
    # compiler_builtins also has members that are named by a checksum only.
    return sorted(n for n in names if not re.match(r"[0-9a-f]{16}-", n))


def main():
    lock = get(REPO + "/Cargo.lock", LOCK_SHA256).decode()
    locked = {}
    for block in lock.split("[[package]]")[1:]:
        fields = dict(re.findall(r'^(name|version|checksum) = "([^"]*)"', block, re.M))
        if "checksum" in fields:
            locked.setdefault(fields["name"].replace("-", "_"), []).append(
                (fields["name"], fields["version"], fields["checksum"]))
    texts, entries = {}, []
    for name in crate_names(sys.argv[1]):
        if name in ("wgpu_native",):
            continue
        if name in RUST:
            entries.append("crate %s: part of the Rust standard library, MIT OR Apache-2.0" % name)
            continue
        versions = locked.get(name)
        if not versions and name in OF_RUST:
            versions = [(name.replace("_", "-") if name == "rustc_demangle" else name, *OF_RUST[name])]
        if not versions:
            sys.exit("no version known of the crate " + name)
        for real, version, checksum in versions:
            data = get("https://static.crates.io/crates/%s/%s-%s.crate" % (real, real, version), checksum)
            with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as crate:
                top = "%s-%s/" % (real, version)
                manifest = crate.extractfile(top + "Cargo.toml").read().decode()
                expression = re.search(r'^license = "([^"]*)"', manifest, re.M)
                authors = re.search(r"^authors = \[(.*?)\]", manifest, re.M | re.S)
                found = []
                for member in sorted(m.name for m in crate.getmembers() if m.isfile()):
                    rest = member[len(top):]
                    if "/" not in rest and re.match(r"(?i)(licen[cs]e|copying|copyright|notice)", rest):
                        text = crate.extractfile(member).read().decode("utf-8", "replace").replace("\r", "")
                        text = "\n".join(line.rstrip() for line in text.strip().split("\n"))
                        found.append((rest, texts.setdefault(text, len(texts) + 1)))
            entry = "crate %s %s: %s" % (real.replace("-", "_"), version, expression.group(1) if expression else "see its texts")
            if authors:
                entry += "\n  authors: " + " ".join(authors.group(1).split()).replace('"', "").strip(", ")
            if found:
                entry += "\n  texts: " + ", ".join("%d (%s)" % (number, file) for file, number in found)
            else:
                entry += "\n  texts: none of its own; it is used under the Apache License 2.0 or the MIT License above"
            entries.append(entry)
    mit = get(REPO + "/LICENSE.MIT").decode().strip()
    apache = get(REPO + "/LICENSE.APACHE").decode().strip()
    print("wgpu-native %s is part of bDownloader. It draws the window." % TAG[1:])
    print("Source: https://github.com/gfx-rs/wgpu-native, tag %s. It is MIT OR Apache-2.0.\n" % TAG)
    print(mit + "\n\n" + apache)
    print("\n\nThe Rust code in its library, which is part of bDownloader too:\n")
    print("\n".join(entries))
    for text, number in sorted(texts.items(), key=lambda item: item[1]):
        print("\n%s\nText %d\n%s\n%s" % ("=" * 78, number, "=" * 78, text))


main()
