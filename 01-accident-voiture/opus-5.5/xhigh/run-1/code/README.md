# Feux de détresse — code source

Cinématique de 30 secondes rendue en 3D dans le navigateur (three.js / WebGL).
Tout est généré par le code : aucun modèle, texture, image, vidéo ou son externe.

## Voir le film en temps réel

```
npm install          # three (moteur 3D) et playwright-core (pour le rendu vidéo seulement)
node serve.mjs       # puis ouvrir http://127.0.0.1:8080 et cliquer (le son démarre)
```

Le dossier `web/` contient déjà three.js (dans `web/vendor/three`), il suffit de le servir en http.

## Rendre la vidéo

Il faut Google Chrome (ou Chromium) et ffmpeg.

```
node render.mjs      # → out/video.mp4, 1920x1080, 30 images/s, avec le son
```

Chaque image est calculée dans un Chrome sans écran (`CINE.capture(t)`), lue pixel par pixel et
envoyée à ffmpeg. Les passages rapides sont rendus en plusieurs sous-images (flou de mouvement).
Le rendu reprend là où il s'est arrêté. Variables utiles : `WORKERS=2`, `W=1920 H=1080`,
`CHROME=/chemin/vers/chrome`.

`node preview.mjs image.png 21.5` rend une image fixe à l'instant voulu (en secondes).

## Organisation

| Fichier | Rôle |
|---|---|
| `web/js/world.js` | route, relief du plateau, talus de l'accident, lac gelé, montagnes, poteaux, sapins |
| `web/js/sky.js` | voûte céleste, lune basse, étoiles, rideaux d'aurore boréale animés |
| `web/js/car.js` | la break rouge, son intérieur et la conductrice, construits en primitives |
| `web/js/sim.js` | simulation physique 2D du tonneau (contacts, frottements, neige) à 4 kHz |
| `web/js/timeline.js` | le découpage : trajectoire de la voiture, ralenti, instants clés |
| `web/js/director.js` | la mise en scène : caméras de chaque plan, lumières, dégâts, neige, vapeur |
| `web/js/fx.js` | particules (poudreuse, éclats de verre, neige au vent), traces, éclairage des particules |
| `web/js/materials.js` | asphalte et neige procéduraux (scintillement) |
| `web/js/post.js` | format 2.39:1, bloom, étalonnage, grain, titre |
| `web/js/audio.js` | bande-son (Web Audio hors ligne) : vent, moteur, musique, choc, clignotant |
| `web/js/app.js` | lecture temps réel ou capture image par image |
| `render.mjs` | rendu final et encodage |
