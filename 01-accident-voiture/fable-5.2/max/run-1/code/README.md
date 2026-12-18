# Belvédère

Cinématique 3D de 30 secondes : une voiture, un paysage, un accident.
Tout est calculé par le code de ce dossier, l'image comme le son : aucun modèle, aucune texture, aucune image, aucun fichier audio, aucune bibliothèque.

## Contenu

| Fichier | Rôle |
| --- | --- |
| `video.mp4` | le film : 1920x1080, 30 images/s, 900 images, H.264 + AAC |
| `INTENTION.md` | ce que le film raconte et pourquoi |
| `index.html`, `src/main.js` | page de lecture en direct, et rendu image par image (`?render`) |
| `src/story.js` | le récit : chronologie des 11 plans, trajectoire de la voiture, cerf, conducteur, lumière, caméras, particules, traces |
| `src/world.js` | le paysage : route, relief, forêt, tous fonctions de (x, z) |
| `src/models.js`, `src/geom.js` | la voiture, le cerf, la silhouette, les sapins, les bagages, construits triangle par triangle |
| `src/renderer.js`, `src/shaders.js`, `src/gl.js` | le moteur WebGL2 et tout le GLSL |
| `src/math.js` | vecteurs, matrices, bruit, interpolation |
| `tools/render.mjs` | rendu hors-ligne : sert le dossier, lance Chrome sans interface, reçoit les PNG |
| `tools/render_all.sh` | rendu des 900 images en quatre processus (relançable) |
| `tools/sound.py` | la bande-son, synthétisée avec numpy (vent, moteur, chocs, neige, nappe et notes) |
| `tools/encode.sh` | assemblage de `video.mp4` avec ffmpeg |
| `tools/sheet.py`, `tools/pairs.py`, `tools/spectro.py`, `tools/info.mjs`, `tools/sky.mjs` | outils de contrôle : planches-contact, spectrogramme, repérages |

## Voir le film se calculer dans le navigateur

```
python3 -m http.server 8000        # dans ce dossier
```

puis ouvrir `http://localhost:8000/` dans un navigateur avec WebGL2 (extension `EXT_color_buffer_float`).
La lecture en direct tourne en demi-définition avec une seule sous-image : c'est un aperçu, sans flou de bougé.
Espace met en pause, les flèches avancent image par image. Paramètres : `?t=12` (seconde de départ), `?scale=1`, `?samples=4`.

## Refaire la vidéo

Il faut Node 18 ou plus, Google Chrome ou Chromium, ffmpeg, Python 3 avec numpy (et Pillow pour les outils de contrôle).

```
tools/render_all.sh out/frames          # 900 PNG ; variable CHROME=/chemin/vers/chrome si besoin
python3 tools/sound.py out/son.wav      # la bande-son
tools/encode.sh out/frames out/son.wav video.mp4
```

Une image seule ou une plage : `node tools/render.mjs --frames 600` ou `--frames 0-899:30 --scale 0.5 --out out/apercu`.
`tools/render.mjs` force le rasteriseur logiciel de Chrome (SwiftShader), parce que la machine de rendu n'avait pas de carte graphique : comptez alors environ 45 minutes sur quatre cœurs.

## Comment c'est fait

- Chaque image est une fonction pure de son numéro : pas de simulation à faire avancer, n'importe quelle image se calcule seule, et deux rendus donnent les mêmes pixels.
- Une image est la moyenne de 10 à 29 sous-images (environ 12 400 pour tout le film) réparties dans le temps d'obturation et sur le disque de l'objectif : c'est ce qui donne le flou de bougé et la profondeur de champ. Leur nombre s'adapte à la vitesse apparente de la caméra.
- Par sous-image : carte d'ombre des phares, scène HDR (relief en trois niveaux de détail, 60 000 sapins instanciés, objets éclairés, ciel), faisceaux volumétriques, 20 000 particules sans état (poudreuse, éclats, souffle), chute de neige, halos.
- Post-traitement : bloom, courbe ACES, étalonnage, léger grain, vignette, format 2,39:1, fondus.
- Le ralenti est écrit dans la chronologie : chaque plan a son propre rapport entre temps du film et temps du monde.
- La bande-son suit la même chronologie (les instants des chocs sont repris de `src/story.js`). Elle a été réglée sur des mesures et des spectrogrammes, sans écoute possible sur la machine de rendu.
