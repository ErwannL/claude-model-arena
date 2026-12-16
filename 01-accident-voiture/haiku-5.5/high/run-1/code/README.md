# Dernier virage

Cinématique 3D de 30 s, 1920x1080, 30 ips. Tout est calculé par `scene.js` (WebGL2) : aucun actif externe.

- `index.html` : page qui charge la scène.
- `scene.js` : terrain, route, arbres, voiture, physique de l'accident, fumée, caméra, post-traitement.
- `render.mjs` : rend les images une à une dans Chrome headless (`npm install`, puis `npm run render`).
- `npm run encode` : assemble les images en `video.mp4` (ffmpeg requis).
- `video.mp4` : le film final. `INTENTION.md` : ce que j'ai voulu raconter.
