# Source de « L'écart »

    npm install                 # three.js (et playwright si absent)
    node render.mjs 0 900       # 900 images PNG dans frames/
    node audio.mjs              # audio.wav
    ffmpeg -framerate 30 -i frames/%04d.png -i audio.wav -c:v libx264 -crf 15 -pix_fmt yuv420p -c:a aac -shortest video.mp4

Aperçu en direct : servir le dossier en HTTP et ouvrir `index.html?play`.
