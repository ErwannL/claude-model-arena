#!/usr/bin/env python3
# spectrogramme de contrôle (faute de pouvoir écouter) : python3 tools/spectro.py son.wav sortie.png
import sys, wave
import numpy as np
from PIL import Image, ImageDraw
w = wave.open(sys.argv[1]); sr = w.getframerate(); n = w.getnframes()
x = np.frombuffer(w.readframes(n), dtype='<i2').reshape(-1, 2).astype(float) / 32768
m = x.mean(axis=1)
W, Hs, Hw = 1800, 520, 200
hop = len(m) // W; win = 4096
spec = np.zeros((win // 2 + 1, W))
for i in range(W):
    seg = m[i * hop:i * hop + win]
    if len(seg) < win: seg = np.pad(seg, (0, win - len(seg)))
    spec[:, i] = np.abs(np.fft.rfft(seg * np.hanning(win)))
db = 20 * np.log10(spec / win * 4 + 1e-9)
fr = np.fft.rfftfreq(win, 1 / sr)
fy = np.geomspace(30, 16000, Hs)[::-1]
img = np.zeros((Hs, W))
for j, f in enumerate(fy):
    k = np.searchsorted(fr, f); k0 = max(k - 1, 0); k1 = min(max(int(k * 1.04) + 1, k + 1), len(fr) - 1)
    img[j] = db[k0:k1 + 1].max(axis=0)
v = np.clip((img + 100) / 85, 0, 1) ** 1.6
rgb = np.stack([np.clip(v * 2.2 - 0.6, 0, 1), np.clip(v * 1.6 - 0.25, 0, 1) * 0.9, np.clip(0.25 + v * 1.2, 0, 1) * (v > 0.02)], axis=2)
out = Image.new('RGB', (W, Hs + Hw + 20), (10, 10, 14))
out.paste(Image.fromarray((rgb * 255).astype('uint8')), (0, 0))
d = ImageDraw.Draw(out)
for c, col in [(0, (120, 200, 255)), (1, (255, 170, 120))]:
    for i in range(W):
        seg = x[i * hop:(i + 1) * hop, c]; a = np.abs(seg).max(); y0 = Hs + 10 + Hw // 4 + c * Hw // 2
        d.line([(i, y0 - a * Hw / 4), (i, y0 + a * Hw / 4)], fill=col)
dur = len(m) / sr
for s in range(0, int(dur) + 1):
    X = int(s / dur * W); d.line([(X, 0), (X, 6 if s % 5 else 16)], fill=(255, 255, 0)); 
    if s % 5 == 0: d.text((X + 3, 8), f'{s}s', fill=(255, 255, 0))
for f in [50, 100, 200, 500, 1000, 2000, 5000, 10000]:
    y = int(np.argmin(np.abs(fy - f))); d.text((2, y - 5), f'{f}', fill=(255, 255, 255))
out.save(sys.argv[2]); print(sys.argv[2])
