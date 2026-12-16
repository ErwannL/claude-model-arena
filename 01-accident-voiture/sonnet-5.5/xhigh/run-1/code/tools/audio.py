#!/usr/bin/env python3
"""Bande son entièrement synthétisée (numpy) : vent, moteur, pneus, impacts, silence, nappe finale.
usage: python3 tools/audio.py audio_events.json out.wav
Aucun échantillon externe : tout est du bruit filtré, des sinusoïdes et des modes inharmoniques."""
import json, sys
import numpy as np

SR = 48000
DUR = 30.0
N = int(SR * DUR)
t = np.arange(N) / SR
rng = np.random.default_rng(20260612)
ev = json.load(open(sys.argv[1]))
R = ev['fps']


def curve(a, scale=1.0):
    """courbe exportée (120 Hz) -> échantillons audio"""
    a = np.asarray(a, dtype=np.float64)
    x = np.arange(len(a)) / R
    return np.interp(t, x, a) * scale


def sstep(a, b, x):
    u = np.clip((x - a) / (b - a), 0, 1)
    return u * u * (3 - 2 * u)


def fft_filter(x, lo=None, hi=None, edge=0.25):
    """passe-bande par FFT (bords adoucis), lo/hi en Hz"""
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    g = np.ones_like(f)
    if lo:
        g *= sstep(lo * (1 - edge), lo * (1 + edge), f)
    if hi:
        g *= 1 - sstep(hi * (1 - edge), hi * (1 + edge), f)
    return np.fft.irfft(X * g, len(x))


def noise(n=N):
    return rng.standard_normal(n)


def smooth_rand(rate_hz, n=N, depth=1.0):
    """bruit lent lisse, moyenne 0, écart ~depth"""
    m = int(n / SR * rate_hz) + 4
    v = rng.standard_normal(m)
    x = np.interp(np.arange(n) / SR * rate_hz, np.arange(m), v)
    return x * depth


def env_exp(t0, tau, length, amp=1.0):
    e = np.zeros(N)
    i0 = int(t0 * SR)
    n = min(int(length * SR), N - i0)
    if n <= 0:
        return e
    tt = np.arange(n) / SR
    e[i0:i0 + n] = amp * np.exp(-tt / tau) * np.minimum(1, tt / 0.002)
    return e


def lowpass_var(x, fc_curve, cutoffs=(120, 250, 500, 1000, 2000, 4000, 8000, 16000)):
    """filtre passe-bas à fréquence variable (interpolation entre versions filtrées)"""
    ver = [fft_filter(x, None, c, 0.3) for c in cutoffs]
    fc = np.clip(fc_curve, cutoffs[0], cutoffs[-1])
    lc = np.log(np.array(cutoffs, dtype=float))
    pos = np.interp(np.log(fc), lc, np.arange(len(cutoffs)))
    i = np.clip(np.floor(pos).astype(int), 0, len(cutoffs) - 2)
    u = pos - i
    out = np.zeros_like(x)
    for k in range(len(cutoffs) - 1):
        m = i == k
        out[m] = ver[k][m] * (1 - u[m]) + ver[k + 1][m] * u[m]
    return out


def reverb_ir(length=3.4, pre=0.035, seed=5):
    g = np.random.default_rng(seed)
    n = int(length * SR)
    tt = np.arange(n) / SR
    ir = g.standard_normal(n) * np.exp(-tt / 0.85)
    ir[: int(pre * SR)] = 0
    # sombre au fil du temps (écho de canyon enneigé)
    lo = fft_filter(ir, None, 1800)
    ir = lo * (0.5 + 0.5 * np.exp(-tt / 0.5)) + 0.15 * ir * np.exp(-tt / 0.2)
    # quelques échos de paroi
    for d, a in [(0.21, 0.45), (0.43, 0.30), (0.78, 0.20), (1.30, 0.12)]:
        k = int(d * SR)
        ir[k:k + 400] += a * g.standard_normal(400) * np.hanning(400)
    return ir / np.sqrt(np.sum(ir ** 2))


def convolve(x, ir):
    n = len(x) + len(ir)
    nn = 1 << (n - 1).bit_length()
    return np.fft.irfft(np.fft.rfft(x, nn) * np.fft.rfft(ir, nn), nn)[:len(x)]


