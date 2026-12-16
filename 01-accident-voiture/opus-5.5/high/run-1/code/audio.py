# Bande-son de « Le passage », entièrement synthétisée.
# python3 audio.py out.wav
import sys
import numpy as np
from scipy import signal

SR = 48000
DUR = 30.0
N = int(SR * DUR)
t = np.arange(N) / SR
rng = np.random.default_rng(7)

# ---------------------------------------------------------- temps du récit
def smooth(e0, e1, x):
    k = np.clip((x - e0) / (e1 - e0), 0, 1)
    return k * k * (3 - 2 * k)

def crash_table():
    dt = 1 / 600
    ts = np.arange(14.0, 19.56, dt)
    r = np.ones_like(ts)
    r = r + (0.38 - r) * smooth(14.85, 15.1, ts)
    r = r + (1.0 - r) * smooth(17.35, 17.7, ts)
    s = 12.92 + np.concatenate([[0], np.cumsum(r[:-1] * dt)])
    return ts, s

CT, CS = crash_table()

def s_of_t(tt):
    if tt < 12.6: return tt
    if tt < 14.0: return 12.6 + (tt - 12.6) * 0.55
    if tt < 19.55: return float(np.interp(tt, CT, CS))
    if tt < 20.35: return None
    if tt < 25.9: return 19.0 + (tt - 20.35)
    return 24.45 + (tt - 25.9)

def t_of_s(s, shot):
    """temps du film où l'événement s apparaît dans le plan donné"""
    if shot == 'crash': return float(np.interp(s, CS, CT))
    if shot == 'deer': return 12.6 + (s - 12.6) / 0.55
    if shot == 'after': return 20.35 + (s - 19.0)
    if shot == 'end': return 25.9 + (s - 24.45)
    return s

# ---------------------------------------------------------------- outils
def lp(x, f, order=2):
    b, a = signal.butter(order, f / (SR / 2), 'low'); return signal.lfilter(b, a, x)
def hp(x, f, order=2):
    b, a = signal.butter(order, f / (SR / 2), 'high'); return signal.lfilter(b, a, x)
def bp(x, f0, f1, order=2):
    b, a = signal.butter(order, [f0 / (SR / 2), f1 / (SR / 2)], 'band'); return signal.lfilter(b, a, x)
def env(points):
    """enveloppe linéaire par points (t, gain)"""
    p = np.array(points)
    return np.interp(t, p[:, 0], p[:, 1])
def white(n=N): return rng.standard_normal(n)
def brown(n=N):
    x = np.cumsum(rng.standard_normal(n)); x = hp(x, 15); return x / (np.abs(x).max() + 1e-9)
def place(buf, snd, at, gain=1.0):
    i = int(at * SR)
    if i >= len(buf) or i + len(snd) <= 0: return
    j0 = max(0, -i); i = max(0, i)
    n = min(len(buf) - i, len(snd) - j0)
    buf[i:i + n] += snd[j0:j0 + n] * gain
def reverb_ir(sec=2.2, damp=3.2, seed=1):
    r = np.random.default_rng(seed)
    n = int(sec * SR); tt = np.arange(n) / SR
    ir = r.standard_normal(n) * np.exp(-damp * tt)
    ir = lp(ir, 5000)
    ir[:int(0.012 * SR)] = 0
    return ir / np.sqrt((ir ** 2).sum())

L = np.zeros(N); R = np.zeros(N)   # sec
WET = np.zeros(N)                  # envoi réverbération (mono)

# ------------------------------------------------------------------ vent
wind = brown() * 0.9 + 0.12 * lp(white(), 900)
gust = 0.6 + 0.4 * np.interp(t, np.linspace(0, DUR, 16), rng.random(16))
wind = lp(wind, 700) * gust
windR = np.roll(wind, int(0.013 * SR))
wind_env = env([(0, 0), (1.5, 0.55), (5, 0.5), (5.01, 0.35), (9, 0.35), (9.01, 0.12), (12.6, 0.12), (12.61, 0.18), (14, 0.18), (14.01, 0.3),
                (19.5, 0.3), (19.55, 0), (20.35, 0), (21.2, 0.42), (25.9, 0.42), (25.91, 0.6), (29.0, 0.45), (30, 0)])
L += wind * wind_env * 0.5; R += windR * wind_env * 0.5
# souffle aigu de la neige qui tombe
hiss = hp(white(), 3500) * 0.02
L += hiss * env([(0, 0), (2, 1), (19.5, 1), (19.55, 0), (20.35, 0), (21, 1.4), (29, 1), (30, 0)])
R += np.roll(hiss, 999) * env([(0, 0), (2, 1), (19.5, 1), (19.55, 0), (20.35, 0), (21, 1.4), (29, 1), (30, 0)])

