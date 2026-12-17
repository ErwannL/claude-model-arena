#!/bin/bash
# usage: render_par.sh PORT LO HI [BLOCK]   — rend [LO,HI) par blocs décroissants (reprise automatique : les images déjà faites sont sautées)
PORT=$1; LO=$2; HI=$3; BLK=${4:-15}
a=$(( HI - BLK ))
while [ $a -gt $(( LO - BLK )) ]; do
  s=$a; [ $s -lt $LO ] && s=$LO
  e=$(( a + BLK )); [ $e -gt $HI ] && e=$HI
  curl -s -m 0 "http://127.0.0.1:${PORT}/api/capture?a=${s}&b=${e}&w=1920&h=1080" >> /tmp/par_${PORT}.out; echo >> /tmp/par_${PORT}.out
  a=$(( a - BLK ))
done
echo DONE >> /tmp/par_${PORT}.out
