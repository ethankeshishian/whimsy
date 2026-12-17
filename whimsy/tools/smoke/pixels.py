"""Small, dependency-free PNG decoder and strict background/blank checks."""
import math
import struct
import zlib
from pathlib import Path


def read_png(path):
    data = Path(path).read_bytes()
    if data[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('Not a PNG')
    pos, compressed = 8, bytearray()
    while pos < len(data):
        size = struct.unpack_from('>I', data, pos)[0]
        kind, body = data[pos+4:pos+8], data[pos+8:pos+8+size]
        crc = struct.unpack_from('>I', data, pos+8+size)[0]
        if zlib.crc32(kind+body) & 0xffffffff != crc:
            raise ValueError('PNG CRC mismatch')
        if kind == b'IHDR':
            w, h, depth, color, comp, filt, interlace = struct.unpack('>IIBBBBB', body)
            if depth != 8 or color not in (0, 2, 4, 6) or comp or filt or interlace:
                raise ValueError('Unsupported PNG encoding (need non-interlaced 8-bit RGB/RGBA/gray)')
            channels = {0: 1, 2: 3, 4: 2, 6: 4}[color]
        elif kind == b'IDAT':
            compressed.extend(body)
        elif kind == b'IEND':
            break
        pos += size+12
    raw = zlib.decompress(compressed)
    stride, previous, rows = w*channels, bytearray(w*channels), []
    if len(raw) != (stride+1)*h:
        raise ValueError('PNG data length mismatch')
    for y in range(h):
        start = y*(stride+1)
        mode, row = raw[start], bytearray(raw[start+1:start+1+stride])
        if mode > 4:
            raise ValueError('Invalid PNG filter')
        for x in range(stride):
            a = row[x-channels] if x >= channels else 0
            b = previous[x]
            c = previous[x-channels] if x >= channels else 0
            if mode == 1:
                predictor = a
            elif mode == 2:
                predictor = b
            elif mode == 3:
                predictor = (a+b)//2
            elif mode == 4:
                p = a+b-c
                distances = (abs(p-a), abs(p-b), abs(p-c))
                predictor = (a, b, c)[distances.index(min(distances))]
            else:
                predictor = 0
            row[x] = (row[x]+predictor) & 255
        rgb = bytearray()
        for x in range(0, stride, channels):
            rgb.extend(row[x:x+3] if color in (2, 6) else [row[x]]*3)
        rows.append(bytes(rgb))
        previous = row
    return w, h, rows


def background_box(image, allowed, background=(24, 26, 30), tolerance=10):
    """Return the inclusive bounding box of ALL foreign pixels, or None.

    allowed are pixel-space (x, y, width, height) rectangles. No size cutoff:
    even a small overlay fails. The caller explicitly masks authored content.
    """
    w, h, rows = image
    left, top, right, bottom = w, h, -1, -1
    for y, row in enumerate(rows):
        spans = [(x, x+rw) for x, ry, rw, rh in allowed if ry <= y < ry+rh]
        for x in range(w):
            if any(a <= x < b for a, b in spans):
                continue
            if max(abs(row[x*3+i]-background[i]) for i in range(3)) > tolerance:
                left, top, right, bottom = min(left, x), min(top, y), max(right, x), max(bottom, y)
    return None if right < 0 else [left, top, right, bottom]


def corner_masks(width, height, radii, scale):
    """Pixel-space squares over a rounded frame's corners.

    radii are CSS px (top-left, top-right, bottom-right, bottom-left), read
    from the browser's own computed style, so only the clipped corners of
    the content frame are skipped, never an overlay that happens to sit there.
    """
    # WebKit and Chromium views blend the arc up to 2 points past the radius.
    tl, tr, br, bl = (math.ceil((r+3)*scale) if r else 0 for r in radii)
    return [(x, y, s, s) for x, y, s in ((0, 0, tl), (width-tr, 0, tr),
                                          (width-br, height-br, br), (0, height-bl, bl)) if s]


def crop(image, rect):
    w, h, rows = image
    x, y, rw, rh = map(round, rect)
    if x < 0 or y < 0 or rw <= 0 or rh <= 0 or x+rw > w or y+rh > h:
        raise ValueError(f'Crop outside capture: {rect}, image {w}x{h}')
    return rw, rh, [r[x*3:(x+rw)*3] for r in rows[y:y+rh]]


def nonblank(image):
    _, _, rows = image
    colors = set()
    for row in rows[::4]:
        for x in range(0, len(row), 12):
            colors.add(tuple(c//16 for c in row[x:x+3]))
    return len(colors) >= 8


def lit(image, floor=40):
    """True when most of the image is brighter than near-black; a solid
    camera frame passes, a black or missing frame doesn't."""
    _, _, rows = image
    samples = [max(row[x:x+3]) for row in rows[::4] for x in range(0, len(row), 12)]
    return sum(s > floor for s in samples) > len(samples)//2
