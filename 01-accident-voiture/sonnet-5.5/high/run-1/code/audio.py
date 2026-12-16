import json, numpy as np, wave
SR=48000; DUR=30.0; N=int(SR*DUR)
E=json.load(open('audio_events.json'))
rng=np.random.default_rng(11)
t=np.arange(N)/SR
def lp(x,fc,order=2):
    # one-pole lowpass cascade, fc may be array (time varying) -> use block approx
    y=x.copy()
    for _ in range(order):
        if np.isscalar(fc):
            a=1-np.exp(-2*np.pi*fc/SR); out=np.empty_like(y); s=0.0
            # fast via scipy-less: use lfilter-like loop in numpy blocks
            out=_ema(y,a); y=out
        else:
            y=_ema_var(y,1-np.exp(-2*np.pi*fc/SR))
    return y
def _ema(x,a):
    # y[n]=y[n-1]+a(x[n]-y[n-1]) via FFT-free chunked IIR using cumulative trick
    n=len(x); y=np.empty(n); s=0.0
    # chunked vectorised: use exponential kernel convolution through reshape
    L=2048; k=(1-a)**np.arange(L)*a
    from numpy.fft import rfft,irfft
    m=n+L; nf=1<<(m-1).bit_length()
    return irfft(rfft(x,nf)*rfft(k,nf),nf)[:n]
def _ema_var(x,a):
    # time-varying: process in 1024 blocks with per-block coefficient
    y=np.empty(len(x)); s=0.0; B=512
    for i in range(0,len(x),B):
        ai=a[i]; seg=x[i:i+B]
        # recursive in-block via lfilter equivalent
        out=np.empty(len(seg))
        for j in range(len(seg)):
            s+=ai*(seg[j]-s); out[j]=s
        y[i:i+B]=out
    return y
def hp(x,fc): return x-lp(x,fc,1)
def bp(x,f1,f2): return lp(x,f2,2)-lp(x,f1,2)
def env_interp(pts):
    xs=[p[0] for p in pts]; ys=[p[1] for p in pts]; return np.interp(t,xs,ys)
def noise(): return rng.standard_normal(N)
def smooth(x,fc=20): return lp(x,fc,1)
def place(sig,t0,gain=1.0,out=None):
    i=int(t0*SR); n=min(len(sig),len(out)-i)
    if n>0: out[i:i+n]+=sig[:n]*gain
def ex(tt,tau): return np.exp(-tt/tau)
def thud(dur,f0,f1,tau):
    tt=np.arange(int(dur*SR))/SR; f=f1+(f0-f1)*np.exp(-tt*20)
    ph=2*np.pi*np.cumsum(f)/SR; return np.sin(ph)*ex(tt,tau)
def noise_burst(dur,tau,f1,f2):
    tt=np.arange(int(dur*SR))/SR; n=rng.standard_normal(len(tt))
    n=lp(n,f2,2); n=n-lp(n,f1,1); return n*ex(tt,tau)
def metal(dur,base,tau,nparts=9):
    tt=np.arange(int(dur*SR))/SR; s=np.zeros(len(tt))
    for k in range(nparts):
        f=base*(1+rng.random()*5.5); s+=np.sin(2*np.pi*f*tt+rng.random()*6)*ex(tt,tau*(0.3+rng.random()))*rng.random()
    return s/nparts*2
def glass(dur):
    tt=np.arange(int(dur*SR))/SR; s=np.zeros(len(tt))
    for _ in range(40):
        t0=rng.random()*dur*0.7; f=2500+rng.random()*5500
        m=tt>t0; s[m]+=np.sin(2*np.pi*f*(tt[m]-t0))*ex(tt[m]-t0,0.01+rng.random()*0.03)*rng.random()
    return s/6

L=np.zeros(N); R=np.zeros(N)
def addst(sig,pan=0.0,gain=1.0,t0=0):
    # pan -1..1
    l=np.sqrt((1-pan)/2); r=np.sqrt((1+pan)/2)
    place(sig,t0,gain*l,L); place(sig,t0,gain*r,R)

