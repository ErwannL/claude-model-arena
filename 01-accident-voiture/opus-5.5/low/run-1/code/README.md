# Biche — cinématique 3D procédurale (30 s)

Tout est généré par le code dans `scene.js` (three.js) : relief, route, forêt, voiture, biche,
neige, textures (dessinées sur canvas), trajectoire de l'accident (intégrée numériquement).
La bande-son est synthétisée par `sound.sh` (filtres ffmpeg, aucun échantillon).

- Aperçu temps réel : servir ce dossier (`npx serve .`) puis ouvrir `index.html`.
- Rendu : `npm install`, puis `node render.mjs` (images 1920x1080 dans `frames/`, via Chrome sans écran),
  puis `node render.mjs --encode` (assemble `../video.mp4` à 30 i/s, avec le son).
- Rendu partiel / parallèle : `node render.mjs --from 0 --to 450` et `--from 450 --to 900`.
- Images isolées : `node render.mjs --times 3,17.5 --out /tmp/test`.

Découpage : 1. la vallée (0–5,6 s) · 2. travelling latéral · 3. poursuite · 4. la biche sur la route ·
5. vue conducteur, coup de volant · 6. l'accident en plan large · 7. le silence · 8. la biche dans le phare.
