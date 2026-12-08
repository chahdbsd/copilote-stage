import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');

test('le README explique le profil, sans coordonnées, et ses routes', () => {
  assert.match(readme, /Le profil ne contient ni nom, ni adresse, ni téléphone, ni e-mail/);
  assert.match(readme, /Copier `profil\/profil\.exemple\.md` vers `profil\/profil\.md`/);
  assert.match(readme, /`profil\/profil\.md` est ignoré par git et par Docker/);
  assert.match(readme, /la décision de postuler reste la tienne/);
  assert.match(readme, /- `GET \/profile`/);
  assert.match(readme, /- `POST \/offers\/:id\/compare`/);
});

test('le README dit que la page peut modifier le profil, et comment', () => {
  assert.match(readme, /Le profil peut maintenant être modifié par la page/);
  assert.match(readme, /« ## Ajouté depuis les comparaisons »/);
  assert.match(readme, /fichier temporaire\s+du même dossier, puis renommé/);
  assert.match(readme, /monté en lecture-écriture/);
  assert.doesNotMatch(readme, /lecture seule dans le conteneur/);
  assert.match(readme, /- `POST \/profile\/skills`/);
});

test('le README dit comment les points sont classés', () => {
  assert.match(readme, /Le pluriel simple est toléré/);
  assert.match(readme, /« Java » n'est pas « JavaScript »/);
  assert.match(readme, /un point mal rangé par l'IA est déplacé/);
});

test('le README explique la lecture d\'un lien, ses limites et ses garde-fous', () => {
  assert.match(readme, /## Lire une annonce depuis son lien/);
  assert.match(readme, /Un texte collé garde la priorité/);
  assert.match(readme, /Limites : certains sites ne donnent pas leur texte/);
  assert.match(readme, /page dynamique \(remplie par JavaScript\), vide ou bloquée/);
  assert.match(readme, /LinkedIn, Indeed et les pages qui demandent une connexion ne sont pas lus/);
  assert.match(readme, /IPv4 mappée en IPv6, 169\.254\.169\.254, 0\.0\.0\.0/);
  assert.match(readme, /3 redirections au plus/);
  assert.match(readme, /- `POST \/offers\/read-link`/);
});