# ---------- ambience: night wind + crickets, dawn wind + birds
# wind: filtered noise with slow modulation
w=noise(); wind=bp(w,150,900)
mod=1+0.5*smooth(noise(),0.4)*8
wind=wind*np.clip(mod,0.3,2)
wind_amp=env_interp([(0,0.5),(4,0.35),(10,0.25),(12.9,0.18),(13.5,0.05),(22,0.2),(23.3,0.1),(23.7,0.25),(30,0.35)])
wind2=bp(noise(),80,350)*np.clip(1+smooth(noise(),0.3)*6,0.3,2)
wl=(wind*0.9+wind2*1.2)*wind_amp*1.0
wr=(bp(noise(),150,900)*np.clip(1+smooth(noise(),0.4)*8,0.3,2)*0.9+bp(noise(),80,350)*1.2)*wind_amp*1.0
L+=wl; R+=wr
# crickets (night 0..13, 17.5..23.3): amplitude-pulsed 4.6k tone
cr=np.zeros(N)
for f0,rate,ph in [(4300,13,0),(4800,17,1.3),(5200,11,2.1)]:
    tone=np.sin(2*np.pi*f0*t+4*np.sin(2*np.pi*rate*0.05*t))
    pul=(np.sin(2*np.pi*rate*t+ph)>0.6).astype(float); pul=lp(pul,300,1)
    cr+=tone*pul*(0.5+0.5*np.sin(2*np.pi*0.13*t+ph*3))
cr_env=env_interp([(0,0.0),(0.5,0.05),(9,0.04),(12.0,0.0),(13.2,0),(21.5,0.02),(22.5,0.03),(23.2,0.0),(23.5,0),(30,0)])
L+=cr*cr_env*0.55; R+=np.roll(cr,977)*cr_env*0.55

def rep(n,x): print(n, [round(float(np.sqrt((x[int(a*SR):int(b*SR)]**2).mean())),4) for a,b in [(1,3),(6,8),(11,12.5),(17,19),(24,26)]])
rep('wind',L)
# ---------- car engine + road
spd=np.array(E['speed'])  # per frame
sp=np.interp(t,np.arange(900)/30.0,spd)
# distance of the car from "listener": approx by shots
vol=env_interp([(0,0.0),(1.5,0.03),(3.5,0.14),(4.7,0.3),(5.45,0.9),(5.9,0.5),(6.55,0.6),(8.5,0.8),(10.6,0.7),(12.9,0.65),
                (13.4,0.55),(15.0,0.25),(16.2,0.18),(18.0,0.1),(19.4,0.07),(21.0,0.0),(30,0)])
# engine rpm: in film time follows speed + load
rpm=np.clip(38+sp*4.8,40,150)  # Hz fundamental of 4-cyl firing
# doppler for pass at 5.45s
dop=1+0.0
tt5=t-5.45
dop=1-0.12*np.tanh(tt5*2.5)
base=rpm*dop*np.where(t<12.95,1,np.where(t<13.5,1.35,np.maximum(0.5,1-(t-13.5)*0.2)))
phase=2*np.pi*np.cumsum(base)/SR
eng=np.zeros(N)
for h,a in [(1,1),(2,0.7),(3,0.5),(4,0.35),(6,0.22),(8,0.12)]:
    eng+=a*np.sin(h*phase+0.7*h)
eng+=0.6*np.sign(np.sin(phase*0.5))*0.15
eng=lp(eng,1200,2)
eng*=1+0.08*np.sin(2*np.pi*(base*0.5)*0.001*t+base*0.0)
road_n=bp(noise(),200,2500)*np.clip(sp/20,0,1)
eng_sig=(eng*0.8+road_n*0.5)*vol
eng_sig*=np.where(t<21.0,1,0)
# muffle in slow-mo windows
slow=env_interp([(0,0),(13.3,0),(13.6,1),(13.9,1),(14.5,0),(16.0,0),(16.2,1),(17.6,1),(18.4,0),(19.0,0),(19.35,1),(20.2,1),(21,0)])
# car stays centered, doppler pan sweep
pan=np.clip(np.tanh((t-5.45)*1.4),-1,1)*0.8*(t<6.5)
eng_l=eng_sig*np.sqrt((1-pan)/2); eng_r=eng_sig*np.sqrt((1+pan)/2)
L+=eng_l*0.22; R+=eng_r*0.22

# ---------- tension drone & music
def pad(freqs,env,detune=0.003):
    s=np.zeros(N)
    for f in freqs:
        for d in (-detune,0,detune):
            s+=np.sin(2*np.pi*f*(1+d)*t+rng.random()*6)
    s=lp(s,1800,2)
    return s*env/ (len(freqs)*3)
