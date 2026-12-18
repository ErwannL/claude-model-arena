#!/usr/bin/env python3
# sound.py — la bande-son, elle aussi entièrement synthétisée (numpy seul : bruits filtrés, sinusoïdes, enveloppes).
# usage : python3 tools/sound.py out/son.wav
# Les instants viennent de src/story.js (temps du film, en secondes).
import sys, wave
import numpy as np

SR, DUR = 48000, 30.0
N = int(SR * DUR)
T = np.arange(N) / SR
rng = np.random.default_rng(1207)

# ---------------------------------------------------------------- chronologie (voir SHOTS dans story.js)
CUT = dict(paysage=0.0, vitesse=4.6, route=8.6, cerf=11.2, embardee=12.4, tonneau=15.0, glissade=18.0, sapin=19.5, temoin=21.0, aube1=23.0, aube2=26.0, fin=30.0)
T_BRAKE = 11.64      # les roues se bloquent (plan du cerf, au ralenti)
T_BANK = 15.59       # le bourrelet de neige explose
T_ROLLS = [16.00, 16.53, 17.13]   # appuis du tonneau
T_LAND = 17.68       # réception sur les roues
T_TRUNK = 19.33      # le hayon touche le tronc
T_DUMP = 19.62       # la neige du sapin se décroche
T_SUN = 24.55        # le disque passe la crête

# ---------------------------------------------------------------- outils
def env(points):
    ts, vs = zip(*points)
    return np.interp(T, ts, vs)

def gate(a, b, fade=0.015):
    return np.clip((T - a) / fade, 0, 1) * np.clip((b - T) / fade, 0, 1)

def smoothstep(a, b, x):
    u = np.clip((x - a) / (b - a), 0, 1)
    return u * u * (3 - 2 * u)

def spectral(x, resp):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(X * resp(f), len(x))

def lowpass(x, fc, order=2):
    return spectral(x, lambda f: 1 / np.sqrt(1 + (f / fc) ** (2 * order)))

def highpass(x, fc, order=2):
    return spectral(x, lambda f: 1 / np.sqrt(1 + (fc / np.maximum(f, 1e-6)) ** (2 * order)))

def bandpass(x, f0, q):
    return spectral(x, lambda f: 1 / np.sqrt(1 + (q * (np.maximum(f, 1e-6) / f0 - f0 / np.maximum(f, 1e-6))) ** 2))

def band(x, lo, hi, order=2):
    return highpass(lowpass(x, hi, order), lo, order)

def noise(n=N):
    return rng.standard_normal(n)

def slow(rate, n=N, depth=1.0):
    """bruit lent, de moyenne 1 : pour faire respirer une nappe"""
    k = max(4, int(n / SR * rate) + 4)
    pts = rng.standard_normal(k)
    x = lowpass(np.interp(np.arange(n) / SR * rate, np.arange(k), pts), rate * 1.5)
    return np.maximum(1 + depth * 0.5 * x, 0.05)

def pan(x, p):
    a = (np.clip(p, -1, 1) + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)], axis=1)

def stereo(x, width=0.0, seed_noise=None):
    return np.stack([x, x], axis=1)

def add(buf, sig, t0, gain=1.0, p=0.0):
    """pose un son court (mono) dans une piste stéréo à l'instant t0"""
    i = int(round(t0 * SR))
    if i >= N:
        return
    sig = sig[:N - i]
    buf[i:i + len(sig)] += pan(sig, p) * gain

def tt(d):
    return np.arange(int(d * SR)) / SR

def mixs(*sigs):
    """somme de sons de longueurs différentes"""
    out = np.zeros(max(len(x) for x in sigs))
    for x in sigs:
        out[:len(x)] += x
    return out

# ---------------------------------------------------------------- sons brefs
def thump(f0, f1, d, tau, click=0.0):
    t = tt(d)
    f = f1 + (f0 - f1) * np.exp(-t / (tau * 0.5))
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / tau)
    s *= np.clip(t / 0.004, 0, 1)
    if click:
        s += click * lowpass(noise(len(t)), 1800) * np.exp(-t / 0.012)
    return s

def burst(d, lo, hi, tau, attack=0.004):
    t = tt(d)
    return band(noise(len(t)), lo, hi) * np.exp(-t / tau) * np.clip(t / attack, 0, 1)