# ---------------------------------------------------------------- moteur
def engine(freq, amp_env, rough=0.25, cutoff=900):
    ph = 2 * np.pi * np.cumsum(freq) / SR
    x = np.zeros(N)
    for k, a in [(0.5, 0.5), (1, 1.0), (1.5, 0.35), (2, 0.6), (3, 0.3), (4, 0.18), (6, 0.08)]:
        x += a * np.sin(ph * k + rng.random() * 6)
    x *= 1 + rough * lp(white(), 40)
    x = lp(x, cutoff)
    return x * amp_env
# régime : constant, puis chute au freinage (s=12.15), coupé à l'embardée
def rpm_s(s):
    if s < 12.15: return 2800
    if s < 13.0: return 2800 - 1400 * (s - 12.15) / 0.85
    return 1400 + 2200 * smooth(13.4, 13.9, s)   # roues libres : le moteur s'emballe
freq = np.zeros(N)
for i in range(0, N, 480):
    tt = t[i]; s = s_of_t(tt)
    f = rpm_s(s if s is not None else 20) / 60 * 2
    if 12.6 <= tt < 14.0: f *= 0.62          # ralenti : tout descend
    if 14.0 <= tt < 19.55:
        rate = np.interp(tt + 0.001, CT[1:], np.diff(CS) * 600)
        f *= 0.55 + 0.45 * rate
    freq[i:i + 480] = f
# effet Doppler du passage (plan 2, la voiture croise la caméra vers t=7.6)
dop = 1 + 0.07 * np.tanh((7.6 - t) * 1.6) * ((t >= 5) & (t < 9))
eng_amp = env([(0, 0), (1, 0.05), (5, 0.07), (5.01, 0.25), (7.4, 0.9), (7.9, 0.75), (9, 0.35), (9.01, 0.5), (12.15, 0.55), (12.6, 0.4),
               (12.61, 0.25), (14, 0.3), (14.01, 0.35), (15.3, 0.5), (15.5, 0.12), (17.5, 0.08), (18.0, 0.0), (30, 0)])
eng = engine(freq * dop, eng_amp, cutoff=1000)
eng_int = lp(eng, 380) * ((t >= 9) & (t < 12.6))   # vu de l'intérieur : sourd
eng = eng * ~((t >= 9) & (t < 12.6)) + eng_int * 1.0
pan = np.clip(0.5 + 0.45 * np.tanh((t - 7.6) * 1.2), 0, 1) * ((t >= 5) & (t < 9)) + 0.5 * ~((t >= 5) & (t < 9))
L += eng * 0.35 * np.sqrt(1 - pan); R += eng * 0.35 * np.sqrt(pan)
WET += eng * 0.05
# pneus sur neige tassée
tires = bp(white(), 250, 2200) * (1 + 0.3 * lp(white(), 8))
tires_amp = env([(0, 0), (1, 0.01), (5, 0.02), (5.01, 0.1), (7.6, 0.45), (9, 0.15), (9.01, 0.18), (12.15, 0.2), (12.6, 0.22), (12.61, 0.1), (14, 0.1), (14.01, 0.22), (15.2, 0.3), (15.35, 0), (30, 0)])
L += tires * tires_amp * 0.4; R += np.roll(tires, 300) * tires_amp * 0.4
# ABS : la pédale vibre au freinage (s 12.15 → 13.0)
absmod = (np.sin(2 * np.pi * 16 * t) > 0).astype(float)
abs_env = ((t > 12.15) & (t < 12.6)) * 1.0
absn = bp(white(), 120, 900) * absmod * abs_env
L += absn * 0.25; R += absn * 0.25

# -------------------------------------------------------- musique : nappe
def pad(f0s, start, end, att, rel, gain, detune=0.25):
    x = np.zeros(N)
    for f0 in f0s:
        for d in (-detune, 0, detune):
            x += np.sin(2 * np.pi * (f0 + d) * t + rng.random() * 6) * (0.6 if d else 1)
            x += 0.18 * np.sin(2 * np.pi * (2 * f0 + d * 2) * t + rng.random() * 6)
    e = smooth(start, start + att, t) * (1 - smooth(end - rel, end, t))
    trem = 1 + 0.15 * np.sin(2 * np.pi * 0.23 * t)
    return lp(x, 1800) * e * trem * gain
# ré mineur, grave et ouvert ; elle s'arrête net au moment de l'embardée
p1 = pad([73.42, 110.0, 174.61, 220.0], 0.0, 14.3, 3.5, 0.15, 0.022)
# l'œil du cerf : une note aiguë, seule
eye = np.sin(2 * np.pi * 1318.5 * t) * smooth(11.35, 11.7, t) * (1 - smooth(13.6, 14.2, t)) * 0.012 * (1 + 0.3 * np.sin(2 * np.pi * 5 * t))
# la fin : un accord qui s'ouvre (fa majeur sur ré), à peine
p2 = pad([87.31, 130.81, 174.61, 220.0, 261.63], 24.2, 30.0, 3.0, 1.6, 0.02)
music = p1 + eye + p2
L += music; R += music
WET += music * 0.8

