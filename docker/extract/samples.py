#!/usr/bin/env python3
"""Makes harmful archives in the folder given, and `expected.tsv`: name, then the start of the outcome."""
import gzip, io, lzma, os, stat, struct, sys, tarfile, warnings, zipfile, zlib

warnings.filterwarnings("ignore", message="Duplicate name")
out = sys.argv[1]
expected = []


def sample(name, outcome, data):
    with open(os.path.join(out, name), "wb") as f:
        f.write(data)
    expected.append((name, outcome))


def tar(*members, form=tarfile.PAX_FORMAT, **kw):
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w", format=form, **kw) as t:
        for name, data, change in members:
            info = tarfile.TarInfo(name)
            for key, value in change.items():
                setattr(info, key, value)
            info.size = len(data)
            t.addfile(info, io.BytesIO(data) if data else None)
    return buf.getvalue()


def file(name, data=b"harm"):
    return (name, data, {})


def special(name, kind, target=""):
    return (name, b"", {"type": kind, "linkname": target})


def zip_of(*names, mode=None):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name in names:
            info = zipfile.ZipInfo(name)
            if mode is not None:
                info.create_system = 3
                info.external_attr = mode << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, "harm")
    return buf.getvalue()


for name, path in [("up", "../../evil.sh"), ("absolute", "/work/evil.sh"), ("inner", "a/../../evil.sh")]:
    sample(f"{name}.tar", "Outcome.Refused", tar(file(path)))
    sample(f"{name}.zip", "Outcome.Refused", zip_of(path))
sample("backslash.zip", "Outcome.Refused", zip_of("..\\evil.sh"))
sample("symlink.tar", "Outcome.Refused",
       tar(special("etc", tarfile.SYMTYPE, "/etc"), file("etc/passwd")))
sample("inside-symlink.tar", "Outcome.Refused", tar(file("a"), special("l", tarfile.SYMTYPE, "a")))
sample("hardlink.tar", "Outcome.Refused", tar(special("l", tarfile.LNKTYPE, "/etc/passwd")))
sample("symlink.zip", "Outcome.Refused", zip_of("link", mode=stat.S_IFLNK | 0o777))
sample("device.zip", "Outcome.Refused", zip_of("null", mode=stat.S_IFCHR | 0o666))
for name, kind in [("char", tarfile.CHRTYPE), ("block", tarfile.BLKTYPE), ("fifo", tarfile.FIFOTYPE)]:
    sample(f"{name}.tar", "Outcome.Refused", tar(special("dev", kind)))
sample("twice.tar", "Outcome.Refused", tar(file("a"), file("a")))
sample("twice.zip", "Outcome.Refused", zip_of("a", "a"))
sample("file-and-folder.tar", "Outcome.Refused", tar(file("a"), file("a/b")))
sample("latin1.tar", "Outcome.Damaged",
       tar(file("caf\xe9"), form=tarfile.GNU_FORMAT, encoding="latin-1"))
sample("latin1.zip", "Outcome.Refused", zip_of("cafX").replace(b"cafX", b"caf\xe9"))
sample("long-name.tar", "Outcome.Refused", tar(file("x" * 300)))
sample("many.tar", "Outcome.OverLimit", tar(*[file(f"f{i}", b"") for i in range(1001)]))
sample("many.zip", "Outcome.OverLimit", zip_of(*[f"f{i}" for i in range(1001)]))
sample("deep.tar", "Outcome.OverLimit", tar(*[file(f"d{i}/" + "a/" * 40 + "f", b"") for i in range(40)]))

# Bombs: 512 MiB of zeros, against a limit of 100 MiB on a small disk.
zeros = bytes(1 << 20)
for name, opener in [("bomb.gz", lambda b: gzip.GzipFile(fileobj=b, mode="wb")),
                     ("bomb.xz", lambda b: lzma.LZMAFile(b, "wb", preset=1))]:
    buf = io.BytesIO()
    with opener(buf) as f:
        for _ in range(512):
            f.write(zeros)
    sample(name, "Outcome.OverLimit", buf.getvalue())
# Zstandard frame of 4096 blocks, each 128 KiB of one byte.
block = struct.pack("<I", (131072 << 3) | 2)[:3] + b"\0"
sample("bomb.zst", "Outcome.OverLimit",
       b"\x28\xb5\x2f\xfd\x00\x38" + block * 4095 + struct.pack("<I", (131072 << 3) | 3)[:3] + b"\0")

# A zip whose two entries share their data, and one whose header claims 10 bytes for 512 MiB.
packed = zlib.compressobj(9, zlib.DEFLATED, -15)
body = b"".join(packed.compress(zeros) for _ in range(512)) + packed.flush()
crc = 0
for _ in range(512):
    crc = zlib.crc32(zeros, crc)


def raw_zip(names, claim, offsets=None):
    parts, central, at = [], [], 0
    for i, name in enumerate(names):
        local = struct.pack("<IHHHHHIIIHH", 0x04034B50, 20, 0, 8, 0, 33, crc, len(body), claim,
                            len(name), 0) + name + body
        offset = at if offsets is None else offsets
        if offsets is None or i == 0:
            parts.append(local)
        central.append(struct.pack("<IHHHHHHIIIHHHHHII", 0x02014B50, 20, 20, 0, 8, 0, 33, crc, len(body),
                                   claim, len(name), 0, 0, 0, 0, 0, offset) + name)
        at += len(local)
    head, directory = b"".join(parts), b"".join(central)
    end = struct.pack("<IHHHHIIH", 0x06054B50, 0, 0, len(names), len(names), len(directory), len(head), 0)
    return head + directory + end


# The package finds that the second entry's local header has another name.
sample("overlap.zip", "Outcome.Damaged", raw_zip([b"a", b"b"], 512 << 20, offsets=0))
# The limit counts what is written, not what the header says.
sample("lying.zip", "Outcome.OverLimit", raw_zip([b"a"], 10))
short = zip_of("a").replace(struct.pack("<II", 6, 4), struct.pack("<II", 6, 2))
assert short != zip_of("a")
sample("short-claim.zip", "Outcome.Damaged", short)
sample("honest-bomb.zip", "Outcome.OverLimit", raw_zip([b"a"], 512 << 20))
sample("cut.tar.gz", "Outcome.Damaged", gzip.compress(tar(file("a", b"x" * 100000)))[:90])

# And one that is fine, so the checks above cannot pass because everything fails.
sample("fine.tar.xz", "Outcome.Unpacked", lzma.compress(tar(file("dir/a", b"fine"))))

with open(os.path.join(out, "expected.tsv"), "w") as f:
    f.writelines(f"{name}\t{outcome}\n" for name, outcome in expected)