def crunch(d, base, tau, seed):
    """tôle : partiels inharmoniques qui s'éteignent vite, sur un souffle"""
    r = np.random.default_rng(seed)
    t = tt(d)
    s = np.zeros(len(t))
    for k in range(9):
        f = base * (1 + k * 0.83 + r.uniform(-0.12, 0.12)) * r.uniform(0.96, 1.04)
        s += r.uniform(0.4, 1.0) / (1 + 0.35 * k) * np.sin(2 * np.pi * f * t + r.uniform(0, 6.28)) * np.exp(-t / (tau * r.uniform(0.5, 1.2)))
    s += 0.6 * band(r.standard_normal(len(t)), 700, 4200) * np.exp(-t / (tau * 0.45))
    return s * np.clip(t / 0.002, 0, 1) / 3.0

def ping(f, tau, d=None):
    t = tt(d or tau * 7)
    return np.sin(2 * np.pi * f * t) * np.exp(-t / tau) * np.clip(t / 0.001, 0, 1)

def bell(f, tau=1.15):
    """note de célesta : fondamentale, octave et un partiel clair qui s'éteint vite"""
    t = tt(tau * 6)
    s = np.sin(2 * np.pi * f * t) * np.exp(-t / tau)
    s += 0.28 * np.sin(2 * np.pi * 2.0 * f * t) * np.exp(-t / (tau * 0.45))
    s += 0.10 * np.sin(2 * np.pi * 3.01 * f * t) * np.exp(-t / (tau * 0.2))
    return s * np.clip(t / 0.005, 0, 1)

def reverb(x, rt=2.4, predelay=0.025, bright=4500, seed=5):
    """réverbération par convolution avec un bruit qui décroît (deux canaux décorrélés)"""
    r = np.random.default_rng(seed)
    n = int(rt * 1.6 * SR)
    t = np.arange(n) / SR
    out = np.zeros_like(x)
    m = 1
    while m < len(x) + n:
        m *= 2
    for c in range(2):
        ir = r.standard_normal(n) * np.exp(-6.9 * t / rt)
        ir = np.fft.irfft(np.fft.rfft(ir) / np.sqrt(1 + (np.fft.rfftfreq(n, 1 / SR) / bright) ** 2), n)
        ir = np.concatenate([np.zeros(int(predelay * SR)), ir])
        ir /= np.sqrt(np.sum(ir ** 2))
        src = 0.75 * x[:, c] + 0.25 * x[:, 1 - c]
        out[:, c] = np.fft.irfft(np.fft.rfft(src, m) * np.fft.rfft(ir, m), m)[:len(x)]
    return out

# ---------------------------------------------------------------- moteur
def fftconv(x, ir):
    m = 1
    while m < len(x) + len(ir):
        m *= 2
    return np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(ir, m), m)[:len(x)]

def engine(f_fire, rough=0.22, seed=3):
    """quatre cylindres : un train d'explosions (une par allumage, inégales, un peu irrégulières) qui excite les résonances de l'échappement"""
    r = np.random.default_rng(seed)
    n = len(f_fire)
    cyc = np.cumsum(f_fire) / SR
    idx = np.nonzero(np.diff(np.floor(cyc)) > 0)[0]
    period = SR / f_fire[idx]
    pos = np.clip(idx + np.round(period * 0.035 * rough / 0.22 * r.standard_normal(len(idx))).astype(int), 0, n - 1)
    pattern = np.array([1.0, 0.80, 0.93, 0.72])[np.arange(len(idx)) % 4]
    imp = np.zeros(n)
    np.add.at(imp, pos, pattern * (1 + 0.6 * rough * r.standard_normal(len(idx))))
    t = np.arange(int(0.06 * SR)) / SR
    ir = np.zeros(len(t))
    for fq, tau, a in [(92, 0.020, 0.55), (186, 0.013, 0.60), (395, 0.007, 0.42), (860, 0.004, 0.20), (1700, 0.0025, 0.08)]:
        ir += a * np.exp(-t / tau) * np.sin(2 * np.pi * fq * t)
    ir += 2.2 * (t / 0.0009) * np.exp(1 - t / 0.0009)                                # l'explosion elle-même : une bouffée brève, riche en harmoniques
    ir += 0.10 * r.standard_normal(len(t)) * np.exp(-t / 0.005)
    s = fftconv(imp, ir)
    s = highpass(s, 40, 2)
    s += 0.5 * band(r.standard_normal(n), 120, 1100) * np.std(s) * 0.5                 # souffle
    return s / (np.std(s) + 1e-9) * 0.4