dist = curve(ev['dist'])
vr = curve(ev['vr'])
speed = curve(ev['speed'])
pan = curve(ev['pan'])
rate = curve(ev['rate'])
height = curve(ev['height'])

T_ICE, T_HIT, T_CLOUD = ev['tIce'], ev['tHit'], ev['tCloud']
grounds = [e['T'] for e in ev['ev'] if e['kind'] == 'ground' and 20 < e['T'] < 25.5]

# ------------------------------------------------------------------ vent
gust = np.exp(0.55 * smooth_rand(0.35) + 0.25 * smooth_rand(1.1))
gust /= gust.mean()
w1 = fft_filter(noise(), 70, 420)          # souffle grave
w2 = fft_filter(noise(), 380, 1700)        # sifflement moyen
w3 = fft_filter(noise(), 1500, 5200)       # arêtes, neige
w1 /= w1.std(); w2 /= w2.std(); w3 /= w3.std()
shot_wind = np.interp(t, [0, 3.5, 5.4, 6.0, 9.0, 9.4, 12.5, 13.5, 16.5, 17.0, 21.0, 24.0, 26.0, 30],
                      [0.95, 1.0, 0.85, 0.42, 0.40, 0.26, 0.30, 0.30, 0.35, 0.80, 1.15, 0.40, 0.34, 0.42])
fall_rush = sstep(16.6, 21.2, t) * (1 - sstep(21.2, 23.8, t))      # le vent de la chute
wind = (w1 * (0.55 + 0.35 * gust) + w2 * 0.30 * gust ** 1.4 + w3 * 0.10 * gust ** 2) * shot_wind
wind += (w2 * 0.8 + w3 * 0.35) * fall_rush * (0.4 + 0.6 * sstep(16.6, 21.2, t))
wind *= 0.060
# en altitude : sourd. au sol (bord de route) : plus de sifflement
wind_L = wind + 0.012 * fft_filter(noise(), 90, 600) * gust
wind_R = wind + 0.012 * fft_filter(noise(), 90, 600) * gust
# décorrélation
wind_R = 0.65 * wind_R + 0.35 * np.roll(wind_L, 211)

# ------------------------------------------------------------------ moteur
on_road = 1 - sstep(T_ICE + 0.10, T_ICE + 1.5, t)           # coupé progressivement après le verglas
f_src = (62 + 0.95 * speed) * (1 - 0.18 * sstep(T_ICE, T_HIT, t))
doppler = 343.0 / (343.0 + np.clip(vr, -40, 40))
f_obs = f_src * doppler
phase = 2 * np.pi * np.cumsum(f_obs) / SR
jit = 1 + 0.004 * smooth_rand(9) + 0.002 * smooth_rand(31)
phase += 0.9 * np.cumsum(jit - 1) * 2 * np.pi * 70 / SR
eng = np.zeros(N)
for h, a in [(1, 0.55), (2, 1.0), (3, 0.62), (4, 0.50), (5, 0.30), (6, 0.24), (7, 0.14), (8, 0.12), (10, 0.07), (12, 0.04)]:
    eng += a * np.sin(h * phase + 0.7 * h)
# rugosité de combustion
pulse = (np.sin(phase * 0.5) > 0.0).astype(float)
eng += 0.35 * fft_filter(noise(), 90, 900) * (0.6 + 0.4 * np.sin(phase))
amp_d = 1.0 / (1.0 + (dist / 7.0) ** 1.25)
# l'air absorbe les aigus à distance
eng_lp = lowpass_var(eng, np.clip(5200 / (1 + dist / 25.0), 160, 5200))
eng_sig = eng_lp * amp_d * on_road * 0.34
# sourdine dans l'habitacle/ciel : le moteur est plus fort au sol qu'en vue aérienne
eng_sig *= 0.80

