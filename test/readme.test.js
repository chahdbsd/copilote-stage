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
