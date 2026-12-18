#!/bin/bash
# Rendu final des 900 images : quatre processus entrelacés (le rasteriseur logiciel n'occupe qu'un cœur par processus).
# Relançable : les images déjà présentes ne sont pas refaites.
cd "$(dirname "$0")/.."
OUT=${1:-out/frames}
mkdir -p "$OUT" out/logs
for k in 0 1 2 3; do
  node tools/render.mjs --frames "$k-899:4" --out "$OUT" --scale 1 --resume 1 --timeout 14000 > "out/logs/render_$k.log" 2>&1 &
done
wait
echo "images : $(ls "$OUT" | grep -c '^f_.*png$') / 900"