# ================================================================ pistes
amb = np.zeros((N, 2))      # vent, air
car = np.zeros((N, 2))      # moteur, pneus, glissade
fx = np.zeros((N, 2))       # chocs
mus = np.zeros((N, 2))      # nappe et notes

# ---------------------------------------------------------------- vent de montagne
windL = lowpass(noise(), 420) * slow(0.22, depth=0.9) + 0.35 * bandpass(noise(), 760, 7) * slow(0.31, depth=1.2)
windR = lowpass(noise(), 380) * slow(0.19, depth=0.9) + 0.35 * bandpass(noise(), 690, 7) * slow(0.27, depth=1.2)
windC = lowpass(noise(), 400) * slow(0.2, depth=0.9)
wind = np.stack([windC + 0.8 * windL, windC + 0.8 * windR], axis=1)
wind /= np.sqrt(np.mean(wind ** 2))
wind_gain = env([(0, 0), (1.0, 0.075), (4.5, 0.075), (4.7, 0.045), (8.55, 0.045), (8.62, 0.0), (11.18, 0.0), (11.22, 0.03), (12.4, 0.03), (15.0, 0.035), (18.0, 0.035),
                 (19.5, 0.05), (21.0, 0.075), (23.0, 0.06), (26.0, 0.05), (29.1, 0.045), (29.95, 0.0), (30, 0)])
amb += wind * wind_gain[:, None]

# ---------------------------------------------------------------- 0 – 4,6 s : la voiture, loin dans la vallée
f = 108 + 5 * np.sin(2 * np.pi * 0.11 * T)
far = lowpass(engine(f, seed=11), 330) + 0.5 * lowpass(noise(), 240) * 0.25
far_gain = env([(0, 0), (1.2, 0.055), (4.5, 0.040), (4.62, 0.0), (30, 0)])
car += pan(far * far_gain, -0.35)

# ---------------------------------------------------------------- 4,6 – 8,6 s : on roule à côté d'elle, elle nous double
k = np.clip((T - CUT['vitesse']) / 4.0, 0, 1)
rel = 10.5 + (-9.0 - 10.5) * (k * k * (3 - 2 * k))                 # avance de la caméra sur la voiture (m)
dist = np.sqrt(4.55 ** 2 + rel ** 2)
vr = np.gradient(dist, 1 / SR)                                     # vitesse radiale
f = 113 * (1 - vr / 340) * (1 + 0.012 * np.sin(2 * np.pi * 0.7 * T))
g = gate(CUT['vitesse'], CUT['route']) * (4.55 / dist) ** 1.25
passby = lowpass(engine(f, seed=12), 1500) * 0.38
tyres = (band(noise(), 1400, 5200) * 0.19 + band(noise(), 280, 1200) * 0.20 + band(noise(), 50, 260) * 0.24) * slow(6.0, depth=0.5)
spray = band(noise(), 500, 2400) * 0.11 * np.exp(-((T - 6.72) / 0.42) ** 2)      # la gerbe quand elle passe devant l'objectif
car += pan((passby + tyres) * g + spray * gate(CUT['vitesse'], CUT['route']), np.clip(rel / 14, -0.6, 0.6) * 0.5)

# ---------------------------------------------------------------- 8,6 – 11,2 s : à bord
g = gate(CUT['route'], CUT['cerf'], 0.02)
cab_eng = lowpass(engine(np.full(N, 113.0), rough=0.15, seed=13), 420) * 0.19
cab_air = lambda: band(noise(), 45, 140) * 0.40 * slow(3.0, depth=0.5) + band(noise(), 150, 700) * 0.22 * slow(2.6, depth=0.5) + band(noise(), 700, 2600) * 0.06 * slow(2.0, depth=0.4)
cab_mid = cab_air()                                                # roulement : une part commune, une part propre à chaque oreille
car += np.stack([(cab_eng + 0.75 * cab_mid + 0.6 * cab_air()) * g, (cab_eng + 0.75 * cab_mid + 0.6 * cab_air()) * g], axis=1) * 1.05

