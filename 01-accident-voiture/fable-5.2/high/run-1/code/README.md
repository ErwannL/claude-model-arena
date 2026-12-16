# Le sapin — cinématique 3D de 30 secondes

Rendu WebGL dans le navigateur (three.js), entièrement procédural : aucun modèle, texture, image, vidéo ni son importé.
La seule dépendance est la bibliothèque three.js (copiée dans `vendor/`) et, pour la capture, puppeteer-core + Chrome + ffmpeg.

## Voir en direct
Servir le dossier (`npx http-server .` ou `python3 -m http.server`) puis ouvrir `index.html` : la cinématique tourne en boucle, en qualité d'aperçu.

## Refaire la vidéo
```
npm install
node render.mjs --out frames          # 900 images PNG 1920x1080, image par image (déterministe)
node audio.mjs audio.wav              # bande-son synthétisée
ffmpeg -framerate 30 -i frames/f%04d.png -i audio.wav -c:v libx264 -preset slow -crf 14 -pix_fmt yuv420p -c:a aac -b:a 256k -movflags +faststart video.mp4
```
`render.mjs` accepte `--frames 10,200,400`, `--from/--to`, `--w 960` (aperçu), `--sub N` (sous-images de flou de mouvement).

## Organisation
- `src/path.js` — la route et le relief (fonctions pures)
- `src/timeline.js` — chorégraphie : voiture, glissade, sapin, cerf, conducteur, feux
- `src/shots.js` — les dix plans (caméras)
- `src/world.js` — terrain, route, forêt, grand pin, ciel, lune, montagnes
- `src/car.js`, `src/actors.js` — la voiture, le cerf, le conducteur, le petit sapin
- `src/fx.js` — flocons, particules (poudreuse, vapeur, souffle, guirlande), traces
- `src/post.js` — flou de mouvement par accumulation, halo, flare, étalonnage, grain
- `src/main.js` — assemblage et boucle de rendu ; `audio.mjs` — le son
