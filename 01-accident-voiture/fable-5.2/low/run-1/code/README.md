# Le sapin — cinématique 3D de 30 secondes

Rendu 3D dans le navigateur (three.js), entièrement généré par le code : aucune texture, aucun modèle, aucun son importé.

- `main.js` : la scène, l'animation et la mise en scène (tout est fonction du temps).
- `render.mjs` : rendu hors-ligne image par image dans Chrome headless, puis encodage ffmpeg.
- `gen-audio.mjs` : bande-son synthétisée.
- `video.mp4` : le film, 1920x1080, 30 images/s. `INTENTION.md` : la note d'intention.

```
npm install
node render.mjs --serve     # regarder en direct dans le navigateur
node gen-audio.mjs && node render.mjs   # refaire video.mp4
```