# ---------------------------------------------------------------- 11,2 – 12,4 s : le cerf (ralenti) : tout se tait, puis les roues se bloquent
g = gate(CUT['cerf'], CUT['embardee'], 0.02)
approach = lowpass(engine(np.full(N, 50.0), rough=0.3, seed=14), 260) * env([(11.2, 0.08), (12.4, 0.26), (30, 0.26)])
scrape = bandpass(noise(), 300, 2.2) * smoothstep(T_BRAKE, T_BRAKE + 0.5, T) * 0.60
tension = (np.sin(2 * np.pi * 932.3 * T) + np.sin(2 * np.pi * 987.8 * T) + 0.6 * np.sin(2 * np.pi * 1975.5 * T)) * smoothstep(11.25, 12.4, T) ** 2 * 0.018
car += pan((approach + scrape) * g, 0.0)
mus += pan(tension * g, 0.0)

# ---------------------------------------------------------------- 12,4 – 15,0 s : l'embardée, vue du ciel
g = gate(CUT['embardee'], CUT['tonneau'], 0.012)
fc = env([(12.4, 720), (13.4, 560), (15.0, 400), (30, 400)])
skid = lowpass(noise(), 140) * np.sin(2 * np.pi * np.cumsum(fc) / SR) * 4.0           # bruit étroit dont le centre descend
skid *= 0.56 * (1 - 0.35 * (0.5 + 0.5 * np.sin(2 * np.pi * 13 * T)))                 # saccades des roues bloquées
snowscrape = band(noise(), 900, 3600) * 0.10 * slow(5.0, depth=0.6)
decel = lowpass(engine(env([(12.4, 84), (15.0, 52), (30, 52)]), rough=0.3, seed=15), 600) * env([(12.4, 0.20), (15.0, 0.10), (30, 0.1)])
car += pan((skid + snowscrape + decel) * g * env([(12.4, 0.75), (12.62, 1.0), (30, 1.0)]), env([(12.4, -0.45), (15.0, 0.15), (30, 0.15)]))

# ---------------------------------------------------------------- 15,0 – 18,0 s : la sortie de route et le tonneau (ralenti)
g = gate(CUT['tonneau'], T_BANK + 0.03, 0.012)
car += pan((skid * 0.6 + snowscrape) * g, 0.3)
add(fx, mixs(burst(1.1, 60, 900, 0.30, 0.012) * 3.0, thump(84, 46, 0.9, 0.17) * 0.7), T_BANK, 0.55, 0.3)          # le bourrelet
whoosh = bandpass(noise(), 520, 1.6) * 0.35
whoosh_env = np.zeros(N)
for a, b in zip([T_BANK] + T_ROLLS, T_ROLLS + [T_LAND]):
    whoosh_env += np.sin(np.pi * np.clip((T - a) / (b - a), 0, 1)) ** 2
car += pan(whoosh * whoosh_env, env([(15.0, 0.35), (18.0, -0.05), (30, -0.05)]))
for i, t0 in enumerate(T_ROLLS):
    p = [0.25, 0.12, 0.02][i]
    add(fx, thump(96, 48, 1.0, 0.17, click=0.5), t0, 0.62, p)
    add(fx, crunch(0.9, [150, 118, 171][i], 0.22, 40 + i), t0 + 0.004, 0.50, p)
    add(fx, burst(1.0, 80, 1500, 0.26, 0.006), t0, 1.0, p)
r2 = np.random.default_rng(77)
for _ in range(14):                                                                  # éclats de verre
    add(fx, ping(r2.uniform(2400, 6200), r2.uniform(0.03, 0.08)), r2.uniform(T_ROLLS[0] + 0.03, T_LAND + 0.25), r2.uniform(0.018, 0.045), r2.uniform(-0.5, 0.6))
add(fx, thump(82, 42, 1.4, 0.26, click=0.6), T_LAND, 0.72, 0.0)
add(fx, crunch(1.0, 96, 0.30, 49), T_LAND + 0.006, 0.42, 0.0)
add(fx, burst(1.5, 70, 1200, 0.42, 0.008), T_LAND, 1.2, 0.0)

