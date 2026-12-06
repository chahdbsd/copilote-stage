# Copilote de recherche de stage

Page web et API pour enregistrer et lister des offres de stage.

## Démarrer

Nécessite Docker.

1. Copier `.env.example` vers `.env` et y choisir un mot de passe.
2. Lancer l'API et la base :

```sh
docker compose up -d --build --wait
```

La page est sur http://localhost:3000.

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
- `POST /offers` : ajoute une offre (`company`, `title`, et en option `city`, `url`).
- `GET /offers` : liste les offres, de la plus récente à la plus ancienne.
