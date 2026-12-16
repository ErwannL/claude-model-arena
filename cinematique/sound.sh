#!/bin/bash
# Bande-son synthétisée (aucun échantillon externe) : vent, moteur, crissement, chocs.
# Usage : ./sound.sh sortie.wav
OUT=${1:-sound.wav}
IMP='(gt(t,16.7)*exp(-(t-16.7)*6)+0.7*gt(t,17.42)*exp(-(t-17.42)*7)+0.55*gt(t,18.1)*exp(-(t-18.1)*7)+0.35*gt(t,18.7)*exp(-(t-18.7)*8))'
ffmpeg -loglevel error -y \
 -f lavfi -i "anoisesrc=color=brown:amplitude=0.5:duration=30:seed=3" \
 -f lavfi -i "aevalsrc='0.5*sin(2*PI*(46+6*sin(t*0.3))*t)+0.25*sin(2*PI*92*t+sin(t*40))+0.12*sin(2*PI*138*t)':d=30" \
 -f lavfi -i "anoisesrc=color=white:amplitude=0.4:duration=30:seed=5" \
 -f lavfi -i "anoisesrc=color=pink:amplitude=1:duration=30:seed=9" \
 -filter_complex "\
[0]lowpass=f=500,volume='0.9+0.4*sin(t*0.7)+0.2*sin(t*2.3)':eval=frame[wind];\
[1]lowpass=f=300,volume='0.35*(1-gt(t,16.7))*if(lt(t,5.6),0.25,if(lt(t,10),1,if(between(t,12.6,14.4),0.3,0.8)))':eval=frame[eng];\
[2]bandpass=f=2300:width_type=h:w=900,volume='1.2*between(t,15.45,16.75)*min(1,(t-15.45)*4)':eval=frame[scr];\
[3]lowpass=f=260,volume='4*${IMP}':eval=frame[imp];\
[wind][eng][scr][imp]amix=inputs=4:normalize=0,afade=t=in:d=1.5,afade=t=out:st=28.6:d=1.4,alimiter=limit=0.9[a]" \
 -map "[a]" -ar 48000 -ac 2 -t 30 "$OUT"