# pneus sur l'asphalte froid et gravillonné
tire = fft_filter(noise(), 250, 2600)
tire /= tire.std()
tire_sig = tire * (speed / 17.0) ** 1.6 * amp_d ** 0.8 * (1 - sstep(T_ICE - 0.05, T_ICE + 0.25, t)) * 0.17
# glissade sur la glace : souffle fin, très peu de friction
ice = fft_filter(noise(), 1800, 7500)
ice /= ice.std()
ice_env = sstep(T_ICE, T_ICE + 0.25, t) * (1 - sstep(T_HIT - 0.05, T_HIT + 0.02, t)) * (0.5 + 0.5 * sstep(T_ICE, T_HIT, t))
ice_sig = ice * ice_env * amp_d ** 0.6 * 0.115 * (0.7 + 0.3 * gust)
# craquements dans la glace
crk = np.zeros(N)
for tc in np.sort(rng.uniform(T_ICE + 0.1, T_HIT - 0.1, 22)):
    crk += env_exp(tc, 0.012, 0.08, rng.uniform(0.2, 1.0)) * fft_filter(noise(), 2500, 9000)
crk *= 0.035 * ice_env

# bruits du bord de route : passage de la voiture (T≈8.9) -> souffle
pass_gain = np.exp(-((t - 8.85) / 0.55) ** 2)
air = fft_filter(noise(), 140, 1400)
air /= air.std()
air_sig = air * pass_gain * 0.07

# ------------------------------------------------------------------ événements (bus avec réverbération)
bus = np.zeros(N)
bus_dry = np.zeros(N)


def add(sig, wet=1.0, dry=1.0):
    global bus, bus_dry
    bus += sig * wet
    bus_dry += sig * dry


def thump(t0, f0, f1, tau, amp):
    i0 = int(t0 * SR)
    n = min(int(1.6 * SR), N - i0)
    tt = np.arange(n) / SR
    fr = f1 + (f0 - f1) * np.exp(-tt / (tau * 0.5))
    ph = 2 * np.pi * np.cumsum(fr) / SR
    s = np.zeros(N)
    s[i0:i0 + n] = np.sin(ph) * np.exp(-tt / tau) * np.minimum(1, tt / 0.003) * amp
    return s


def burst(t0, lo, hi, tau, amp, length=1.2):
    s = fft_filter(noise(), lo, hi)
    s /= s.std()
    return s * env_exp(t0, tau, length, amp)


def modes(t0, freqs, taus, amps, jitter=0.0):
    s = np.zeros(N)
    i0 = int(t0 * SR)
    n = min(int(2.5 * SR), N - i0)
    tt = np.arange(n) / SR
    for f, ta, a in zip(freqs, taus, amps):
        f2 = f * (1 + jitter * rng.uniform(-1, 1))
        s[i0:i0 + n] += a * np.sin(2 * np.pi * f2 * tt + rng.uniform(0, 6.28)) * np.exp(-tt / ta) * np.minimum(1, tt / 0.001)
    return s


# --- choc contre la glissière
th = T_HIT
imp = thump(th, 118, 36, 0.45, 1.05)
imp += burst(th, 60, 1100, 0.20, 1.0, 1.2)
imp += burst(th, 900, 7000, 0.06, 0.70, 0.5)
imp += modes(th, [233, 417, 689, 1130, 1760, 2480, 3310], [1.6, 1.3, 1.1, 0.9, 0.7, 0.55, 0.4], [0.35, 0.30, 0.26, 0.20, 0.14, 0.10, 0.07], 0.01)
# le W de la glissière qui se tord : balayage de plainte métallique
sweep_t = np.clip((t - th) / 0.9, 0, 1)
fs = 640 - 380 * sweep_t
dt_ = np.clip(t - th, 0, None)
sw = np.sin(2 * np.pi * np.cumsum(fs) / SR) * np.exp(-dt_ / 0.35) * (t >= th) * (1 - np.exp(-dt_ / 0.02))
imp += 0.20 * sw
add(np.tanh(1.1 * imp) * 0.95, wet=0.55, dry=1.0)
# cassure des phares / tintements : quelques éclats de verre dans le ralenti
for k in range(26):
    tg = th + 0.02 + abs(rng.normal(0, 0.55)) + 0.02 * k * 0.3
    f = rng.uniform(2800, 9500)
    add(modes(tg, [f, f * 1.51, f * 2.17], [0.045, 0.03, 0.02], [0.05, 0.03, 0.018]) * rng.uniform(0.4, 1.0), wet=1.0, dry=0.7)
