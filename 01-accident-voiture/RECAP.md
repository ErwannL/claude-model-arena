# 01 – Accident de voiture : récapitulatif

Prompt : [PROMPT.md](PROMPT.md). Mesures tirées de chaque `metrics.json` (null = indisponible). Heures en UTC.
Durée = de l'envoi du prompt au dernier message du participant, hors attente des réponses d'Erwann et hors temps du dépôt dans le repo.
Tokens = entrée + sortie + lecture et écriture de cache, pris sur la fiche de session (low à xhigh) ou sur le dernier événement de fin du film (max) ; le détail est dans metrics.json.
Le temps et l'équivalent API restent hors de la note.

## Runs

| Modèle | Effort | Essai | Statut | Durée (s) | Lignes de code | Moteur | Vidéo (ffprobe) | Tokens | Équivalent API (USD) | Lien | Impact /30 | Mise en scène /25 | Qualité visuelle /20 | Crédibilité /15 | Originalité /10 | Total /100 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Haiku 5.5 | low | 1 | ok | 1065 | 556 | WebGL pur | 30,0 s · 1920x1080 · 30 i/s | 3 650 272 | 0,44 | [video.mp4](haiku-5.5/low/run-1/video.mp4) | | | | | | |
| Sonnet 5.5 | low | 1 | ok | 1995 | 971 | WebGL pur | 30,0 s · 1920x1080 · 30 i/s | 5 737 581 | 2,58 | [video.mp4](sonnet-5.5/low/run-1/video.mp4) ² | | | | | | |
| Opus 5.5 | low | 1 | ok | 442 | 511 | three.js | 30,0 s · 1920x1080 · 30 i/s | 1 212 160 | 1,18 | [video.mp4](opus-5.5/low/run-1/video.mp4) | | | | | | |
| Fable 5.2 | low | 1 | ok | 934 | 514 | three.js | 30,0 s · 1920x1080 · 30 i/s | 1 609 375 | 4,18 | [video.mp4](fable-5.2/low/run-1/video.mp4) | | | | | | |
| Haiku 5.5 | medium | 1 | ok | 853 | 646 | WebGL pur | 30,0 s · 1920x1080 · 30 i/s | 6 400 562 | 0,58 | [video.mp4](haiku-5.5/medium/run-1/video.mp4) | | | | | | |
| Sonnet 5.5 | medium | 1 | ok | 1132 | 782 | three.js | 30,0 s · 1920x1080 · 30 i/s | 5 243 311 | 2,02 | [video.mp4](sonnet-5.5/medium/run-1/video.mp4) | | | | | | |
| Opus 5.5 | medium | 1 | ok | 1802 | 1062 | three.js | 30,0 s · 1920x1080 · 30 i/s | 5 331 271 | 3,27 | [video.mp4](opus-5.5/medium/run-1/video.mp4) | | | | | | |
| Fable 5.2 | medium | 1 | ok | 1097 | 683 | three.js | 30,0 s · 1920x1080 · 30 i/s | 1 376 560 | 4,14 | [video.mp4](fable-5.2/medium/run-1/video.mp4) | | | | | | |
| Haiku 5.5 | high | 1 | ok | 899 | 1016 | WebGL pur | 30,0 s · 1920x1080 · 30 i/s | 4 897 323 | 0,53 | [video.mp4](haiku-5.5/high/run-1/video.mp4) | | | | | | |
| Sonnet 5.5 | high | 1 | ok | 3415 | 2502 | three.js | 30,0 s · 1920x1080 · 30 i/s | 32 093 281 | 7,45 | [video.mp4](sonnet-5.5/high/run-1/video.mp4) ³ | | | | | | |
| Opus 5.5 | high | 1 | ok | 4545 | 1868 | three.js | 30,0 s · 1920x1080 · 30 i/s | 16 681 923 | 8,75 | [video.mp4](opus-5.5/high/run-1/video.mp4) | | | | | | |
| Fable 5.2 | high | 1 | ok | 3917 | 1812 | three.js | 30,0 s · 1920x1080 · 30 i/s | 15 334 495 | 16,15 | [video.mp4](fable-5.2/high/run-1/video.mp4) | | | | | | |
| Haiku 5.5 | xhigh | 1 | ok | 2452 brute ⁴ | 1374 | WebGL pur | 30,0 s · 1920x1080 · 30 i/s | 16 728 432 | 1,35 | [video.mp4](haiku-5.5/xhigh/run-1/video.mp4) | | | | | | |
| Sonnet 5.5 | xhigh | 1 | ok | 5364 brute ⁴ | 2581 | WebGL pur | 30,0 s · 1920x1080 · 30 i/s | 36 676 174 | 9,87 | [video.mp4](sonnet-5.5/xhigh/run-1/video.mp4) ⁶ ⁷ | | | | | | |
| Opus 5.5 | xhigh | 1 | ok | 5750 brute ⁴ | 2860 | three.js | 30,0 s · 1920x1080 · 30 i/s | 36 536 954 | 17,80 | [video.mp4](opus-5.5/xhigh/run-1/video.mp4) ⁵ ⁶ ⁷ | | | | | | |
| Fable 5.2 | xhigh | 1 | ok | 6526 brute ⁴ | 3024 | three.js | 30,0 s · 1920x1080 · 30 i/s | 38 699 067 | 36,29 | [video.mp4](fable-5.2/xhigh/run-1/video.mp4) ⁷ | | | | | | |
| Haiku 5.5 | max | 1 | ok | 4609 | 2012 | three.js | 30,0 s · 1920x1080 · 30 i/s | 34 366 278 | 3,12 | [video.mp4](haiku-5.5/max/run-1/video.mp4) ⁷ ⁸ | | | | | | |
| Sonnet 5.5 | max | 1 | ok | 8510 | 4299 | WebGL pur | 30,0 s · 1920x1080 · 30 i/s | 68 363 090 | 19,42 | [video.mp4](sonnet-5.5/max/run-1/video.mp4) ⁷ | | | | | | |
| Opus 5.5 | max | 1 | ok | 8308 | 4562 | three.js | 30,0 s · 1920x1080 · 30 i/s | 60 205 608 | 30,23 | [video.mp4](opus-5.5/max/run-1/video.mp4) ⁷ | | | | | | |
| Fable 5.2 | max | 1 | ok | 11554 ⁹ | 3871 | WebGL pur | 30,0 s · 1920x1080 · 30 i/s | 60 932 116 | 60,13 | [video.mp4](fable-5.2/max/run-1/video.mp4) ⁷ | | | | | | |

