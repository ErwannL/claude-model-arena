# Le col — cinématique 3D de 30 s

Tout est généré par le code : aucun modèle, texture, image, vidéo ni échantillon sonore importé.
Moteur WebGL2 maison (pas de bibliothèque), rendu dans Chrome ; son synthétisé avec numpy.

## Voir le film en direct (GPU conseillé)
Ouvrir `index.html?play=1&aw=1280&ah=582&ow=1280&oh=720` dans Chrome.
Espace = pause, ←/→ = ∓2 s, R = recommencer. `&n=3` ajoute le flou de mouvement par sous-images.
Sans `play`, la page charge le moteur et expose `renderFilmFrame(T, N, opts)` (T en secondes).

## Reproduire `video.mp4` (1920×1080, 30 i/s, 30 s)
    npm i puppeteer-core            # Chrome/Chromium installé, rendu logiciel SwiftShader possible
    node tools/run_all.js 3 60 900  # 900 images, 3 processus, segments chunks/seg_XXX.mp4 (x264)
    node tools/audio_export.js audio_events.json
    python3 tools/audio.py audio_events.json audio.wav
    printf "file '%s'\n" chunks/seg_*[0-9].mp4 > list.txt
    ffmpeg -f concat -safe 0 -i list.txt -i audio.wav -c:v copy -c:a aac -b:a 192k -movflags +faststart video.mp4
Image active 2,2:1 (1920×872) dans le cadre 16:9 ; chaque image cumule 4 à 6 sous-images (flou de bougé, anti-aliasing).

## Organisation
- `js/world.js` relief et route (analytiques) · `js/sim.js` simulation du glissement, du choc et de la chute
- `js/render.js`, `shaders*.js` rendu HDR : ombres, nuages, profondeur de champ, bloom, halos, grain
- `js/geom.js`, `objects.js` voiture et glissières procédurales · `js/particles.js` neige, étincelles, éclats
- `js/film.js` montage : temps (ralentis), 8 plans de caméra, lumière · `tools/` rendu, son, outils de mise au point
