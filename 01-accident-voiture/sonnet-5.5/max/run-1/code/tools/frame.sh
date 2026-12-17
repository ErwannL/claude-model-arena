#!/bin/bash
# usage: frame.sh out.png "query"   ex: frame.sh /tmp/a.png "t=2.5&w=640&h=360"
curl -s -m 900 -o "$1" "http://127.0.0.1:8765/api/frame?$2"
if file "$1" | grep -q PNG; then echo "ok $1"; else head -c 2500 "$1"; echo; fi
