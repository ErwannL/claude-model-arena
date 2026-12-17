#!/bin/bash
# planches-contact par paquets : tools/sheetn.sh <dossier> <préfixe sortie> [par planche=6] [colonnes=3] [largeur=640]
dir=$1; pre=$2; per=${3:-6}; cols=${4:-3}; w=${5:-640}
files=($(ls "$dir"/*.png | sort)); n=${#files[@]}; i=0; k=0
tmp=$(mktemp -d)
while [ $i -lt $n ]; do
  rm -f $tmp/*.png; j=0
  while [ $j -lt $per ] && [ $((i+j)) -lt $n ]; do cp "${files[$((i+j))]}" $tmp/$(printf "%03d" $j).png; j=$((j+1)); done
  rows=$(( (j + cols - 1) / cols ))
  ffmpeg -v error -y -pattern_type glob -i "$tmp/*.png" -vf "scale=$w:-1,tile=${cols}x${rows}:padding=4" -frames:v 1 "${pre}_$k.jpg"
  i=$((i+per)); k=$((k+1))
done
rm -rf $tmp; ls ${pre}_*.jpg
