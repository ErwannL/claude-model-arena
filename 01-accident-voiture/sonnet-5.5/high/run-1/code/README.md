Rebuild: npm install three@0.187.0 ; node make_sim.mjs (sim.json) ; ./render_all.sh 3 (needs headless Chrome + playwright, SwiftShader flags in render_worker.mjs) ; node audio_events.mjs && python3 audio.py ; ffmpeg -framerate 30 -i frames/f%04d.png -i audio.wav ... video.mp4
Preview in a browser: node server.mjs then open index.html; window.film.frame(i) renders frame i (0..899).
