"""Generate extension icons (shield + scan lines). Run: python3 scripts/make_icons.py"""
from PIL import Image, ImageDraw
import os
OUT = os.path.join(os.path.dirname(__file__), '..', 'extension', 'icons')
def draw(size):
    S = 8; n = size * S
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    def P(x, y): return (x / 32 * n, y / 32 * n)
    shield = [P(16, 2.5), P(27, 6.8), P(27, 14.9), P(25.5, 19.5), P(21, 25), P(16, 29.5), P(11, 25), P(6.5, 19.5), P(5, 14.9), P(5, 6.8)]
    d.polygon(shield, fill=(13, 22, 48, 255))
    d.line(shield + [shield[0]], fill=(47, 123, 255, 255), width=int(n * 0.07), joint='curve')
    d.rounded_rectangle([*P(10, 10), *P(22, 13)], radius=n * .03, fill=(34, 211, 238, 255))
    d.rounded_rectangle([*P(10, 15), *P(22, 18)], radius=n * .03, fill=(91, 120, 181, 255))
    d.line([P(12.5, 21.5), P(14.8, 23.7), P(19.6, 18.7)], fill=(34, 211, 238, 255), width=int(n * .06), joint='curve')
    return im.resize((size, size), Image.LANCZOS)
for s in (16, 48, 128): draw(s).save(os.path.join(OUT, f'icon{s}.png'))
print('icons written')