# night drone: A1/E2/A2 rising tension
tens=env_interp([(0,0),(2,0.0),(4,0.12),(8,0.18),(10.6,0.3),(12.5,0.55),(12.95,0.7),(13.4,0.25),(14,0.0),(30,0)])
drone=pad([55,82.4,110,116.5],tens)  # minor second tension
L+=drone*1.2; R+=np.roll(drone,333)*1.2
# riser (shepard-ish noise sweep) before the swerve
riser_env=env_interp([(0,0),(10.5,0),(12.9,0.5),(13.0,0.0),(30,0)])
sweep=bp(noise(),300,300+2500*(1)) # static band
sweepf=np.cumsum(env_interp([(0,300),(12.9,2400),(30,2400)]))/SR
riser=np.sin(2*np.pi*(sweepf*0.5))*0.0
rs=lp(noise(),np.clip(env_interp([(0,200),(10.6,200),(12.9,4000),(30,4000)]),100,9000),1) if False else None
rn=noise(); rn=bp(rn,400,3000)*riser_env*0.6
L+=rn*0.5; R+=np.roll(rn,501)*0.5
# heartbeat in deer shot
hb=np.zeros(N)
for k in range(0,40):
    tb=10.8+k*0.62*(1-0.015*k)
    if tb>12.9: break
    for off,g in [(0,1),(0.19,0.7)]:
        d=thud(0.35,70,42,0.07)*g*(0.5+0.5*(tb-10.8)/2.1); place(d,tb+off,0.55,hb)
L+=hb*0.55; R+=hb*0.55

# ---------- swerve: tyre squeal, brake
sq_env=env_interp([(0,0),(12.9,0),(13.0,0.8),(13.5,1.0),(13.9,0.5),(14.4,0.0),(30,0)])
sqf=1700+500*np.sin(2*np.pi*t*3.1)+300*smooth(noise(),4)*6
sq=np.sin(2*np.pi*np.cumsum(sqf)/SR)+0.4*np.sin(2*np.pi*np.cumsum(sqf*1.5)/SR)
sq=(sq*0.6+bp(noise(),1200,3500)*0.8)*sq_env
L+=sq*0.12; R+=sq*0.12
# horn? short car horn at 12.95
hn=np.zeros(N); 
hseg=(np.sin(2*np.pi*392*t)+np.sin(2*np.pi*494*t)+0.4*np.sin(2*np.pi*784*t))*((t>12.92)&(t<13.35))*np.minimum(1,(t-12.92)*80)*np.minimum(1,(13.35-t)*60)
hseg=lp(hseg,2500,1)
L+=hseg*0.07*0+hseg*0.0; # (no horn: the driver never gets to)

# ---------- impacts
def impact(tf,fn,kind):
    g=min(1.0,fn/130000)
    snd=np.zeros(int(2.5*SR))
    snd[:]+=0
    th=thud(1.2,95,38,0.22)*1.4; snd[:len(th)]+=th*g
    cr=noise_burst(0.5,0.08,150,4500); snd[:len(cr)]+=cr*0.9*g
    mt=metal(1.5,260+rng.random()*300,0.35); snd[:len(mt)]+=mt*0.8*g
    if kind=='glass': gl=glass(0.9); snd[:len(gl)]+=gl*0.8
    addst(snd,pan=rng.uniform(-0.3,0.3),gain=0.9,t0=tf-0.01)
# rail hits: metallic scrape + twang
for tr in E['rail']:
    snd=np.zeros(int(3*SR)); m=metal(2.5,180,0.9,12); snd[:len(m)]+=m*1.1
    c=noise_burst(0.4,0.06,300,6000); snd[:len(c)]+=c*1.2
    th=thud(0.9,80,45,0.15); snd[:len(th)]+=th*1.0
    addst(snd,gain=1.0,t0=tr-0.01)
# scrape along rail
sc_env=env_interp([(0,0),(13.45,0),(13.5,0.7),(13.8,0.5),(14.1,0),(30,0)])
scr=bp(noise(),700,4200)*sc_env*(1+0.6*np.sin(2*np.pi*55*t))
L+=scr*0.4; R+=scr*0.4
for i,im in enumerate(E['impacts']): impact(im['t'],im['fn'],'glass' if i in (0,2) else 'none')
# wheel off: clank
snd=metal(1.2,520,0.4,7)*1.0; addst(snd,pan=0.3,gain=0.7,t0=E['wheelOff']+0.05)
# small dents
for d in E['dents'][4:]:
    if d['t']>21.0 and d['fn']<60000:
        s=metal(0.5,300+rng.random()*300,0.12,6); nb=noise_burst(0.2,0.04,200,3000)*0.4; s[:len(nb)]+=nb
        addst(s,pan=rng.uniform(-0.5,0.5),gain=0.35*d['fn']/50000,t0=d['t'])
