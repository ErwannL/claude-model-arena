#!/bin/bash
# Fabrique video.mp4 de bout en bout : chronologie → bande-son → 900 images PNG → encodage.
#   bash tools/make.sh            (WORKERS=4 par défaut ; reprend là où il s'est arrêté)
set -e
cd "$(dirname "$0")/.."
WORKERS=${WORKERS:-4}
mkdir -p out
node tools/info.mjs --timeline out/timeline.json
node tools/sound.mjs out/timeline.json out/sound.wav
node tools/render.mjs --frames 0-899 --out out/frames --workers "$WORKERS" --skip
ffmpeg -y -v error -nostats -framerate 30 -i out/frames/f%04d.png -i out/sound.wav \
  -vf "scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p" \
  -c:v libx264 -preset slow -crf 18.5 -r 30 -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
  -c:a aac -b:a 256k -movflags +faststart -shortest video.mp4
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,nb_frames,duration -of csv=p=0 video.mp4
