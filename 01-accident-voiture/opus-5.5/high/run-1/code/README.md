# Le passage — code source

Cinématique de 30 s rendue dans le navigateur avec Three.js. Aucun modèle, texture, image ou son externe :
le relief, la route, les sapins, la voiture, le cerf, la neige et la bande-son sont générés par le code.

## Fichiers

- `src/index.html` : la page (canvas 1920x1080, titres en HTML).
- `src/film.js` : toute la scène et le découpage des 8 plans. `renderTime(t)` dessine l'image du temps `t` (en secondes), de façon déterministe.
- `render.mjs` : ouvre la page dans Chrome sans interface (Playwright) et enregistre les images.
- `audio.py` : synthèse de la bande-son (numpy et scipy), calée sur le même découpage.

## Refaire la vidéo

```sh
npm install                      # three
ln -s ../node_modules/three src/three
# images à 60 i/s (on peut lancer plusieurs plages en parallèle)
FPS=60 node render.mjs frames 0 1800 frames60
python3 audio.py audio.wav
# fusion de deux images à 60 i/s par image à 30 i/s : flou de mouvement d'obturateur à 180°
ffmpeg -framerate 60 -i frames60/f%04d.png -i audio.wav \
  -vf "tmix=frames=2,select='mod(n\,2)',setpts=N/30/TB" -r 30 \
  -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -c:a aac -b:a 192k -shortest video.mp4
```

Aperçu d'une image : `node render.mjs preview 22.4` (écrit `preview/t22.40.jpg`).
Brouillon rapide en demi-résolution : `SCALE=0.5 JPG=1 node render.mjs frames 0 900 draft`.

Chrome doit avoir WebGL ; sans carte graphique, les options `--use-angle=swiftshader --enable-unsafe-swiftshader`
de `render.mjs` font le rendu sur le processeur (environ 1,5 s par image en 1920x1080).