# --------------------------------------------------------------- chocs
def thump(dur=1.4, f0=70, f1=28, noise=0.6, bright=1200, seed=0):
    r = np.random.default_rng(seed)
    n = int(dur * SR); tt = np.arange(n) / SR
    f = f1 + (f0 - f1) * np.exp(-tt * 6)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 3.2)
    nz = r.standard_normal(n) * np.exp(-tt * 9)
    nz = signal.lfilter(*signal.butter(2, bright / (SR / 2), 'low'), nz)
    return body + noise * nz
def crunch(dur=0.9, seed=0, bright=4000):
    """tôle froissée : rafales de bruit résonant"""
    r = np.random.default_rng(seed)
    n = int(dur * SR); tt = np.arange(n) / SR
    x = np.zeros(n)
    for k in range(18):
        at = r.random() ** 2 * dur * 0.7; i = int(at * SR)
        m = int(r.uniform(0.01, 0.06) * SR)
        if i + m > n: continue
        f0 = r.uniform(300, 2500)
        burst = r.standard_normal(m) * np.exp(-np.arange(m) / m * 4)
        b, a = signal.iirpeak(f0 / (SR / 2), 8)
        x[i:i + m] += signal.lfilter(b, a, burst) * r.uniform(0.3, 1)
    x += 0.3 * r.standard_normal(n) * np.exp(-tt * 6)
    return lp(x, bright) * np.exp(-tt * 2)
def glass(dur=2.5, seed=3, n_pings=60, slow=1.0):
    r = np.random.default_rng(seed)
    n = int(dur * SR); x = np.zeros(n)
    for k in range(n_pings):
        at = r.random() ** 1.6 * dur * 0.8; i = int(at * SR)
        m = int(0.25 * SR)
        if i + m > n: continue
        f = r.uniform(2800, 7500) * slow
        tt = np.arange(m) / SR
        x[i:i + m] += np.sin(2 * np.pi * f * tt) * np.exp(-tt * r.uniform(18, 40)) * r.uniform(0.2, 1) * (1 + 0.5 * np.sin(2 * np.pi * f * 1.51 * tt))
    return x
def stretch(x, factor):
    """ralenti : étire et grave le son"""
    n = int(len(x) * factor)
    return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x)

def crash_rate_at(tt):
    return float(np.interp(tt, CT[1:], np.diff(CS) * 600))
impacts = [(14.2, 1.0, 'bank'), (14.61, 1.2, 'roof'), (15.14, 0.8, 'wheels'), (15.6, 0.55, 'roof'), (16.25, 0.7, 'tree')]
for k, (s, g, kind) in enumerate(impacts):
    at = t_of_s(s, 'crash')
    rate = crash_rate_at(at)
    slow = 1 / max(rate, 0.3)
    th = thump(f0=80 if kind != 'tree' else 95, f1=26, seed=k, bright=900 if rate < 0.6 else 2000)
    cr = crunch(seed=k + 10, bright=2000 if rate < 0.6 else 6000)
    cr = np.pad(cr, (0, max(0, len(th) - len(cr))))[:len(th)]
    snd = th * 0.9 + cr * (0.55 if kind != 'bank' else 0.2)
    if slow > 1.2: snd = stretch(snd, min(slow, 2.2))
    place(L, snd, at, 0.55 * g); place(R, snd, at, 0.5 * g)
    snd2 = np.zeros(N); place(snd2, snd, at, 0.35 * g); WET += snd2
    if kind == 'roof' and k == 1:
        gl = glass(slow=0.75)
        gl = stretch(gl, 1.6)
        place(L, gl, at + 0.02, 0.09); place(R, np.roll(gl, 400), at + 0.02, 0.09)
        snd2 = np.zeros(N); place(snd2, gl, at, 0.08); WET += snd2
# neige soulevée : souffle grave dans le ralenti
whoosh = lp(white(), 500) * env([(14, 0), (14.9, 0), (15.2, 0.5), (17.3, 0.35), (17.6, 0.15), (19.5, 0.05), (19.55, 0), (30, 0)])
L += whoosh * 0.3; R += np.roll(whoosh, 500) * 0.3
# le cœur, pendant le plan du cerf
for at in (12.85, 13.55):
    hb = thump(dur=0.6, f0=55, f1=38, noise=0.05, seed=50)
    place(L, hb, at, 0.35); place(R, hb, at, 0.35)
    place(L, hb, at + 0.22, 0.2); place(R, hb, at + 0.22, 0.2)
