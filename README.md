# Copilote de recherche de stage

API pour enregistrer et lister des offres de stage.

## Démarrer

Nécessite Node.js 24 ou plus récent et Docker.

1. Copier `.env.example` vers `.env` et y choisir un mot de passe.
2. Lancer la base puis l'API :

```sh
docker compose up -d --wait
npm install
npm start
```

L'API répond sur http://localhost:3000.

## Routes

- `GET /health` : vérifie que l'API répond.
- `POST /offers` : ajoute une offre (`company`, `title`, et en option `city`, `url`).
- `GET /offers` : liste les offres, de la plus récente à la plus ancienne.
