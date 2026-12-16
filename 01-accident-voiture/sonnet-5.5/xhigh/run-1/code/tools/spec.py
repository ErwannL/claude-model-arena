import sys, wave, numpy as np
from PIL import Image
w=wave.open(sys.argv[1]); n=w.getnframes(); sr=w.getframerate(); x=np.frombuffer(w.readframes(n),dtype=np.int16).reshape(-1,2).mean(1)/32768
nfft=4096; hop=sr*30//1500; frames=[]
win=np.hanning(nfft)
for i in range(1500):
    s=i*hop; seg=x[s:s+nfft]
    if len(seg)<nfft: seg=np.pad(seg,(0,nfft-len(seg)))
    frames.append(np.abs(np.fft.rfft(seg*win)))
S=np.array(frames).T; f=np.fft.rfftfreq(nfft,1/sr)
H=420; fl=np.geomspace(30,16000,H)[::-1]
img=np.zeros((H,1500))
for k,fq in enumerate(fl): img[k]=S[np.argmin(abs(f-fq))]
db=20*np.log10(img+1e-6); db=np.clip((db+20)/70,0,1)
rgb=np.stack([db**1.5*255,db**1.0*200,np.clip(db*1.4,0,1)*255*(1-db*0.4)],-1).astype(np.uint8)
Image.fromarray(rgb).save(sys.argv[2])
# enveloppe
env=[np.sqrt((x[i*sr//10:(i+1)*sr//10]**2).mean()) for i in range(300)]
print(' '.join('%.0f:%.2f'%(i/10,e) for i,e in enumerate(env) if i%5==0))
