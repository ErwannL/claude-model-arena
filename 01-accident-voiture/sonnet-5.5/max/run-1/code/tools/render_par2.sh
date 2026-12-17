#!/bin/bash
# usage: render_par2.sh PORT a1-b1 a2-b2 ...   — rend les plages [a,b[ par blocs de 15 ; recharge la page tous les 30 images (libère la mémoire)
PORT=$1; shift
n=0
for r in "$@"; do
  a=${r%-*}; b=${r#*-}; s=$a
  while [ $s -lt $b ]; do
    e=$(( s + 15 )); [ $e -gt $b ] && e=$b
    if [ $(( n % 2 )) -eq 0 ]; then curl -s -m 600 "http://127.0.0.1:${PORT}/api/reload" > /dev/null; fi
    curl -s -m 0 "http://127.0.0.1:${PORT}/api/capture?a=${s}&b=${e}&w=1920&h=1080" >> /tmp/par2_${PORT}.out; echo >> /tmp/par2_${PORT}.out
    n=$(( n + 1 )); s=$e
  done
done
echo DONE >> /tmp/par2_${PORT}.out