# ---------------------------------------------------------------- 17,7 – 19,3 s : la glissade dans le pré, jusqu'au tronc
slide_env = smoothstep(T_LAND, T_LAND + 0.12, T) * (1 - smoothstep(T_TRUNK - 0.02, T_TRUNK + 0.03, T)) * env([(17.6, 1.0), (T_TRUNK, 0.55), (30, 0.55)])
slide = (band(noise(), 350, 2600) * 0.26 + band(noise(), 60, 320) * 0.30) * slow(7.0, depth=0.5)
car += pan(slide * slide_env, env([(17.6, 0.0), (18.0, -0.2), (T_TRUNK, 0.35), (30, 0.35)]))
add(fx, thump(104, 50, 1.3, 0.21, click=0.7), T_TRUNK, 0.75, 0.35)
add(fx, bandpass(noise(int(0.6 * SR)), 205, 3.5) * np.exp(-tt(0.6) / 0.10) * 3.0, T_TRUNK, 0.50, 0.35)            # le bois
add(fx, crunch(1.0, 132, 0.26, 53), T_TRUNK + 0.005, 0.50, 0.35)
for _ in range(6):
    add(fx, ping(r2.uniform(2600, 5600), r2.uniform(0.03, 0.07)), r2.uniform(T_TRUNK + 0.02, T_TRUNK + 0.5), r2.uniform(0.015, 0.035), r2.uniform(0.1, 0.6))

# ---------------------------------------------------------------- 19,6 – 21 s : toute la neige du sapin
t = tt(2.2)
dump = lowpass(noise(len(t)), 850) * (np.clip(t / 0.36, 0, 1) ** 1.5) * np.exp(-np.maximum(t - 0.36, 0) / 0.42)
dump += 0.5 * band(noise(len(t)), 1200, 5000) * (np.clip(t / 0.30, 0, 1) ** 2) * np.exp(-np.maximum(t - 0.30, 0) / 0.22)
add(fx, dump, T_DUMP, 1.1, 0.05)
for t0, a in [(T_DUMP + 0.31, 0.42), (T_DUMP + 0.47, 0.50), (T_DUMP + 0.70, 0.36), (T_DUMP + 0.98, 0.22)]:               # paquets sur le toit
    add(fx, mixs(thump(r2.uniform(90, 120), 55, 0.6, 0.11), 0.9 * burst(0.5, 100, 700, 0.09)), t0, a * 0.8, 0.05)

# ---------------------------------------------------------------- feux de détresse : le relais, tic… tac…
def relay(hi):
    t = tt(0.05)
    return (bandpass(noise(len(t)), 2600 if hi else 1900, 5) * 5 + 0.6 * np.sin(2 * np.pi * (1250 if hi else 900) * t)) * np.exp(-t / 0.006)
for shot, tw0, level in [('sapin', 17.72, 0.012), ('temoin', 40.0, 0.050), ('aube1', 100.0, 0.016), ('aube2', 103.0, 0.008)]:
    a, b = CUT[shot], [v for v in CUT.values() if v > CUT[shot]][0]
    n0 = int(np.ceil(tw0 * 3 - 1e-9))
    while True:
        tf = a + (n0 / 3 - tw0)
        if tf >= min(b, 29.3):
            break
        if tf >= (20.0 if shot == 'sapin' else a):
            add(fx, relay(n0 % 2 == 0), tf, level * 2.5, 0.1 if shot != 'temoin' else -0.15)
        n0 += 1
for t0 in [21.42, 22.07, 22.55]:                                                     # le métal qui refroidit
    add(fx, ping(r2.uniform(3100, 4300), 0.02), t0, 0.012, -0.3)

# ---------------------------------------------------------------- musique : une nappe et quelques notes
def note(freq, t_on, t_off, attack, release, amp, p, vib=0.0):
    e = smoothstep(t_on, t_on + attack, T) * (1 - smoothstep(t_off, t_off + release, T))
    s = np.zeros(N)
    for det, a in [(-0.0032, 0.7), (0.0, 1.0), (0.0029, 0.7)]:
        s += a * np.sin(2 * np.pi * freq * (1 + det) * T + rng.uniform(0, 6.28) + vib * np.sin(2 * np.pi * 0.21 * T + rng.uniform(0, 6.28)))
    s += 0.22 * np.sin(2 * np.pi * 2 * freq * T + rng.uniform(0, 6.28)) + 0.07 * np.sin(2 * np.pi * 3 * freq * T + rng.uniform(0, 6.28))
    mus[:] += pan(s * e * amp / 2.6, p)

