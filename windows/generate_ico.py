#!/usr/bin/env python3
"""
Generate standard multi-resolution PNG-backed Windows AppIcon.ico from macos/AppIcon.iconset.
"""

import struct
import sys
from pathlib import Path


def png_dimensions(data: bytes):
    assert data[:8] == b"\x89PNG\r\n\x1a\n", "Invalid PNG header"
    w, h = struct.unpack(">II", data[16:24])
    return w, h


def build_ico(png_paths, out_ico: Path):
    images = []
    for p in png_paths:
        raw = p.read_bytes()
        w, h = png_dimensions(raw)
        images.append((w, h, raw))

    # ICONDIR header: reserved=0 (H), type=1 (H), count (H)
    header = struct.pack("<HHH", 0, 1, len(images))
    entries = []
    offset = 6 + 16 * len(images)
    for w, h, raw in images:
        bw = 0 if w >= 256 else w
        bh = 0 if h >= 256 else h
        entry = struct.pack(
            "<BBBBHHII",
            bw,
            bh,
            0,      # colorCount
            0,      # reserved
            1,      # planes
            32,     # bitCount
            len(raw),
            offset,
        )
        entries.append(entry)
        offset += len(raw)

    out_ico.parent.mkdir(parents=True, exist_ok=True)
    out_ico.write_bytes(header + b"".join(entries) + b"".join(raw for _, _, raw in images))
    print(f"✅ Generated {out_ico} ({len(images)} sizes, {out_ico.stat().st_size} bytes)")


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    iconset = root / "macos" / "AppIcon.iconset"
    sources = [
        iconset / "icon_16x16.png",
        iconset / "icon_32x32.png",
        iconset / "icon_32x32@2x.png",
        iconset / "icon_128x128@2x.png",
    ]
    for s in sources:
        if not s.is_file():
            print(f"Missing icon PNG: {s}", file=sys.stderr)
            sys.exit(1)
    build_ico(sources, root / "windows" / "AppIcon.ico")
