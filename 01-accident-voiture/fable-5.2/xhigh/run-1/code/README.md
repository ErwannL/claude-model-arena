# L'heure dorée

Cinématique 3D de 30 secondes — une voiture, un paysage, un accident — rendue dans le
navigateur (WebGL, three.js) et entièrement générée par le code : aucun modèle, aucune
texture, aucune image, aucun son récupéré ailleurs. Voir `INTENTION.md`.

## Voir la cinématique en temps réel

```
npm install
npm start            # puis ouvrir http://127.0.0.1:8080/
```

Espace : pause. Flèches : image par image. `?t=12` démarre à 12 s. L'aperçu en temps réel
calcule une seule sous-image par image (pas de flou de mouvement, pas de fondu enchaîné).

## Fabriquer `video.mp4` (1920×1080, 30 images/s)

```
npm run film         # = bash tools/make.sh
```

Il faut Chrome ou Chromium (variable `CHROME`, par défaut `/usr/bin/google-chrome`) et
ffmpeg. Le script enchaîne :

1. `tools/info.mjs --timeline` : la page donne la chronologie (coupes, instants de l'accident) ;
2. `tools/sound.mjs` : la bande-son est synthétisée à partir de cette chronologie (`out/sound.wav`) ;
3. `tools/render.mjs` : Chrome sans écran calcule les 900 images une à une (`out/frames/`) ;
4. ffmpeg assemble le tout en H.264 + AAC.

Chaque image est une fonction pure de son numéro (`renderFrame(i)`) : le rendu est
reprenable (`--skip`) et se répartit sur plusieurs processus (`WORKERS=4`). Compter environ
45 minutes sur 4 cœurs sans carte graphique (rendu logiciel SwiftShader).

## Comment c'est fait

| Fichier | Rôle |
| --- | --- |
| `src/terrain.js` | relief analytique, route (spline, talus), parcelles, maillages |
| `src/sky.js` | ciel, soleil, brume d'altitude partagée par tous les matériaux, lac, lumières |
| `src/flora.js` | cyprès, pins, haies, herbes, lavande, maisons, montgolfières, oiseaux, nuages |
| `src/car.js` | la voiture (carrosserie extrudée, tôle froissable, habitacle, conducteur) |
| `src/sim.js` | conduite puis simulation de corps rigide de la sortie de route |
| `src/props.js` | barrière en bois, chevrons, panneaux ; débris simulés |
| `src/fx.js` | poussière, pétales, éclats, traces de freinage (fonctions fermées du temps) |
| `src/stage.js` | assemble la scène ; `setWorld(T)` la pose à n'importe quel instant |
| `src/shots.js` | le découpage : sept plans, caméras, ralenti, fondu, titre |
| `src/post.js` | flou de mouvement par accumulation, halo, rayons, étalonnage, grain, titre tracé |
| `src/main.js` | point d'entrée : aperçu temps réel et rendu image par image |
| `tools/sound.mjs` | bande-son : vent, cigales, moteur, crissement, chocs, grillons, musique |
| `tools/simsearch.mjs`, `tools/simdump.mjs` | exploration des paramètres de l'accident |

Seules dépendances : three.js (copie dans `vendor/`) pour le rendu, puppeteer-core pour
piloter Chrome pendant la capture.
