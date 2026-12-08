# Copilote de recherche de stage

Page web et API pour enregistrer des offres de stage, suivre ses candidatures, les comparer avec son profil
et les exporter vers Excel.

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

Sans modèle choisi, un modèle économique est utilisé (voir `src/llm.js`).
Sans clé, tout le reste fonctionne ; l'analyse indique quelle variable ajouter.
Chaque appel est limité à 20 secondes, avec une seule nouvelle tentative.
Les tests n'appellent jamais d'API : ils utilisent de faux clients.

Gemini est le fournisseur essayé en conditions réelles. Les adaptateurs
Mistral et Anthropic sont testés seulement avec de faux clients.

## Lire une annonce depuis son lien

Si le champ « Annonce » est vide et que le champ « Lien » est rempli, « Analyser » lit
la page du lien, met son texte dans le champ « Annonce » (pour le relire), puis lance la
même analyse qu'avec un texte collé. Un texte collé garde la priorité : le lien n'est
alors pas lu. Rien n'est enregistré avant le clic sur « Enregistrer ».

Script, style, navigation et pied de page sont retirés, et le texte est limité à
20 000 caractères.

Limites : certains sites ne donnent pas leur texte.

- Une page dynamique (remplie par JavaScript), vide ou bloquée donne moins de
  200 caractères : la page demande alors de coller le texte.
- LinkedIn, Indeed et les pages qui demandent une connexion ne sont pas lus. Aucun
  blocage n'est contourné : pas de connexion, pas de CAPTCHA, pas de proxy.

Garde-fous, pour que l'API ne serve pas à atteindre le réseau local :

- http et https seulement, ports 80 et 443 seulement, sans identifiant dans le lien ;
- le nom de domaine est résolu et toute adresse privée, loopback, link-local ou
  réservée est refusée (IPv4 et IPv6, IPv4 mappée en IPv6, 169.254.169.254, 0.0.0.0) ;
  la connexion se fait à l'adresse déjà vérifiée ;
- 3 redirections au plus, chacune vérifiée de la même façon ;
- 10 secondes, 1 Mo et le type `text/html` au plus ;
- aucun cookie ni identifiant envoyé, et un User-Agent qui dit que c'est un outil personnel ;
- ni le lien complet, ni le contenu de la page ne vont dans les journaux.

Les tests utilisent un faux réseau et un faux DNS.

## Comparer une offre avec son profil

Le bouton « Comparer » d'une offre l'envoie, avec ton profil, au même fournisseur d'IA.
Il affiche ce qui correspond, ce qui manque, et un avis court : « bon match », « à voir »
ou « peu adapté ». Il n'y a aucune note chiffrée, et l'offre n'est pas modifiée.
Ce n'est qu'un avis : la décision de postuler reste la tienne.

Chaque point affiché est vérifié : ce qui correspond doit être écrit dans l'offre et dans
le profil, ce qui manque doit être écrit dans l'offre et absent du profil. Le reste est écarté.
Le pluriel simple est toléré (« APIs » = « API », « services » = « service »), sur des mots
entiers seulement : « Java » n'est pas « JavaScript ».
C'est le code qui range chaque point : un point mal rangé par l'IA est déplacé, et les
technologies et outils écrits dans l'offre sont toujours classés, même si l'IA les oublie.

Le profil est un fichier texte local, `profil/profil.md` :

1. Copier `profil/profil.exemple.md` vers `profil/profil.md`.
2. Le remplir : domaine visé, compétences et technologies maîtrisées, outils connus,
   projets, langues, villes et date de début souhaitées.

Le profil ne contient ni nom, ni adresse, ni téléphone, ni e-mail : il est envoyé au
fournisseur d'IA à chaque comparaison. Un profil qui contient une adresse e-mail ou
un numéro de téléphone est refusé.

`profil/profil.md` est ignoré par git et par Docker : il n'est jamais commité ni copié
dans l'image. Le profil est relu à chaque comparaison : une modification compte tout de suite.
Sans profil, le bouton « Comparer » est désactivé et la page explique comment le créer.

### Compléter le profil depuis la page

Le profil peut maintenant être modifié par la page. Dans la liste « Manque », le bouton
« Je connais » ajoute le point à `profil/profil.md`, dans la rubrique
« ## Ajouté depuis les comparaisons » (créée si elle manque), sous la forme « - Jira ».
La page affiche alors « ajouté ✓ » ; relance « Comparer » pour voir le nouveau résultat.

- Le reste du profil n'est jamais effacé : le fichier est écrit dans un fichier temporaire
  du même dossier, puis renommé.
- Un point déjà présent (sans tenir compte des majuscules, des accents ni du pluriel)
  n'est pas ajouté une deuxième fois.
- Un point vide, de plus de 60 caractères, sur plusieurs lignes, ou qui ressemble à une
  adresse e-mail ou à un numéro de téléphone est refusé.

Pour cela, le dossier `profil/` est monté en lecture-écriture dans le conteneur. C'est le
seul dossier du projet que l'API peut modifier.

Seuls l'intitulé, l'entreprise, la ville, la date de début, la durée, les missions,
les technologies et les outils de l'offre sont envoyés. Les notes et le lien restent ici.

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
- `POST /offers/read-link` : lit la page d'une annonce (`url`) et renvoie son texte
  (`text`, et `truncated` s'il a été coupé). N'enregistre rien.
- `GET /offers` : liste les offres, de la plus récente à la plus ancienne.
- `GET /profile` : dit si le profil est utilisable (`available`, et sinon `message`),
  sans jamais renvoyer son contenu.
- `POST /profile/skills` : ajoute un point au profil (`skill`, 60 caractères au plus).
  Répond 201 si le point est ajouté, 200 s'il est déjà là, 400 s'il est refusé,
  409 si le profil n'existe pas.
- `POST /offers/:id/compare` : compare l'offre avec le profil et renvoie `matches`
  (ce qui correspond), `missing` (ce qui manque) et `verdict` (`bon match`, `à voir`
  ou `peu adapté`). Ne modifie pas l'offre.
- `PATCH /offers/:id/status` : change le statut (`a_postuler`, `postule`, `entretien`,
  `refuse`, `accepte`). Passer à `postule` remplit la date de candidature si elle est vide.
- `GET /offers/export.xlsx` : télécharge toutes les offres dans un fichier Excel.
  Les valeurs qui commencent par `=`, `+`, `-` ou `@` y restent du texte, jamais des formules.