# rolling/sliding noise during tumble (grass+body)
roll_env=env_interp([(0,0),(14.5,0),(15.0,0.2),(16.1,0.4),(17.0,0.55),(18.6,0.5),(19.4,0.7),(20.4,0.4),(21.2,0.3),(22.2,0.0),(30,0)])*np.clip(sp/10,0,1.2)
roll=bp(noise(),90,1200)*roll_env
L+=roll*0.8; R+=roll*0.8
# debris tinkle sparse
for tk in rng.uniform(16,23,26):
    f=rng.uniform(1500,4500); tt=np.arange(int(0.3*SR))/SR
    addst(np.sin(2*np.pi*f*tt)*ex(tt,0.05)*rng.uniform(.05,.15),pan=rng.uniform(-.7,.7),t0=tk)

# ---------- slow-mo sub drop (pressure) & low-pass on everything (applied later)
sub=np.sin(2*np.pi*np.cumsum(env_interp([(0,40),(13.4,40),(13.6,32),(16.2,32),(30,32)]))/SR)
sub_env=env_interp([(0,0),(13.4,0),(13.6,0.4),(14.8,0.15),(16.1,0.35),(17.8,0.2),(19.3,0.4),(21.2,0.1),(22.4,0),(30,0)])
L+=sub*sub_env*0.9; R+=sub*sub_env*0.9

# ---------- post-crash: ticking, hiss, creak
tick_env=env_interp([(0,0),(21.8,0),(22.2,1),(23.3,1),(23.4,0),(30,0)])
tk=np.zeros(N)
for k in range(60):
    tb=21.8+k*0.77*(1+0.003*k)
    if tb>23.3: break
    d=noise_burst(0.04,0.01,1500,6000)*0.7; place(d,tb,0.3,tk)
L+=tk; R+=np.roll(tk,200)
hiss=bp(noise(),2500,8500)*env_interp([(0,0),(21.0,0),(21.4,0.12),(23.0,0.08),(23.4,0),(30,0)])
L+=hiss*0.6; R+=np.roll(hiss,40)*0.6
# metal creak
cree=np.sin(2*np.pi*np.cumsum(180+40*smooth(noise(),1.5)*5)/SR)*np.clip(smooth(noise(),1)*6,0,1)*env_interp([(0,0),(22.0,0),(22.4,0.2),(23.3,0.1),(23.4,0),(30,0)])
L+=cree*0.25; R+=np.roll(cree,90)*0.25

# ---------- music: piano-ish notes with long reverb (dawn + a few at night)
def note(freq,dur=5.0,vel=1.0):
    n=int(dur*SR); tt=np.arange(n)/SR; s=np.zeros(n)
    for h in range(1,9):
        amp=1/h**1.3; det=1+0.0004*h*h
        s+=amp*np.sin(2*np.pi*freq*h*det*tt)*np.exp(-tt*(1.2+0.9*h))
    a=np.minimum(1,tt*400)
    return s*a*vel*0.9
hz=lambda m:440*2**((m-69)/12)
mus=np.zeros(N)
# dawn theme (A minor -> resolves to major): notes (midi, time)
theme=[(57,23.75),(64,24.55),(69,25.05),(72,25.9),(71,26.7),(64,27.3),(67,27.9),(76,28.6)]
for m,tm in theme: place(note(hz(m),6.0,0.8),tm,0.5,mus)
for m in (45,52): place(note(hz(m),8.0,1.0),23.7,0.4,mus)
for m,tm in [(81,29.0),(79,29.4)]: place(note(hz(m),6.0,0.5),tm,0.35,mus)
# a faint low note during night intro and aftermath
place(note(hz(45),9.0,1.0),0.5,0.45,mus)
place(note(hz(57),7.0,0.7),6.8,0.3,mus)
place(note(hz(40),9.0,1.0),21.7,0.5,mus)
place(note(hz(52),9.0,0.7),22.4,0.35,mus)
# dawn pad (A major add9 opening)
dpad=pad([110,164.8,220,277.2,329.6],env_interp([(0,0),(23.5,0),(25.5,0.25),(28.5,0.35),(29.5,0.2),(30,0)]),0.002)
# sustained night pad small
npad=pad([55,82.4,98],env_interp([(0,0),(0.5,0.15),(4.5,0.15),(12,0.1),(13,0),(30,0)]),0.004)
L+=dpad*1.3+npad*1.1; R+=np.roll(dpad,521)*1.3+np.roll(npad,433)*1.1

