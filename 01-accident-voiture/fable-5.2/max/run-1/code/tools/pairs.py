#!/usr/bin/env python3
# planches de contrôle en grand : python3 tools/pairs.py sortie_prefix n_par_planche image...
import sys
from PIL import Image, ImageDraw
out, n, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
for k in range(0, len(files), n):
    grp = files[k:k + n]
    ims = [Image.open(f).convert('RGB') for f in grp]
    w, h = ims[0].size
    y0, y1 = int(h * 0.125), int(h * 0.875)
    W = 1600; H = int((y1 - y0) * W / w)
    sheet = Image.new('RGB', (W, H * len(ims)), (0, 0, 0))
    d = ImageDraw.Draw(sheet)
    for i, (im, f) in enumerate(zip(ims, grp)):
        sheet.paste(im.crop((0, y0, w, y1)).resize((W, H), Image.LANCZOS), (0, i * H))
        d.text((6, i * H + 4), f.split('/')[-1].replace('.png', ''), fill=(255, 255, 0))
    sheet.save(f'{out}_{k // n:02d}.png')
    print(f'{out}_{k // n:02d}.png', sheet.size)
