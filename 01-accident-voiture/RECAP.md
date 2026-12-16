# 01 – Accident de voiture : récapitulatif

Prompt : [PROMPT.md](PROMPT.md). Mesures tirées de chaque `metrics.json` (null = indisponible).
Durée = de l'envoi du prompt au dernier message du participant, hors attente des réponses d'Erwann et hors temps du dépôt dans le repo.
Tokens = total de la fiche de session (entrée + sortie + lecture et écriture de cache) ; le détail est dans metrics.json.
Le temps et l'équivalent API restent hors de la note.

## Runs

| Modèle | Effort | Essai | Statut | Durée (s) | Lignes de code | Vidéo (ffprobe) | Tokens | Équivalent API (USD) | Lien | Impact /30 | Mise en scène /25 | Qualité visuelle /20 | Crédibilité /15 | Originalité /10 | Total /100 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Haiku 5.5 | low | 1 | ok | 1065 | 556 | 30,0 s · 1920x1080 · 30 i/s | 3 650 272 | 0,44 | [video.mp4](haiku-5.5/low/run-1/video.mp4) | | | | | | |
| Sonnet 5.5 | low | 1 | ok | 1995 | 971 | 30,0 s · 1920x1080 · 30 i/s | 5 737 581 | 2,58 | [video.mp4](sonnet-5.5/low/run-1/video.mp4) ² | | | | | | |
| Opus 5.5 | low | 1 | ok | 442 | 511 | 30,0 s · 1920x1080 · 30 i/s | 1 212 160 | 1,18 | [video.mp4](opus-5.5/low/run-1/video.mp4) | | | | | | |
| Fable 5.2 | low | 1 | ok | 934 | 514 | 30,0 s · 1920x1080 · 30 i/s | 1 609 375 | 4,18 | [video.mp4](fable-5.2/low/run-1/video.mp4) | | | | | | |
| Haiku 5.5 | medium | 1 | ok | 853 | 646 | 30,0 s · 1920x1080 · 30 i/s | 6 400 562 | 0,58 | [video.mp4](haiku-5.5/medium/run-1/video.mp4) | | | | | | |
| Sonnet 5.5 | medium | 1 | ok | 1132 | 782 | 30,0 s · 1920x1080 · 30 i/s | 5 243 311 | 2,02 | [video.mp4](sonnet-5.5/medium/run-1/video.mp4) | | | | | | |
| Opus 5.5 | medium | 1 | ok | 1802 | 1062 | 30,0 s · 1920x1080 · 30 i/s | 5 331 271 | 3,27 | [video.mp4](opus-5.5/medium/run-1/video.mp4) | | | | | | |
| Fable 5.2 | medium | 1 | ok | 1097 | 683 | 30,0 s · 1920x1080 · 30 i/s | 1 376 560 | 4,14 | [video.mp4](fable-5.2/medium/run-1/video.mp4) | | | | | | |
| Haiku 5.5 | high | 1 | ok | 899 | 1016 | 30,0 s · 1920x1080 · 30 i/s | 4 897 323 | 0,53 | [video.mp4](haiku-5.5/high/run-1/video.mp4) | | | | | | |
| Sonnet 5.5 | high | 1 | ok | 3415 | 2502 | 30,0 s · 1920x1080 · 30 i/s | 32 093 281 | 7,45 | [video.mp4](sonnet-5.5/high/run-1/video.mp4) ³ | | | | | | |
| Opus 5.5 | high | 1 | ok | 4545 | 1868 | 30,0 s · 1920x1080 · 30 i/s | 16 681 923 | 8,75 | [video.mp4](opus-5.5/high/run-1/video.mp4) | | | | | | |
| Fable 5.2 | high | 1 | ok | 3917 | 1812 | 30,0 s · 1920x1080 · 30 i/s | 15 334 495 | 16,15 | [video.mp4](fable-5.2/high/run-1/video.mp4) | | | | | | |

² Run refait : le premier Sonnet 5.5 low run-1 avait consulté le dossier partagé du projet.

³ Pendant ce run, la mémoire du projet contenait une note technique de rendu d'un autre run (Fable 5.2 high), probablement vue par le participant après la compaction de son contexte (voir metrics.json).

Les runs medium run-1 avaient accès à une partie des règles du comparatif.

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
