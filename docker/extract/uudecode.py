#!/usr/bin/env python3
"""Decodes uuencoded files: uudecode.py FROM INTO NAME... reads FROM/NAME.uu and writes INTO/NAME."""
import binascii, os, sys

source, target = sys.argv[1], sys.argv[2]
for name in sys.argv[3:]:
    with open(os.path.join(source, name + ".uu"), "rb") as f:
        lines = f.read().splitlines()
    start = next(i for i, line in enumerate(lines) if line.startswith(b"begin "))
    data = bytearray()
    for line in lines[start + 1:]:
        if line == b"end":
            break
        try:
            data += binascii.a2b_uu(line)
        except binascii.Error:
            # Some encoders pad a line with more characters than its length byte needs.
            data += binascii.a2b_uu(line[: (((line[0] - 32) & 63) * 4 + 5) // 3])
    with open(os.path.join(target, name), "wb") as f:
        f.write(data)
