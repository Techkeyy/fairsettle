# Generates SYNTHETIC room photos (drawn shapes, not real photographs) for the testnet proof.
# Usage: python make-proof-photos.py <outdir>
# Layout: <outdir>/movein/*.png (clean), <outdir>/moveout-<tag>/*.png (with marks). Each tag shifts shapes so bytes differ.
import sys, os
from PIL import Image, ImageDraw, ImageFont
out = sys.argv[1] if len(sys.argv) > 1 else "proof-photos"
W, H = 640, 420
def base(kind, tag, dx):
    im = Image.new("RGB", (W, H), (232, 226, 214)); d = ImageDraw.Draw(im)
    if kind == "wall":
        d.rectangle([0, 0, W, H], fill=(236, 232, 222)); d.rectangle([0, H-40, W, H], fill=(120, 100, 80))
    elif kind == "floor":
        d.rectangle([0, 0, W, H], fill=(176, 140, 100))
        for x in range(0, W, 80): d.line([x+dx, 0, x+dx, H], fill=(150, 118, 82), width=3)
    else:
        d.rectangle([0, 0, W, H], fill=(205, 205, 205)); d.rectangle([0, 150, W, 190], fill=(90, 90, 95)); d.rectangle([40, 40, 220, 150], fill=(245, 245, 245))
    return im, d
def label(d, text):
    d.text((12, 8), text, fill=(30, 30, 30)); d.text((12, H-20), "SYNTHETIC IMAGE (drawn for a test, not a real photo)", fill=(150, 20, 20))
def make(folder, tag, damaged):
    os.makedirs(os.path.join(out, folder), exist_ok=True)
    dx = sum(ord(c) for c in tag) % 37
    for kind in ["wall", "floor", "counter"]:
        im, d = base(kind, tag, dx)
        if damaged:
            if kind == "wall": d.ellipse([260+dx, 120, 400+dx, 230], fill=(92, 70, 60)); d.ellipse([280+dx, 140, 360+dx, 200], fill=(60, 44, 40))  # large dark stain
            if kind == "floor": d.line([100+dx, 320, 420+dx, 90], fill=(60, 40, 25), width=5)  # long scratch
            if kind == "counter": d.rectangle([300+dx, 160, 330+dx, 170], fill=(120, 120, 120))  # faint wear only
        label(d, f"{kind} - {'move-out' if damaged else 'move-in'} - {tag}")
        im.save(os.path.join(out, folder, f"{kind}.png"))
make("movein", "movein", False)
for tag in ["row3", "row4", "row5", "row6", "row8"]: make("moveout-" + tag, tag, True)
print("ok", out)
