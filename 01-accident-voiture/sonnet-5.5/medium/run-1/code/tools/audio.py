# Bande-son synthétisée (numpy) : vent, moteur, freinage, choc, glissade, vapeur. Aucun échantillon externe.
import numpy as np, wave
sr = 44100; N = sr * 30; t = np.arange(N) / sr
rng = np.random.default_rng(4)
def lp(x, fc):  # filtre passe-bas simple (1er ordre), appliqué en deux passes
    a = np.exp(-2 * np.pi * fc / sr); y = np.zeros_like(x); s = 0.0
    for i in range(len(x)): s = a * s + (1 - a) * x[i]; y[i] = s
    return y
def env(t0, t1, a=0.02, d=None):
    e = np.zeros(N); i0, i1 = int(t0 * sr), int(t1 * sr); n = i1 - i0
    k = np.arange(n) / sr; e[i0:i1] = np.minimum(1, k / a) * (np.exp(-k / d) if d else np.minimum(1, (n / sr - k) / a)); return e
def sm(t0, t1, v0, v1):  # rampe lisse
    return np.interp(t, [t0, t1], [v0, v1])
noise = rng.standard_normal(N)
wind = lp(noise, 380) * (0.55 + 0.45 * np.sin(2 * np.pi * t / 7.3 + 1) * np.sin(2 * np.pi * t / 4.1)) * 9
wind += lp(rng.standard_normal(N), 1500) * 0.5
wind *= 0.05
# moteur : dent de scie grave + harmoniques ; passage devant la caméra à t=8.05
f = 62 + 8 * sm(0, 14.5, 0, 1) + 16 * np.exp(-((t - 8.05) / 0.6) ** 2) * np.tanh((8.05 - t) * 2)
ph = 2 * np.pi * np.cumsum(f) / sr
eng = sum(np.sin(h * ph + h) / h for h in range(1, 8)) * 0.12
eng *= np.interp(t, [0, 1.5, 5, 8.05, 9.5, 14.0, 15.2, 17.4], [0, 0.4, 0.7, 1.0, 0.7, 0.6, 0.9, 0]) * (t < 17.5)
# roulement sur la neige
roll = lp(rng.standard_normal(N), 1800) * 0.12 * np.interp(t, [0, 2, 14.5, 15.5], [0, 0.7, 0.8, 0.1])
# tension (quinte tenue qui monte avant l'accident)
tension = (np.sin(2 * np.pi * 110 * t) + np.sin(2 * np.pi * 164.8 * t * (1 + 0.002 * t))) * 0.05 * np.interp(t, [10.5, 14.2, 15.0, 15.6], [0, 0.8, 1.0, 0])
# freinage / dérapage
sq = np.abs(lp(rng.standard_normal(N), 3500) - lp(rng.standard_normal(N), 700)) * 0.0
brake = (lp(rng.standard_normal(N), 5000) - lp(rng.standard_normal(N), 1500)) * 0.55 * env(14.5, 17.3, 0.2) * np.interp(t, [14.5, 17.3], [0.4, 1.0])
sq = np.sin(2 * np.pi * np.cumsum(1900 + 400 * np.sin(2 * np.pi * 3.1 * t)) / sr) * 0.03 * env(14.7, 17.2, 0.3)
# choc contre la glissière puis rebonds (temps de sortie = instants simulés passés par le ralenti)
crash = np.zeros(N)
def hit(tt, amp, decay, lowf=160, hi=1.0):
    i0 = int(tt * sr); n = min(N - i0, int(sr * 2.2)); k = np.arange(n) / sr
    ns = rng.standard_normal(n)
    body = lp(ns, 5000) * np.exp(-k / decay) * hi
    thump = np.sin(2 * np.pi * lowf * np.exp(-k * 4) * k * 2.2 + 0.2) * np.exp(-k / (decay * 1.8))
    ring = sum(np.sin(2 * np.pi * fr * k) * np.exp(-k / (decay * 2.5)) for fr in (310, 487, 733, 1180)) * 0.08 * hi
    crash[i0:i0 + n] += amp * (body * 0.9 + thump * 0.8 + ring)
hit(17.38, 1.0, 0.35); hit(17.62, 0.45, 0.25, 120); hit(18.1, 0.55, 0.28, 110, 0.7); hit(18.9, 0.5, 0.3, 90, 0.5)
hit(19.8, 0.45, 0.3, 80, 0.4); hit(21.2, 0.38, 0.4, 70, 0.3); hit(23.2, 0.28, 0.5, 60, 0.2)
# glissade dans la neige
slide = lp(rng.standard_normal(N), 900) * 0.5 * np.interp(t, [18.0, 19.5, 22, 24.5, 26.2], [0, 0.9, 0.7, 0.3, 0]) * (0.7 + 0.3 * np.sin(2 * np.pi * 9 * t))
# vapeur + petits claquements de métal qui refroidit
steam = (lp(rng.standard_normal(N), 7000) - lp(rng.standard_normal(N), 2500)) * 0.35 * np.interp(t, [24.0, 26.5, 28.5, 29.6], [0, 0.6, 0.5, 0.1])
ticks = np.zeros(N)
for tt in (25.9, 26.7, 27.6, 28.4): i = int(tt * sr); k = np.arange(2000) / sr; ticks[i:i + 2000] += np.sin(2 * np.pi * 1800 * k) * np.exp(-k / 0.01) * 0.05
# nappe finale douce
pad = (np.sin(2 * np.pi * 98 * t) + 0.6 * np.sin(2 * np.pi * 146.8 * t) + 0.4 * np.sin(2 * np.pi * 233 * t)) * 0.035 * np.interp(t, [22, 26, 30], [0, 0.8, 0.5])
mix = wind + eng + roll + tension + brake + sq + crash * 0.7 + slide + steam + ticks + pad
mix *= np.interp(t, [0, 0.8, 28.8, 30], [0, 1, 1, 0])
mix = np.tanh(mix * 1.4) * 0.8
pcm = (mix * 32767).astype(np.int16)
with wave.open('/tmp/audio.wav', 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(pcm.tobytes())
