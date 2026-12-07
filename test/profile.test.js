import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/app.js';
import { MAX_PROFILE_LENGTH, readProfile } from '../src/profile.js';

const dir = await mkdtemp(join(tmpdir(), 'profil-'));
after(() => rm(dir, { recursive: true, force: true }));

async function profileFile(name, content) {
  const path = join(dir, name);
  await writeFile(path, content);
  return path;
}

test('un profil rempli est utilisable', async () => {
  const path = await profileFile('rempli.md', '## Compétences\n- Python\n- SQL\n');
  assert.deepEqual(await readProfile(path), { available: true, text: '## Compétences\n- Python\n- SQL' });
});

test('sans profil, vide ou trop long : message qui explique quoi faire', async () => {
  const missing = await readProfile(join(dir, 'absent.md'));
  assert.equal(missing.available, false);
  assert.match(missing.message, /Copie profil\/profil\.exemple\.md en profil\/profil\.md/);

  const empty = await readProfile(await profileFile('vide.md', '  \n\n'));
  assert.equal(empty.available, false);
  assert.match(empty.message, /vide/);

  const long = await readProfile(await profileFile('long.md', 'a'.repeat(MAX_PROFILE_LENGTH + 1)));
  assert.equal(long.available, false);
  assert.match(long.message, /trop long/);
});

test('un e-mail ou un numéro de téléphone bloque le profil', async () => {
  for (const contact of ['moi@exemple.fr', '06 12 34 56 78', '+33 6 12 34 56 78', '0612345678']) {
    const result = await readProfile(await profileFile('contact.md', `## Compétences\n- Python\n${contact}\n`));
    assert.equal(result.available, false, contact);
    assert.match(result.message, /e-mail ou un numéro de téléphone/);
  }
  // Une année, une date ou un niveau de langue ne sont pas des numéros de téléphone.
  const ok = await readProfile(await profileFile('ok.md', 'Début : 01/03/2027, 6 mois, anglais B2, C# et Node.js'));
  assert.equal(ok.available, true);
});

test('des périodes, des dates ou C++ ne déclenchent pas le refus', async () => {
  for (const text of ['2022-2025', '02/2027', 'C++']) {
    const result = await readProfile(await profileFile('faux-positif.md', `## Projets\n- ${text}\n`));
    assert.equal(result.available, true, text);
  }
  const all = await readProfile(await profileFile('tous.md', 'Études 2022-2025, début 02/2027, langages C++ et Python'));
  assert.equal(all.available, true);
});

test('GET /profile dit si le profil est utilisable, sans jamais renvoyer son contenu', async () => {
  const filled = buildApp(null, {}, { profilePath: await profileFile('secret.md', 'Compétence très secrète : Python') });
  const res = await filled.inject('/profile');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { available: true });
  assert.doesNotMatch(res.body, /secrète/);

  const absent = buildApp(null, {}, { profilePath: join(dir, 'absent.md') });
  const none = (await absent.inject('/profile')).json();
  assert.equal(none.available, false);
  assert.match(none.message, /profil\.exemple\.md/);
});

test('profil.md n\'est ni commité ni copié dans l\'image ; le modèle n\'a aucune coordonnée', async () => {
  const root = new URL('../', import.meta.url);
  const ignored = (file) => execFileSync('git', ['check-ignore', '-q', file], { cwd: root, stdio: 'ignore' });
  assert.doesNotThrow(() => ignored('profil/profil.md'));
  assert.throws(() => ignored('profil/profil.exemple.md'));

  const dockerignore = await readFile(new URL('.dockerignore', root), 'utf8');
  assert.match(dockerignore, /^profil\/$/m);
  const compose = await readFile(new URL('compose.yaml', root), 'utf8');
  // Le dossier profil/ est le seul dossier du projet monté en écriture.
  assert.match(compose, /- \.\/profil:\/app\/profil:rw/);
  const writable = compose.match(/^\s+- \.\/\S+$/gm).map((line) => line.trim()).filter((line) => !line.endsWith(':ro'));
  assert.deepEqual(writable, ['- ./profil:/app/profil:rw']);
  // Les fichiers temporaires de l'écriture sûre ne sont jamais commités.
  assert.doesNotThrow(() => ignored('profil/.profil.md.0a1b2c3d4e5f.tmp'));

  const example = await readProfile(new URL('profil/profil.exemple.md', root));
  assert.equal(example.available, true);
  for (const heading of [
    'Domaine visé', 'Compétences et technologies maîtrisées', 'Outils connus', 'Projets',
    'Langues', 'Villes souhaitées', 'Date de début souhaitée',
  ]) {
    assert.match(example.text, new RegExp(`^## ${heading}$`, 'm'), heading);
  }
});
