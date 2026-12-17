#!/bin/bash
# planche-contact : tools/sheet.sh <dossier> <sortie.png> [colonnes] [largeur vignette]
dir=$1; out=$2; cols=${3:-3}; w=${4:-640}
n=$(ls "$dir"/*.png | wc -l); rows=$(( (n + cols - 1) / cols ))
ffmpeg -v error -y -pattern_type glob -i "$dir/*.png" -vf "scale=$w:-1,tile=${cols}x${rows}:padding=4" -frames:v 1 "$out"
