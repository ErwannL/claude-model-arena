#!/bin/bash
# usage: still.sh out.png "query"   ex: still.sh /tmp/a.png "t=0&w=960&h=540&cam=...&agl=1"
curl -s -m 600 -o "$1" "http://127.0.0.1:8765/api/still?$2"
if file "$1" | grep -q PNG; then echo "ok $1"; else head -c 1500 "$1"; echo; fi