# ---------- birds at dawn
def bird(f0,f1,dur):
    n=int(dur*SR); tt=np.arange(n)/SR; f=f0+(f1-f0)*(tt/dur)**0.7; ph=2*np.pi*np.cumsum(f)/SR
    return np.sin(ph)*np.sin(np.pi*tt/dur)**1.5
birds_env=env_interp([(0,0),(23.7,0),(24.6,1),(29.0,1),(30,0.7)])
bsig=np.zeros(N)
for _ in range(34):
    tb=rng.uniform(24.0,29.8); base=rng.uniform(2600,4300); k=rng.integers(2,6)
    for j in range(k):
        d=rng.uniform(0.05,0.13); b=bird(base*(1+0.12*j*rng.choice([-1,1])), base*rng.uniform(0.8,1.3),d)
        place(b*rng.uniform(.4,1),tb+j*0.12,0.05,bsig)
# stereo: mix
bl=bsig*0.8; br=np.roll(bsig,1300)*0.8
L+=bl; R+=br
# deer hooves soft on tarmac (dawn walk 27.6..29)
hv=np.zeros(N)
for k in range(8):
    tb=27.7+k*0.38
    place(thud(0.15,300,150,0.025)*0.5,tb,0.35,hv); place(noise_burst(0.05,0.01,800,3500)*0.3,tb,0.35,hv)
L+=hv*0.8; R+=hv*0.8
# deer breath snort ~26.9
sn=bp(noise(),200,1400)*np.exp(-((t-27.0)**2)/(2*0.12**2))*0.6
L+=sn*0.3; R+=sn*0.3
# deer-at-road: footfalls (shot E)
for tb in [9.9,10.4]:
    pass

# ---------- reverb (convolution) on a send: stronger on music and impacts
def reverb_ir(dur=3.2,seed=3):
    r=np.random.default_rng(seed); n=int(dur*SR); tt=np.arange(n)/SR
    ir=r.standard_normal(n)*np.exp(-tt*2.1)
    ir=lp(ir,5000,1)  # darker tail
    ir[:int(0.012*SR)]*=0
    return ir/np.sqrt((ir**2).sum())
from numpy.fft import rfft,irfft
def conv(x,ir):
    n=len(x)+len(ir); nf=1<<(n-1).bit_length()
    return irfft(rfft(x,nf)*rfft(ir,nf),nf)[:len(x)]
sendL=mus*1.0+ (L-0)*0.0
rev_mus_L=conv(mus,reverb_ir(5.0,3)); rev_mus_R=conv(mus,reverb_ir(5.0,4))
L+=mus*0.25+rev_mus_L*0.35; R+=mus*0.25+rev_mus_R*0.35
# light room reverb for the whole sound (impacts) - small send
acc_L=L.copy(); acc_R=R.copy()
rv_L=conv(acc_L,reverb_ir(1.6,5)); rv_R=conv(acc_R,reverb_ir(1.6,6))
L=L+rv_L*0.08; R=R+rv_R*0.08

rep('preRev',L)
# ---------- global slow-mo muffling (time-varying low-pass via crossfade between dry and filtered)
mid_L=lp(L,900,2); mid_R=lp(R,900,2)
L=L*(1-slow*0.85)+mid_L*slow*0.85; R=R*(1-slow*0.85)+mid_R*slow*0.85

# ---------- master: black gap silence, fades, normalize
master=env_interp([(0,0),(0.4,1),(23.0,1),(23.3,0.12),(23.7,0.12),(24.0,1),(29.0,1),(30,0)])
# duck world sound in black gap
L*=master; R*=master
pk=max(np.abs(L).max(),np.abs(R).max())
# soft limiter
def soft(x,k=1.0): return np.tanh(x*k)
g=0.9/ pk
L=soft(L*g*1.6)/np.tanh(1.6)*0.9; R=soft(R*g*1.6)/np.tanh(1.6)*0.9
# remove DC
L-=L.mean(); R-=R.mean()
out=np.stack([L,R],1)
out=(np.clip(out,-1,1)*32767).astype('<i2')
with wave.open('audio.wav','wb') as wf:
    wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(SR); wf.writeframes(out.tobytes())
print('ok',pk, np.abs(out).max())
