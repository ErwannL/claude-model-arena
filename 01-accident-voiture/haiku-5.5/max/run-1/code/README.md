# Éboulement : cinématique 3D de 30 secondes

## Contenu

- `video.mp4` : la cinématique finale, 1920×1080, 30 images/s, 900 images (30 s).
- `INTENTION.md` : ce que je voulais raconter, et pourquoi.
- `index.html`, `src/`, `vendor/three/` : le code source.
  Tout ce qui est à l'écran est généré par le code : relief, route, falaise, voiture, rochers, personnage, oiseaux, poussière, fumée, ciel et lumière.
  Aucun modèle, texture, image ni vidéo n'est chargé. La seule dépendance vendue est la bibliothèque three.js 0.187.0 (licence MIT, `vendor/three/LICENSE`).

## Voir la scène dans le navigateur

Servir le dossier avec un petit serveur statique, puis ouvrir la page :

    python3 -m http.server 8000

Ouvrir http://localhost:8000. La cinématique se joue en temps réel. Un clic sur l'image la rejoue.
Il faut un navigateur récent avec WebGL 2 et une carte graphique correcte.

## Refaire le rendu vidéo

Prérequis : Node.js 18 ou plus récent, Google Chrome, ffmpeg avec libx264, et le paquet `playwright`.
Le script cherche Chrome dans `/usr/bin/google-chrome` (à modifier dans `render.cjs` si besoin).

    NODE_PATH=/chemin/vers/node_modules node render.cjs --out video.mp4

Options utiles :

- `--stills 6,14 --w 960 --h 540` : images fixes aux instants indiqués (en secondes).
- `--from 0 --to 120 --w 480 --h 270 --out apercu.mp4` : aperçu rapide d'une partie du film.
- `--crf 20` : qualité de l'encodage H.264 (plus bas = meilleure qualité, fichier plus gros).

## Organisation du code

- `src/world.js` : relief, route, falaise, gorge et couleurs, en fonctions pures de (x, z).
- `src/story.js` : chronologie, trajectoire de la voiture, rochers, ralenti.
- `src/physics.js` : simulation déterministe des contacts (voiture, rochers, sol), calculée au chargement.
- `src/props.js` : voiture, personnage, oiseaux, géométrie des rochers.
- `src/fx.js` : poussière, fumée et étincelles, calculées à partir du temps de l'histoire.
- `src/main.js` : scène, caméras, éclairage, post-traitement et lecture.
