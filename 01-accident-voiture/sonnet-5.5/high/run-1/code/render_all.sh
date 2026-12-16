#!/bin/bash
# usage: render_all.sh NWORKERS
N=${1:-3}
mkdir -p frames logs
per=$(( (900 + N - 1) / N ))
for ((k=0;k<N;k++)); do
  a=$((k*per)); b=$(( (k+1)*per )); [ $b -gt 900 ] && b=900
  nohup node render_worker.mjs $a $b frames > logs/w$k.log 2>&1 &
  echo "worker $k: $a-$b pid $!"
done