# poussière / neige projetée
add(burst(th + 0.02, 400, 3000, 0.5, 0.18, 2.0), wet=0.5, dry=1.0)

# --- chutes et rebonds sur la paroi
sizes = [1.0, 0.8, 0.7]
for g, sz in zip(grounds[:3], sizes):
    s = thump(g, 95, 38, 0.30, 0.85 * sz) + burst(g, 80, 900, 0.16, 0.9 * sz, 0.8) + burst(g, 1500, 6500, 0.04, 0.22 * sz, 0.3)
    s += modes(g, [187, 352, 611, 1040], [0.5, 0.4, 0.3, 0.22], [0.16 * sz, 0.12 * sz, 0.08 * sz, 0.05 * sz], 0.01)
    add(np.tanh(s) * 0.7, wet=0.6, dry=1.0)
    for k in range(10):
        tg = g + 0.05 + abs(rng.normal(0, 0.35))
        f = rng.uniform(2500, 8000)
        add(modes(tg, [f, f * 1.47], [0.04, 0.025], [0.04, 0.02]) * rng.uniform(0.3, 1.0), wet=1.0, dry=0.5)

# --- entrée dans les nuages : la roue arrachée, le grand silence qui s'ouvre
tc = T_CLOUD + 0.14
s = thump(tc, 70, 30, 0.9, 1.0) + burst(tc, 40, 500, 0.7, 0.8, 2.5) + burst(tc + 0.02, 1200, 6000, 0.05, 0.14, 0.3)
s += modes(tc, [141, 266, 531, 905], [1.3, 1.0, 0.8, 0.6], [0.20, 0.16, 0.10, 0.06], 0.01)
add(np.tanh(s) * 0.48, wet=0.9, dry=1.0)
for k in range(18):
    tg = tc + 0.03 + abs(rng.normal(0, 0.45))
    f = rng.uniform(3000, 9500)
    add(modes(tg, [f, f * 1.51], [0.05, 0.03], [0.04, 0.025]) * rng.uniform(0.3, 1.0), wet=1.0, dry=0.6)
# l'étouffement doux des nuages : souffle de neige qui retombe
cloud_puff = fft_filter(noise(), 120, 1200)
cloud_puff /= cloud_puff.std()
add(cloud_puff * sstep(T_CLOUD, T_CLOUD + 0.5, t) * np.exp(-np.clip(t - T_CLOUD, 0, None) / 1.6) * (t >= T_CLOUD) * 0.20, wet=0.4, dry=1.0)

# --- tic-tac du métal qui refroidit sous les nuages, de plus en plus rares
for tt_, a in [(25.35, 0.9), (26.05, 0.7), (26.95, 0.62), (28.00, 0.45), (29.15, 0.28)]:
    f = rng.uniform(900, 1500)
    add(modes(tt_, [f, f * 2.76, f * 5.4], [0.12, 0.07, 0.04], [0.045 * a, 0.02 * a, 0.01 * a]), wet=0.9, dry=0.7)

ir = reverb_ir()
wet = convolve(bus, ir)
ev_sig = bus_dry * 0.62 + wet * 0.38

# ------------------------------------------------------------------ acouphène + « monde étouffé » après le choc
tin_env = np.exp(-np.clip(t - th, 0, None) / 2.2) * (t >= th) * sstep(th, th + 0.06, t)
tin = (np.sin(2 * np.pi * 4310 * t) * 0.6 + np.sin(2 * np.pi * 6140 * t + 1.1) * 0.4) * tin_env * (1 + 0.15 * np.sin(2 * np.pi * 0.7 * t))
tin *= 0.016

# ------------------------------------------------------------------ nappe grave : tension de la chute puis la lumière
def pad(freqs, amps, det=0.0035):
    s = np.zeros(N)
    for f, a in zip(freqs, amps):
        for d in (-det, 0, det):
            s += a * np.sin(2 * np.pi * f * (1 + d) * t + rng.uniform(0, 6.28) + 0.4 * np.sin(2 * np.pi * (0.13 + rng.uniform(0, 0.1)) * t))
    return s / 3.0


