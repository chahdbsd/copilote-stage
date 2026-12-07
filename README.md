# Copilote de recherche de stage

Page web et API pour enregistrer des offres de stage, suivre ses candidatures et les exporter vers Excel.

## Démarrer

Nécessite Docker.

1. Copier `.env.example` vers `.env` et y choisir un mot de passe.
2. Lancer l'API et la base :

```sh
docker compose up -d --build --wait
```

La page est sur http://localhost:3000.

## Analyse des annonces par IA

L'extraction des informations d'une annonce utilise l'API d'un fournisseur d'IA,
choisi par `LLM_PROVIDER` dans le fichier `.env` :

| `LLM_PROVIDER` | Clé | Modèle (facultatif) |
|---|---|---|
| `gemini` (par défaut) | `GEMINI_API_KEY` | `GEMINI_MODEL` |
| `mistral` | `MISTRAL_API_KEY` | `MISTRAL_MODEL` |
| `anthropic` | `ANTHROPIC_API_KEY` | `ANTHROPIC_MODEL` |

Sans modèle choisi, un modèle économique est utilisé (voir `src/extract.js`).
Sans clé, tout le reste fonctionne ; l'analyse indique quelle variable ajouter.
Chaque appel est limité à 20 secondes, avec une seule nouvelle tentative.
Les tests n'appellent jamais d'API : ils utilisent de faux clients.

Gemini est le fournisseur essayé en conditions réelles. Les adaptateurs
Mistral et Anthropic sont testés seulement avec de faux clients.

## Développer

Nécessite aussi Node.js 24 ou plus récent.

```sh
docker compose stop api
docker compose up -d --wait db
npm install
npm test
npm start
```

Les tests utilisent une base temporaire, supprimée à la fin.

## Mettre la base à jour

Les changements de structure sont dans `db/migrations/`. L'API les applique
à son démarrage ; on peut aussi les lancer à la main :

```sh
npm run migrate
```

Chaque fichier n'est appliqué qu'une fois (la liste est gardée dans la table
`schema_migrations`) et les données existantes sont conservées.

## Routes

- `GET /` : affiche la page web.
- `GET /health` : vérifie que l'API répond.
- `POST /offers` : ajoute une offre (`company`, `title`, et en option `city`, `url`,
  `missions`, `technologies`, `tools`, `start_date`, `duration`, `notes`, `status`, `applied_at`).
- `POST /offers/analyze` : lit le texte d'une annonce (`text`, et en option `url`) avec l'IA
  et renvoie les champs trouvés, « non précisé » sinon. N'enregistre rien.
- `GET /offers` : liste les offres, de la plus récente à la plus ancienne.
- `PATCH /offers/:id/status` : change le statut (`a_postuler`, `postule`, `entretien`,
  `refuse`, `accepte`). Passer à `postule` remplit la date de candidature si elle est vide.
- `GET /offers/export.xlsx` : télécharge toutes les offres dans un fichier Excel.
  Les valeurs qui commencent par `=`, `+`, `-` ou `@` y restent du texte, jamais des formules.
