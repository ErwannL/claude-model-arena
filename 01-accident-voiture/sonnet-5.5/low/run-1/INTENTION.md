# VERGLAS — intention

Une citadine rouge roule vers la dernière lueur du jour sur une route de col enneigée. Un cerf entre dans la lumière des phares.
Je voulais raconter un accident sans méchant : personne n'est fautif, ni la bête qui traverse ni la conductrice qui évite.
Tout se joue en un instant, d'où le ralenti au moment du choc et le grand silence qui suit.
Le rouge est la seule couleur chaude d'un monde bleu et violet : il annonce le danger, puis il s'éteint.
La caméra descend du ciel vers la voiture, puis reste au ras de la route pour ne pas la quitter des yeux.
La chute est calculée par une vraie simulation (contacts avec le relief, rebonds, retournement), pas animée à la main.
La fin revient au cerf, à contre-jour : la nature continue, indifférente, et la vie reprend son chemin.
Tout est généré par le code (relief, forêt, voiture, cerf, ciel, neige) et le son est synthétisé ; seul three.js sert de moteur.
Rendu : `node tools/render.mjs`, `python3 tools/audio.py`, puis ffmpeg (voir README).
