#!/bin/bash
# Assemble les 900 images et la bande-son en video.mp4 (H.264, 1920x1080, 30 images/s, BT.709).
# usage : tools/encode.sh [dossier des images] [son.wav] [sortie.mp4] [nombre d'images]
cd "$(dirname "$0")/.."
FRAMES=${1:-out/frames}; SON=${2:-out/son.wav}; OUT=${3:-video.mp4}; NB=${4:-900}
ffmpeg -hide_banner -loglevel warning -y -framerate 30 -start_number 0 -i "$FRAMES/f_%05d.png" -i "$SON" \
  -frames:v "$NB" -t "$(awk "BEGIN{printf \"%.6f\", $NB/30}")" \
  -vf "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p" \
  -c:v libx264 -preset slower -crf "${CRF:-18}" -profile:v high -level 4.1 -g 60 \
  -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv \
  -c:a aac -b:a 256k -ar 48000 -ac 2 -movflags +faststart "$OUT"
