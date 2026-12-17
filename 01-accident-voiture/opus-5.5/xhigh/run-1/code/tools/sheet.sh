#!/bin/bash
# usage: sheet.sh out.png in1.png in2.png ... (2 colonnes, recadré 2.39:1)
out=$1; shift
n=$#; args=(); f=""; i=0
for p in "$@"; do args+=(-i "$p"); f+="[$i]crop=iw:ih*0.745:0:ih*0.1275,scale=640:-2[v$i];"; i=$((i+1)); done
if [ $((n % 2)) -eq 1 ]; then args+=(-i "$1"); f+="[$i]crop=iw:ih*0.745:0:ih*0.1275,scale=640:-2,drawbox=c=black:t=fill[v$i];"; i=$((i+1)); n=$((n+1)); fi
rows=""; r=0
for ((k=0;k<n;k+=2)); do f+="[v$k][v$((k+1))]hstack[r$r];"; rows+="[r$r]"; r=$((r+1)); done
f+="${rows}vstack=inputs=$r"
ffmpeg -loglevel error -y "${args[@]}" -filter_complex "$f" "$out"