drone_fall = pad([36.7, 55.0, 73.4, 110.0], [1.0, 0.55, 0.45, 0.22]) * sstep(th - 0.1, th + 1.4, t) * (1 - sstep(T_CLOUD - 0.3, T_CLOUD + 0.4, t))
drone_fall *= 0.15 * (0.7 + 0.3 * np.sin(2 * np.pi * 0.21 * t))
# lever de soleil : accord ouvert (ré - la - mi), le filtre s'ouvre lentement
rise = sstep(T_CLOUD + 2.0, 29.0, t) * (1 - sstep(28.9, 30.0, t) * 0.0)
dawn = pad([73.4, 110.0, 146.8, 220.0, 329.6, 440.0], [1.0, 0.8, 0.5, 0.40, 0.22, 0.12], 0.0045)
dawn = lowpass_var(dawn, 220 + 2600 * rise ** 1.4)
dawn *= (0.045 + 0.20 * rise) * sstep(T_CLOUD + 0.3, T_CLOUD + 3.5, t)
# souffle très bas sous les nuages
under = fft_filter(noise(), 40, 220)
under /= under.std()
under *= 0.05 * sstep(T_CLOUD, T_CLOUD + 1.5, t) * (1 - sstep(27.5, 29.8, t))
# bourdonnement électrique des phares qui s'éteignent
hum = np.sin(2 * np.pi * 100 * t + 6 * np.sin(2 * np.pi * 0.9 * t)) * 0.5 + np.sin(2 * np.pi * 200 * t) * 0.2
hum *= sstep(T_CLOUD + 0.1, T_CLOUD + 0.5, t) * (1 - sstep(T_CLOUD + 1.2, T_CLOUD + 5.0, t)) * 0.018

# ------------------------------------------------------------------ assemblage
def mono_to_st(x, p):
    # loi de panoramique à puissance constante
    a = (p + 1) * np.pi / 4
    return x * np.cos(a), x * np.sin(a)


# le monde est étouffé (filtre passe-bas) entre le choc et l'entrée dans les nuages
muff = sstep(th + 0.02, th + 0.45, t) * (1 - sstep(T_CLOUD - 0.2, T_CLOUD + 0.1, t))
fc_world = 16000 * (1 - muff) + 520 * muff
fc_world = np.clip(fc_world, 400, 16000)
wind_mix_L = lowpass_var(wind_L, fc_world)
wind_mix_R = lowpass_var(wind_R, fc_world)
mono_src = eng_sig + tire_sig + ice_sig + crk + air_sig
mono_f = lowpass_var(mono_src, fc_world)
evf = lowpass_var(ev_sig, np.where(t < th, 16000, np.clip(fc_world * 1.7, 700, 16000)))
L0, R0 = mono_to_st(mono_f, pan)
eL, eR = mono_to_st(evf, np.zeros(N))
tinL = tin
tinR = np.roll(tin, 37)
left = wind_mix_L + L0 + eL + 0.7 * drone_fall + dawn * 0.95 + under + hum + tinL
right = wind_mix_R + R0 + eR + 0.7 * np.roll(drone_fall, 23) + np.roll(dawn, 61) * 0.95 + np.roll(under, 90) + hum + tinR
# ouverture : fondu entrant du son, fondu sortant avec l'image
fade = sstep(0.0, 1.3, t) * (1 - sstep(28.6, 30.0, t)) ** 1.2
left *= fade
right *= fade
# limiteur doux + normalisation
peak = max(np.abs(left).max(), np.abs(right).max())
g = 0.89 / peak
left = np.tanh(left * g * 1.15) / np.tanh(1.15)
right = np.tanh(right * g * 1.15) / np.tanh(1.15)
st = np.stack([left, right], 1)
pcm = np.int16(np.clip(st, -1, 1) * 32000)
import wave
with wave.open(sys.argv[2], 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes(pcm.tobytes())
rms = np.sqrt((st ** 2).mean(0))
print('ok', sys.argv[2], 'peak', np.abs(st).max().round(3), 'rms', rms.round(4))
# profil par seconde (contrôle)
for s0 in range(0, 30, 2):
    seg = st[s0 * SR:(s0 + 2) * SR]
    print('%2d-%2ds rms %.4f' % (s0, s0 + 2, np.sqrt((seg ** 2).mean())))
