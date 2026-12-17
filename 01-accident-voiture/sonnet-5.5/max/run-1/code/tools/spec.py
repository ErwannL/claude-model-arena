#!/usr/bin/env python3
# spectrogramme de out/audio.wav -> /tmp/spec.png (0..30 s, 0..12 kHz) + enveloppe
import sys, numpy as np, wave
from PIL import Image, ImageDraw
w = wave.open(sys.argv[1] if len(sys.argv) > 1 else 'out/audio.wav'); n = w.getnframes(); sr = w.getframerate()
x = np.frombuffer(w.readframes(n), dtype=np.int16).reshape(-1, 2).astype(np.float32) / 32768; m = x.mean(1)
NF = 2048; HOP = 512; win = np.hanning(NF)
frames = 1 + (len(m) - NF) // HOP
S = np.stack([np.abs(np.fft.rfft(m[i*HOP:i*HOP+NF] * win)) for i in range(frames)], 1)
S = 20 * np.log10(S / (NF / 4) + 1e-9); S = np.clip((S + 105) / 85, 0, 1)
fmax = 12000; kmax = int(fmax / (sr / NF)); S = S[:kmax][::-1]
# axe fréquence quasi log : on rééchantillonne en 360 lignes
H = 400; idx = (np.geomspace(20, fmax, H) / (sr / NF)).astype(int).clip(0, kmax - 1); S2 = S[::-1][idx][::-1]
img = Image.fromarray((S2 * 255).astype(np.uint8)).resize((1800, H), Image.BILINEAR).convert('RGB')
d = ImageDraw.Draw(img)
for t in range(0, 31, 2): x0 = int(t / 30 * 1800); d.line([(x0, 0), (x0, H)], fill=(255, 0, 0), width=1); d.text((x0 + 2, 2), f'{t}s', fill=(255, 255, 0))
for f in (100, 1000, 10000): y = H - int(np.log(f / 20) / np.log(fmax / 20) * H); d.line([(0, y), (1800, y)], fill=(0, 120, 255), width=1); d.text((2, y - 10), f'{f}Hz', fill=(0, 200, 255))
img.save('/tmp/spec.png'); print('ok', 'peak', float(np.abs(x).max()), 'dur', n / sr)
