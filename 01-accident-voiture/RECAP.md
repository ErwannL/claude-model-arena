# 01 – Accident de voiture : récapitulatif

Prompt : [PROMPT.md](PROMPT.md). Mesures tirées de chaque `metrics.json` (null = indisponible).
Durée = de l'envoi du prompt au dernier message du participant, hors attente des réponses d'Erwann.
Le temps et le coût restent hors de la note.

## Runs

| Modèle | Effort | Essai | Statut | Durée (s) | Lignes de code | Vidéo (ffprobe) | Tokens | Coût | Lien | Impact /30 | Mise en scène /25 | Qualité visuelle /20 | Crédibilité /15 | Originalité /10 | Total /100 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Haiku 5.5 | low | 1 | ok | 853 | 646 | 30,0 s · 1920x1080 · 30 i/s | null | null | [video.mp4](haiku-5.5/low/run-1/video.mp4) | | | | | | |
| Sonnet 5.5 | low | 1 | ok | 1132 | 782 | 30,0 s · 1920x1080 · 30 i/s | null | null | [video.mp4](sonnet-5.5/low/run-1/video.mp4) | | | | | | |
| Opus 5.5 | low | 1 | ok | 1802 | 1062 | 30,0 s · 1920x1080 · 30 i/s | null | null | [video.mp4](opus-5.5/low/run-1/video.mp4) | | | | | | |
| Fable 5.2 | low | 1 | ok | 1097 | 683 | 30,0 s · 1920x1080 · 30 i/s | null | null | [video.mp4](fable-5.2/low/run-1/video.mp4) | | | | | | |

Note : pour les 4 runs du bloc low, la fiche de session enregistre `effort_level = medium` (voir `effort_session_enregistre` dans metrics.json).

## Par combinaison

| Modèle | Effort | Essais terminés | Durée médiane (s) | Variété entre les essais |
|---|---|---|---|---|
| Haiku 5.5 | low | 1/3 | 853 | |
| Sonnet 5.5 | low | 1/3 | 1132 | |
| Opus 5.5 | low | 1/3 | 1802 | |
| Fable 5.2 | low | 1/3 | 1097 | |
