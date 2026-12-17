#!/usr/bin/env python3
# usage: plan.py out.png [scale] [x0,z0,x1,z1]   -> relief ombré + courbes de niveau + route + trajectoire de la voiture + caméras des plans
import sys, json, math, numpy as np
from PIL import Image, ImageDraw
P = json.load(open('/tmp/plan.json')); g = np.fromfile('/tmp/plan.bin', dtype=np.float32).reshape(P['nz'], P['nx'])
S = int(sys.argv[2]) if len(sys.argv) > 2 else 4
x0, z0, h = P['x0'], P['z0'], P['h']
dz, dx = np.gradient(g, h)   # ombrage : soleil vers (-0.94, 0.34) en (x,z), élévation 30° pour le relief
nz_, nx_ = g.shape
nxn = -dx; nzn = -dz; ny = np.ones_like(g); l = np.sqrt(nxn**2 + ny**2 + nzn**2)
L = np.array([-0.94*math.cos(0.7), math.sin(0.7), 0.34*math.cos(0.7)])
sh = np.clip((nxn*L[0] + ny*L[1] + nzn*L[2]) / l, 0, 1)
hn = (g - g.min()) / (g.max() - g.min())
rgb = np.stack([sh*0.8 + hn*0.2, sh*0.8 + hn*0.15, sh*0.75], -1)
im = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).resize((nx_*S//1, nz_*S//1), Image.BILINEAR) if S != 1 else Image.fromarray((np.clip(rgb,0,1)*255).astype(np.uint8))
# courbes de niveau tous les 2 m
gi = np.kron((np.floor(g / 2)).astype(np.int32), np.ones((S, S), np.int32)) if S > 1 else np.floor(g/2).astype(np.int32)
arr = np.array(im)
edge = (gi[:-1, :] != gi[1:, :])[:, :-1] | (gi[:, :-1] != gi[:, 1:])[:-1, :]
arr[:-1, :-1][edge] = (arr[:-1, :-1][edge] * 0.55).astype(np.uint8)
im = Image.fromarray(arr); d = ImageDraw.Draw(im)
def px(x, z): return ((x - x0) / h * S, (z - z0) / h * S)
# grille tous les 10 m
for x in range(int(math.ceil(P['x0']/10)*10), int(P['x1']), 10):
    d.line([px(x, P['z0']), px(x, P['z1'])], fill=(0, 0, 0) if x % 50 else (255, 0, 0), width=1)
    if x % 20 == 0: d.text((px(x, P['z0'])[0] + 2, 2), str(x), fill=(255, 255, 255))
for z in range(int(math.ceil(P['z0']/10)*10), int(P['z1']), 10):
    d.line([px(P['x0'], z), px(P['x1'], z)], fill=(0, 0, 0) if z % 50 else (255, 0, 0), width=1)
    if z % 20 == 0: d.text((2, px(P['x0'], z)[1] + 2), str(z), fill=(255, 255, 255))
# route
rd = [px(p[0], p[1]) for p in P['road']]
d.line(rd, fill=(40, 40, 255), width=2)
for off in (-P['halfW'], P['halfW']):
    pts = []
    R = P['road']
    for i in range(1, len(R) - 1):
        tx, tz = R[i+1][0] - R[i-1][0], R[i+1][1] - R[i-1][1]; l_ = math.hypot(tx, tz) or 1
        pts.append(px(R[i][0] - tz / l_ * off, R[i][1] + tx / l_ * off))
    d.line(pts, fill=(255, 255, 255), width=1)
# trajectoire voiture
sim = json.load(open('/home/claude/work/film/out/sim.json'))
pos = sim['pos']; N = sim['N']
tr = [px(pos[i][0], pos[i][2]) for i in range(0, N, 6)]
d.line(tr, fill=(255, 0, 0), width=2)
for t in (0, 1, 2, 3, 4, 5, 6, 8):
    i = min(int(t / sim['dt']), N - 1); x, y = px(pos[i][0], pos[i][2]); d.ellipse([x-3, y-3, x+3, y+3], fill=(255, 255, 0)); d.text((x+4, y-4), f'τ{t}', fill=(255, 255, 0))
# caméras
try:
    cams = json.load(open('/tmp/cams.json'))
    for c in cams:
        x, y = px(c['pos'][0], c['pos'][2]); d.ellipse([x-4, y-4, x+4, y+4], outline=(0, 255, 0), width=2)
        tx, ty = px(c['target'][0], c['target'][2]); d.line([(x, y), (tx, ty)], fill=(0, 255, 0), width=1); d.text((x+5, y-5), c['name'], fill=(0, 255, 0))
except Exception as e: pass
im.save(sys.argv[1]); print('ok', im.size, 'hmin', g.min(), 'hmax', g.max())
