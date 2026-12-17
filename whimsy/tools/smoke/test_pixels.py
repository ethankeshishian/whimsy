import math
from pathlib import Path
import struct
import tempfile
import unittest
import zlib

from whimsy.tools.smoke.pixels import background_box, corner_masks, crop, lit, nonblank, read_png

BG = (24, 26, 30)


def png_bytes(w, h, rows, mode=0):
    def chunk(kind, body):
        return struct.pack('>I', len(body))+kind+body+struct.pack('>I', zlib.crc32(kind+body)&0xffffffff)
    raw = bytearray()
    previous = bytes(w*3)
    for row in rows:
        raw.append(mode)
        for i, value in enumerate(row):
            a, b = (row[i-3] if i >= 3 else 0), previous[i]
            c = previous[i-3] if i >= 3 else 0
            p = a+b-c
            predictors = (a, b, c)
            paeth = predictors[min(range(3), key=lambda j: abs(p-predictors[j]))]
            raw.append((value-(0, a, b, (a+b)//2, paeth)[mode])&255)
        previous = row
    return (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+
            chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b''))


class PixelsTest(unittest.TestCase):
    def page(self):
        rows = [bytearray(BG*1000) for _ in range(700)]
        for y in range(40, 209):
            rows[y][40*3:340*3] = bytes((80,140,200)*300)
        return 1000,700,rows

    def test_clean_page_passes(self):
        self.assertIsNone(background_box(self.page(),[(40,40,300,169)]))

    def test_translucent_purple_rounded_rectangle_fails_with_box(self):
        image = self.page()
        # A 600x340 overlay, alpha 0.35, 24px rounded corners, outside tile.
        purple = tuple(round(.35*c+.65*b) for c,b in zip((150,40,230),BG))
        for y in range(200,540):
            dy=max(224-y,0,y-515)
            inset=math.ceil(24-math.sqrt(max(0,24**2-dy**2)))
            image[2][y][(350+inset)*3:(950-inset)*3] = bytes(purple*(600-2*inset))
        self.assertEqual(background_box(image,[(40,40,300,169)]),[350,200,949,539])

    def test_rounded_frame_corners_pass_but_overlay_near_corner_fails(self):
        image = self.page()
        # The window's light background shows through the frame's 5px corners at 2x.
        for y in range(10):
            dy = 10-y
            inset = math.ceil(10-math.sqrt(max(0, 100-dy**2)))
            image[2][y][:inset*3] = bytes((223,223,223)*inset)
            image[2][699-y][(1000-inset)*3:] = bytes((223,223,223)*inset)
        allowed = [(40,40,300,169)]
        self.assertEqual(background_box(image, allowed)[:2], [0, 0])
        masks = corner_masks(1000, 700, (5, 5, 5, 5), 2)
        self.assertIsNone(background_box(image, allowed+masks))
        image[2][30][30*3:31*3] = bytes((150,40,230))
        self.assertEqual(background_box(image, allowed+masks), [30,30,30,30])
        self.assertEqual(corner_masks(1000, 700, (0, 0, 0, 0), 2), [])

    def test_png_filters_and_crc(self):
        rows = [bytes((i*37+y*53)%256 for i in range(27)) for y in range(11)]
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'fixture.png'
            for mode in range(5):
                path.write_bytes(png_bytes(9,11,rows,mode))
                self.assertEqual(read_png(path),(9,11,rows))
            corrupt=bytearray(path.read_bytes());corrupt[-5]^=1
            path.write_bytes(corrupt)
            with self.assertRaisesRegex(ValueError,'CRC'):
                read_png(path)

    def test_tolerance_crop_and_single_foreign_pixel(self):
        image=(3,2,[bytes(BG*3),bytes(BG+BG+(100,80,90))])
        self.assertEqual(background_box(image,[]),[2,1,2,1])
        self.assertIsNone(background_box(image,[(2,1,1,1)]))
        self.assertEqual(crop(image,(2,1,1,1)),(1,1,[bytes((100,80,90))]))
        self.assertFalse(nonblank(image))
        with self.assertRaises(ValueError):
            crop(image,(2,1,2,1))

    def test_lit_accepts_solid_camera_color_but_not_black(self):
        solid = (8, 8, [bytes((104, 200, 215))*8 for _ in range(8)])
        black = (8, 8, [bytes((3, 3, 3))*8 for _ in range(8)])
        self.assertTrue(lit(solid))
        self.assertFalse(lit(black))
        self.assertFalse(nonblank(solid))


if __name__ == '__main__':
    unittest.main()