D2, A2, B2, D3, E3, Fs3, G2, A3, B3, D4, E4, Fs4, A4 = 73.42, 110.0, 123.47, 146.83, 164.81, 185.0, 98.0, 220.0, 246.94, 293.66, 329.63, 369.99, 440.0
# ouverture : quinte à vide et seconde suspendue, à l'heure bleue
for fq, a, p in [(D2, 0.050, 0.0), (A2, 0.045, -0.3), (D3, 0.034, 0.3), (E3, 0.024, -0.15), (A3, 0.016, 0.2)]:
    note(fq, 0.15, 4.05, 1.6, 0.6, a, p, vib=0.6)
# après l'accident : si mineur, qui s'ouvre sur sol puis sur ré majeur quand le soleil passe la crête
for fq, a, p in [(B2, 0.040, 0.0), (D3, 0.034, -0.3), (Fs3, 0.034, 0.3), (A3, 0.026, 0.1)]:
    note(fq, 21.2, 23.0, 1.5, 1.4, a, p, vib=0.6)
for fq, a, p in [(G2, 0.048, 0.0), (D3, 0.036, -0.3), (B3, 0.032, 0.3), (Fs4, 0.020, -0.1), (A4, 0.014, 0.2)]:
    note(fq, 22.8, 24.45, 1.3, 1.5, a, p, vib=0.6)
for fq, a, p in [(D2, 0.058, 0.0), (A2, 0.048, -0.3), (D3, 0.042, 0.3), (Fs3, 0.040, -0.2), (A3, 0.036, 0.25), (D4, 0.026, 0.0)]:
    note(fq, 24.3, 28.9, 1.2, 1.0, a, p, vib=0.6)
for fq, a, p in [(E4, 0.018, -0.35), (Fs4, 0.020, 0.35), (A4, 0.014, 0.0)]:
    note(fq, 25.8, 28.8, 1.4, 1.0, a, p, vib=0.6)
bells = np.zeros((N, 2))
for t0, fq, a, p in [(1.25, 880.0, 0.050, 0.25), (2.95, 587.33, 0.050, -0.25),
                     (23.25, 739.99, 0.070, -0.2), (23.95, 880.0, 0.075, 0.2), (T_SUN, 1174.66, 0.090, 0.0), (25.40, 987.77, 0.060, -0.25),
                     (26.05, 880.0, 0.075, 0.2), (26.05, 587.33, 0.050, -0.2), (27.00, 739.99, 0.060, 0.1), (27.80, 659.26, 0.055, -0.15), (28.55, 587.33, 0.065, 0.0)]:
    add(bells, bell(fq), t0, a, p)
mus += bells

# ================================================================ mixage
mus_wet = reverb(mus, rt=3.0, seed=5)
fx_wet = reverb(fx, rt=1.3, predelay=0.012, bright=3200, seed=9)
car_wet = reverb(car * gate(CUT['embardee'], 30.0, 0.05)[:, None], rt=1.1, predelay=0.02, bright=2500, seed=13)
mg = env([(0, 1.0), (20.0, 1.0), (23.0, 1.35), (24.5, 1.55), (30, 1.55)])[:, None]
mix = amb + car + 0.10 * car_wet + fx + 0.22 * fx_wet + (mus * 0.85 + 0.45 * mus_wet) * mg
mix = highpass(mix[:, 0], 36, 3), highpass(mix[:, 1], 36, 3)
mix = np.stack(mix, axis=1)
mix *= env([(0, 0), (0.6, 1), (29.2, 1), (29.95, 0), (30, 0)])[:, None]          # mêmes fondus que l'image
peak = np.max(np.abs(mix))
mix = np.tanh(mix / peak * 1.7) / np.tanh(1.7)                                  # écrêtage doux des chocs
mix *= 10 ** (-1.5 / 20) / np.max(np.abs(mix))

out = sys.argv[1] if len(sys.argv) > 1 else 'out/son.wav'
with wave.open(out, 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((np.clip(mix, -1, 1) * 32767).astype('<i2').tobytes())
rms = lambda a, b: 20 * np.log10(np.sqrt(np.mean(mix[int(a * SR):int(b * SR)] ** 2)) + 1e-9)
names = list(CUT.keys())
print(out, '— crête', round(20 * np.log10(np.max(np.abs(mix))), 1), 'dBFS')
for i in range(len(names) - 1):
    print(f'  {names[i]:9s} {CUT[names[i]]:5.1f}–{CUT[names[i + 1]]:4.1f} s : {rms(CUT[names[i]], CUT[names[i + 1]]):6.1f} dB eff.')
