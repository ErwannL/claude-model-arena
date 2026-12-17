# BOLIDE

Cinématique 3D de 30 secondes, rendue dans le navigateur avec three.js.
Tout est généré par le code : désert, route, poteaux, cactus, voiture, ciel étoilé, météore,
poussière, typographie du titre, et la bande son. Aucun modèle, texture, image, police ou son externe.

## Lancer

```sh
npm install
npm run serve                 # http://localhost:8080/src/index.html?play
```

- `?play` joue le film en temps réel (une image par rendu, donc lent sans carte graphique).
- `?frame=420&sub=8` affiche une seule image, avec 8 sous-images accumulées (flou de mouvement, anticrénelage, profondeur de champ).

## Rendre la vidéo

Il faut Node 18+, Chrome ou Chromium (chemin dans la variable `CHROME`, par défaut `/usr/bin/google-chrome`) et ffmpeg.

```sh
npm run audio                     # la bande son, build/audio.wav (48 kHz, stéréo), en quelques secondes
npm run frames -- 0 899           # les 900 images en PNG dans build/frames (reprend où il s'est arrêté)
npm run encode                    # video.mp4 : 1920x1080, 30 i/s, H.264 + AAC
```

Le rendu tourne sans GPU (SwiftShader) : environ 6 s par image avec 6 à 12 sous-images.
Chaque Chrome logiciel n'occupe qu'un cœur : on peut lancer plusieurs `frames` sur des plages différentes,
ou plusieurs `node tools/render.js queue 0 899 <départ>` qui se partagent les images restantes.

## Organisation

| Fichier | Rôle |
|---|---|
| `src/main.js` | scène, lumières, état de chaque image, rendu en trois passes, accumulation des sous-images |
| `src/timeline.js` | les 8 plans, leurs caméras, l'étalonnage, le ralenti (temps du film → temps de l'histoire) |
| `src/car/model.js` | la voiture : carrosserie extrudée par sections, habitacle, conducteur, feux |
| `src/car/sim.js` | simulation physique de la voiture (pneus, suspension, chocs, tonneaux) et le script du conducteur |
| `src/world/` | relief, route, végétation et poteaux, ciel, étoiles et brouillard |
| `src/fx/` | le météore et sa traînée, la poussière et la vapeur, les éclats, l'enjoliveur, les traces de pneus |
| `src/post/post.js` | flou lumineux, reflets anamorphiques, tonemapping, grain, titre |
| `src/title.js` | l'alphabet géométrique du titre, dessiné trait par trait |
| `tools/audio.js`, `tools/dsp.js` | la bande son : moteur V8 et effet Doppler, pneus, chocs, verre, enjoliveur, grillons, relais des feux de détresse, musique |
| `tools/render.js` | rendu image par image (puppeteer) et encodage ffmpeg |
| `tools/preview.js`, `tools/dbgframe.js`, `tools/profile.js` | outils de mise au point |
| `test/` | scripts qui ont servi à régler la route et la trajectoire de l'accident |

La simulation, la poussière, les chocs et les sons partent des mêmes événements :
un choc dans la simulation soulève du sable à l'image et fait un bruit au même instant.
