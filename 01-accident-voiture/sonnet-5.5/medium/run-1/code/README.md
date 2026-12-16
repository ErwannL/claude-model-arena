# VERGLAS — cinématique 3D de 30 s (essai 1, Sonnet 5.5, effort low)

- `index.html` + `src/` : scène WebGL (three.js, vendorisé dans `vendor/`), tout est procédural. `?` sans `render` = lecture en direct.
- `tools/render.mjs <dossier> <première> <dernière>` : rend les images (Chrome headless, pas fixe de 1/30 s).
- `tools/audio.py` : synthétise la bande-son (`/tmp/audio.wav`).
- Assemblage : `ffmpeg -framerate 30 -i f%04d.jpg -i audio.wav -c:v libx264 -crf 22 -pix_fmt yuv420p -c:a aac video.mp4`
- Livrable : `video.mp4` (1920x1080, 30 i/s, 30 s) et `INTENTION.md`.