# le moteur qui cale + la neige qui retombe de l'arbre
tree_t = t_of_s(16.35, 'crash')
fall = lp(white(int(1.8 * SR)), 1400) * np.exp(-np.arange(int(1.8 * SR)) / SR * 2.5) * smooth(0, 0.15, np.arange(int(1.8 * SR)) / SR)
place(L, fall, tree_t, 0.18); place(R, fall, tree_t + 0.01, 0.18)

# ------------------------------------------------------------ après
# le métal chaud qui cliquette
for k in range(26):
    s = 19.0 + rng.random() * 11
    at = t_of_s(s, 'after' if s < 24.45 else 'end')
    n = int(0.03 * SR); tt = np.arange(n) / SR
    clk = np.sin(2 * np.pi * rng.uniform(2500, 5200) * tt) * np.exp(-tt * 260)
    g = 0.05 if s < 24.45 else 0.02
    place(L, clk, at, g * rng.uniform(0.4, 1)); place(R, clk, at, g * rng.uniform(0.4, 1))
# vapeur du radiateur
steam = hp(white(), 2500) * (0.7 + 0.3 * lp(white(), 3)) * env([(0, 0), (20.35, 0), (21.2, 0.03), (25.9, 0.03), (25.91, 0.01), (30, 0)])
L += steam; R += steam
# la roue qui tourne encore : un grincement régulier qui ralentit
for k in range(8):
    s = 19.2 + k * (0.55 + k * 0.12)
    if s > 24.4: break
    at = t_of_s(s, 'after')
    n = int(0.18 * SR); tt = np.arange(n) / SR
    sq = np.sin(2 * np.pi * (620 + 40 * np.sin(tt * 30)) * tt) * np.sin(np.pi * tt / 0.18) ** 2
    place(L, sq, at, 0.012 * (1 - k / 9)); place(R, sq, at, 0.016 * (1 - k / 9))
# les feux de détresse : le relais, tic… tac
HAZ = 22.15
s = HAZ
while s < 30:
    for edge, f in ((0.0, 2100), (0.36, 1700)):
        se = s + edge
        shot = 'after' if se < 24.45 else 'end'
        at = t_of_s(se, shot)
        if at >= 30: break
        n = int(0.025 * SR); tt = np.arange(n) / SR
        clk = (np.sin(2 * np.pi * f * tt) + 0.5 * rng.standard_normal(n)) * np.exp(-tt * 300)
        g = 0.09 if shot == 'after' else 0.035
        place(L, clk, at, g * 0.8); place(R, clk, at, g)
    s += 0.72
# les pas du cerf dans la neige
def step_snd(seed):
    r = np.random.default_rng(seed)
    n = int(0.16 * SR); tt = np.arange(n) / SR
    x = r.standard_normal(n) * (np.sin(np.pi * np.clip(tt / 0.16, 0, 1)) ** 1.5)
    x = bp(x, 300, 3500) * (1 + 0.8 * (r.random(n) > 0.97))
    return x
steps = []
s = 19.25
while s < 22.0: steps.append(s); s += 0.42 + 0.06 * rng.random()
s = 23.95
while s < 28.5: steps.append(s); s += max(0.17, 0.38 - (s - 23.95) * 0.08)
for k, s in enumerate(steps):
    shot = 'after' if s < 24.45 else 'end'
    at = t_of_s(s, shot)
    g = 0.11 if shot == 'after' else 0.02
    place(L, step_snd(k), at, g * 0.9); place(R, step_snd(k + 100), at, g)
# souffle du cerf, quand les feux s'allument
n = int(0.45 * SR); tt = np.arange(n) / SR
snort = bp(white(n), 400, 2500) * np.exp(-tt * 7) * smooth(0, 0.03, tt)
place(L, snort, t_of_s(HAZ + 0.2, 'after'), 0.12); place(R, snort, t_of_s(HAZ + 0.2, 'after'), 0.1)

# ----------------------------------------------------------- mixage
ir = reverb_ir()
wet = signal.fftconvolve(WET, ir)[:N]
wetR = signal.fftconvolve(WET, reverb_ir(seed=2))[:N]
L += wet * 0.35; R += wetR * 0.35
# silence absolu sur le noir
mute = 1 - (smooth(19.53, 19.56, t) * (1 - smooth(20.3, 20.5, t)))
L *= mute; R *= mute
# fondu final
fade = 1 - smooth(28.8, 30.0, t)
L *= fade; R *= fade
mix = np.stack([L, R], 1)
mix = np.tanh(mix * 1.6) / 1.6
mix /= np.abs(mix).max() / 0.89
from scipy.io import wavfile
wavfile.write(sys.argv[1] if len(sys.argv) > 1 else 'audio.wav', SR, (mix * 32767).astype(np.int16))
print('ok', mix.shape)
