#!/usr/bin/env python3
# usage: multi.py out.png cols w h "t=2.5&cam=..." "t=..." ...   (une image par requête, planche contact)
import sys, io, urllib.request
from PIL import Image, ImageDraw
out, cols, w, h = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
qs = sys.argv[5:]; ims = []
for i, q in enumerate(qs):
    url = f'http://127.0.0.1:8765/api/frame?w={w}&h={h}&{q}'
    try:
        im = Image.open(io.BytesIO(urllib.request.urlopen(url, timeout=900).read())).convert('RGB')
    except Exception as e:
        print('ERR', q, getattr(e, 'read', lambda: b'')()[:600]); im = Image.new('RGB', (w, h), (80, 0, 0))
    ImageDraw.Draw(im).text((6, 4), f'{i}', fill=(255, 255, 0)); ims.append(im)
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (cols * w, rows * h))
for i, im in enumerate(ims): sheet.paste(im, ((i % cols) * w, (i // cols) * h))
sheet.save(out); print('ok', out, sheet.size)
