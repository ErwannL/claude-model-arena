#!/usr/bin/env python3
# usage: sheet.py out.png cols w h t1 t2 t3 ...   (rend les images aux instants t, assemble une planche contact)
import sys, subprocess, io, urllib.request
from PIL import Image, ImageDraw
out, cols, w, h = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
ts = [float(x) for x in sys.argv[5:] if not x.startswith('q=')]
extra = ''.join('&' + x[2:] for x in sys.argv[5:] if x.startswith('q='))
ims = []
for t in ts:
    url = f'http://127.0.0.1:8765/api/frame?t={t}&w={w}&h={h}{extra}'
    try:
        data = urllib.request.urlopen(url, timeout=900).read()
        im = Image.open(io.BytesIO(data)).convert('RGB')
    except Exception as e:
        print('ERR', t, e); im = Image.new('RGB', (w, h), (80, 0, 0))
    ImageDraw.Draw(im).text((6, 4), f't={t:g}', fill=(255, 255, 0))
    ims.append(im)
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (cols * w, rows * h))
for i, im in enumerate(ims): sheet.paste(im, ((i % cols) * w, (i // cols) * h))
sheet.save(out); print('ok', out, sheet.size)
