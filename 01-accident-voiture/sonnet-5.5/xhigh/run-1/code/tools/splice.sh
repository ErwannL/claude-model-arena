#!/bin/bash
# usage: splice.sh chunkStart frame   — remplace une image dans un segment (décodage sans perte puis ré-encodage)
set -e
cd "$(dirname "$0")/.."
S=$(printf "%03d" $1); F=$2; IDX=$((F-$1+1)); D=/tmp/splice_$S
rm -rf $D; mkdir -p $D
ffmpeg -y -loglevel error -i chunks/seg_$S.mp4 $D/%03d.png
cp fix/f$(printf "%05d" $F).png $D/$(printf "%03d" $IDX).png
ffmpeg -y -loglevel error -framerate 30 -i $D/%03d.png -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -c:v libx264 -preset medium -crf 12 -g 30 -bf 2 \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -x264-params aq-mode=3:aq-strength=0.9 $D/out.mp4
mv chunks/seg_$S.mp4 chunks/seg_$S.orig.mp4
mv $D/out.mp4 chunks/seg_$S.mp4
rm -rf $D; echo "spliced $S frame $F"