² Run refait : le premier Sonnet 5.5 low run-1 avait consulté le dossier partagé du projet.

³ Pendant ce run, la mémoire du projet contenait une note technique de rendu d'un autre run (Fable 5.2 high), probablement vue par le participant après la compaction de son contexte (voir metrics.json).

Les runs medium run-1 avaient accès à une partie des règles du comparatif.

⁴ Xhigh, durée brute : de la création de la session au dernier message sur le film, dépôt exclu. Aucune pause de quota relevée : tous les événements de limite de débit sont en « allowed ». Une attente de réponse humaine n'a pas pu être exclue avec certitude, donc la durée totale reste indisponible (null dans metrics.json).
⁵ Opus 5.5 xhigh : vidéo d'origine de 125 Mo, ré-encodée au dépôt à 86,3 Mo, sans changer la résolution, la cadence ni la durée.
⁶ Sonnet 5.5 et Opus 5.5 xhigh : un appel d'écriture dans la mémoire du projet figure dans la fiche, en fin de film. Contenu non relu.
⁷ Fenêtre de contexte : Haiku 5.5 n'a pas la fenêtre de 1M tokens, contrairement à Sonnet, Opus et Fable (fiche : suffixe [1m] pour ces trois-là, pas pour Haiku). Vaut pour les blocs xhigh et max.
⁸ Haiku 5.5 max : three.js copié dans code/vendor/ (513 fichiers), exclu du compte de lignes.
⁹ Fable 5.2 max : une pause de quota, de 10:26:11Z à 11:21:54Z (3 343 s), retirée de la durée. Durée brute : 14 897 s.

Les tokens et l'équivalent API des runs xhigh sont relevés après le dépôt, qui y figure pour une petite part. Équivalent API total des quatre runs xhigh : 65,32 USD.

Bloc max : durées sans attente de réponse (aucun message reçu par les participants avant la fin du film), pauses de quota retirées. Tokens et équivalent API mesurés jusqu'à la fin du film, dépôt exclu. Équivalent API total des quatre runs max : 112,90 USD.

Moteur : relevé d'après le code (three.js, WebGL pur, autre). Three.js est permis : c'est une bibliothèque de code, pas un contenu ; la règle vaut pour tous les runs.

## Par combinaison

| Modèle | Effort | Essais terminés | Durée médiane (s) | Variété entre les essais |
|---|---|---|---|---|
| Haiku 5.5 | low | 1/3 | 1065 | |
| Sonnet 5.5 | low | 1/3 | 1995 | |
| Opus 5.5 | low | 1/3 | 442 | |
| Fable 5.2 | low | 1/3 | 934 | |
| Haiku 5.5 | medium | 1/3 | 853 | |
| Sonnet 5.5 | medium | 1/3 | 1132 | |
| Opus 5.5 | medium | 1/3 | 1802 | |
| Fable 5.2 | medium | 1/3 | 1097 | |
| Haiku 5.5 | high | 1/3 | 899 | |
| Sonnet 5.5 | high | 1/3 | 3415 | |
| Opus 5.5 | high | 1/3 | 4545 | |
| Fable 5.2 | high | 1/3 | 3917 | |
| Haiku 5.5 | xhigh | 1/3 | 2452 | |
| Sonnet 5.5 | xhigh | 1/3 | 5364 | |
| Opus 5.5 | xhigh | 1/3 | 5750 | |
| Fable 5.2 | xhigh | 1/3 | 6526 | |
| Haiku 5.5 | max | 1/3 | 4609 | |
| Sonnet 5.5 | max | 1/3 | 8510 | |
| Opus 5.5 | max | 1/3 | 8308 | |
| Fable 5.2 | max | 1/3 | 11554 | |
