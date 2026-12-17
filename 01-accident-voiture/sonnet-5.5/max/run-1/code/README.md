# CONTRE-JOUR — code source

Film de 30 s (1920×1080, 30 i/s) entièrement calculé : WebGL2 brut, aucune bibliothèque, aucun modèle, aucune texture, aucune image, aucun échantillon sonore.
Le film est une fonction pure du temps `t` : chaque image est rendue hors-ligne, une par une, dans Chrome sans GPU (SwiftShader).

## Organisation
- `index.html` + `src/*.js` — le film (ordre de chargement dans `index.html`)
  - `util, sdf, car, world` : maths, géométrie de la voiture par champs de distance, relief et route
  - `gl, shaders, shaders_car, atmo, terrain, carview, renderer` : rendu HDR, ciel à diffusion atmosphérique, terrain, ombres
  - `sim, playback` : simulation de l'accident (corps rigide, glissière plastique) et lecture des poses cuites (`out/sim.json`)
  - `rail, particles, post` : glissière déformable, poussière / étincelles / verre, post-traitement (bloom, traînées, grain, titre)
  - `film, shots, main` : horloge du récit, plans et caméras, point d'entrée
- `tools/` — outils : `devserver.mjs` (pilote Chrome headless), `bake.mjs` / `simrun.mjs` (simulation → `out/sim.json`), `audio.mjs` (bande-son), `render_par.sh`, planches-contact.
- `out/` — `sim.json` (poses à 120 Hz), `chosen_params.json` (paramètres retenus), `audio.wav`.

## Refaire le film
```
node tools/devserver.mjs                 # Chrome headless + API sur http://127.0.0.1:8765 (attendre « READY »)
curl "http://127.0.0.1:8765/api/capture?a=0&b=900&w=1920&h=1080"   # images brutes → /tmp/film_frames/fNNNNN.rgba (reprise possible)
node tools/audio.mjs                     # bande-son → out/audio.wav
cat /tmp/film_frames/f*.rgba | ffmpeg -f rawvideo -pix_fmt rgba -s 1920x1080 -r 30 -i - -i out/audio.wav \
  -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -c:a aac -b:a 192k -shortest video.mp4
```
Environnement : Node 22 + Playwright, Google Chrome (`--use-gl=angle --use-angle=swiftshader`), ffmpeg. Une image 1080p coûte 2,5 à 4 s sans GPU ; plusieurs serveurs (`PORT=8766 node tools/devserver.mjs`) peuvent rendre des plages différentes en parallèle.
Aperçu image fixe : `http://127.0.0.1:8765/api/frame?t=12.9&w=1280&h=720`.
