# Cinématique 1 : « La route de l'aube » (30 s)

Rendu WebGL2 entièrement généré par le code de ce dossier : aucun modèle, texture, image ou vidéo externe.

## Fichiers
- `index.html` + `cinematique.js` : la scène. Ouvrir `index.html` dans Chrome pour la voir en temps réel (`?t=12.5` fige une image à 12,5 s).
- `render.mjs` : rend les 900 images (1920x1080, 30 images/s) avec Chrome headless, via `puppeteer-core`.
- `INTENTION.md` : ce que j'ai voulu raconter.
- `video.mp4` : le résultat (H.264, 1920x1080, 30 images/s, 30 s).

## Reproduire
```
npm install
node render.mjs 0 900            # écrit frames/f_0000.png ... f_0899.png
ffmpeg -framerate 30 -i frames/f_%04d.png -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -r 30 -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart video.mp4
```
`render.mjs` pointe vers `/usr/bin/google-chrome` : à adapter à votre machine. Le rendu se fait en logiciel (SwiftShader), environ une seconde par image.
