import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdir, mkdtemp, readdir, readFile, rm, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ADDED_HEADING, addSkill, checkSkill, insertSkill, ProfileError, profileHasSkill,
} from '../src/profile.js';

const dir = await mkdtemp(join(tmpdir(), 'profil-'));
after(() => rm(dir, { recursive: true, force: true }));

const original = `# Mon profil

## Compétences et technologies maîtrisées

- Python
- APIs REST

## Langues

- Anglais : B2
`;

let count = 0;
async function profileFile(content = original) {
  count += 1;
  // Un dossier par cas : on peut vérifier qu'aucun fichier temporaire ne reste.
  const sub = join(dir, `cas-${count}`);
  await mkdir(sub);
  const path = join(sub, 'profil.md');
  await writeFile(path, content);
  return path;
}

test('refuse un point vide, trop long, sur plusieurs lignes ou qui ressemble à une coordonnée', () => {
  const cases = [
    ['', /vide/],
    ['   ', /vide/],
    ['a'.repeat(61), /trop long \(61 caractères, 60 au maximum\)/],
    ['Jira\n## Rubrique', /une seule ligne/],
    ['Jira\r', /une seule ligne/],
    [`Jira${String.fromCharCode(0x2028)}Git`, /une seule ligne/],
    ['moi@exemple.fr', /adresse e-mail ou à un numéro de téléphone/],
    ['06 12 34 56 78', /adresse e-mail ou à un numéro de téléphone/],
    [undefined, /Indique le point/],
  ];
  for (const [value, message] of cases) {
    assert.throws(() => checkSkill(value), (err) => {
      assert.ok(err instanceof ProfileError);
      assert.equal(err.statusCode, 400);
      assert.match(err.message, message);
      return true;
    }, JSON.stringify(value));
  }
  assert.equal(checkSkill('  Power   BI '), 'Power BI');
  assert.equal(checkSkill('a'.repeat(60)).length, 60);
  assert.equal(checkSkill('C++'), 'C++');
});

test('un point déjà présent est reconnu, sans majuscules, accents ni pluriel', () => {
  for (const skill of ['python', 'PYTHON', 'API REST', 'api rests', 'anglais']) {
    assert.ok(profileHasSkill(original, skill), skill);
  }
  assert.ok(profileHasSkill('- Compétences réseaux', 'competence reseau'));
  // Un mot qui en contient un autre n'est pas le même point.
  for (const skill of ['Java', 'Py', 'Jira', 'REST API']) {
    assert.ok(!profileHasSkill(original, skill), skill);
  }
});

test('crée la rubrique à la fin si elle manque, sans toucher au reste', () => {
  const updated = insertSkill(original, 'Jira');
  assert.equal(updated, `${original}\n${ADDED_HEADING}\n\n- Jira\n`);
});

test('ajoute à la fin de la rubrique existante, même si elle est au milieu du fichier', () => {
  const content = `# Profil\n\n${ADDED_HEADING}\n\n- Jira\n\n## Langues\n\n- Anglais\n`;
  assert.equal(
    insertSkill(content, 'Docker'),
    `# Profil\n\n${ADDED_HEADING}\n\n- Jira\n- Docker\n\n## Langues\n\n- Anglais\n`,
  );
  // Rubrique vide : le point arrive juste en dessous.
  assert.equal(insertSkill(`${ADDED_HEADING}\n`, 'Git'), `${ADDED_HEADING}\n\n- Git\n`);
});

test('garde les fins de ligne Windows du fichier', () => {
  const windows = original.replaceAll('\n', '\r\n');
  const updated = insertSkill(windows, 'Jira');
  assert.ok(updated.startsWith(windows.trimEnd()));
  assert.doesNotMatch(updated.replaceAll('\r\n', ''), /\n/);
});

test('ajoute le point au fichier, sans effacer le reste ni laisser de fichier temporaire', async () => {
  const path = await profileFile();
  const result = await addSkill(path, 'Jira');
  assert.deepEqual(result, { added: true, skill: 'Jira', message: '« Jira » est ajouté au profil.' });

  const content = await readFile(path, 'utf8');
  assert.ok(content.startsWith(original.trimEnd()));
  assert.ok(content.endsWith(`${ADDED_HEADING}\n\n- Jira\n`));
  assert.deepEqual(await readdir(join(path, '..')), ['profil.md']);

  await addSkill(path, 'Docker');
  assert.ok((await readFile(path, 'utf8')).endsWith(`${ADDED_HEADING}\n\n- Jira\n- Docker\n`));
});

test('un doublon n\'est pas ajouté une deuxième fois', async () => {
  const path = await profileFile();
  await addSkill(path, 'Jira');
  const before = await readFile(path, 'utf8');
  for (const skill of ['jira', 'JIRA', 'Python', 'API REST']) {
    const result = await addSkill(path, skill);
    assert.equal(result.added, false, skill);
    assert.match(result.message, /est déjà dans le profil/);
  }
  assert.equal(await readFile(path, 'utf8'), before);
});

test('deux ajouts en même temps sont gardés tous les deux', async () => {
  const path = await profileFile();
  await Promise.all(['Jira', 'Docker', 'Figma'].map((skill) => addSkill(path, skill)));
  const content = await readFile(path, 'utf8');
  for (const skill of ['Jira', 'Docker', 'Figma']) assert.match(content, new RegExp(`^- ${skill}$`, 'm'));
});

test('profil absent : 409, aucun fichier créé ; point refusé : fichier intact', async () => {
  const missing = join(dir, 'absent', 'profil.md');
  await assert.rejects(addSkill(missing, 'Jira'), (err) => {
    assert.equal(err.statusCode, 409);
    assert.match(err.message, /Copie profil\/profil\.exemple\.md en profil\/profil\.md/);
    return true;
  });
  await assert.rejects(readFile(missing), { code: 'ENOENT' });

  const path = await profileFile();
  await assert.rejects(addSkill(path, 'moi@exemple.fr'), { statusCode: 400 });
  assert.equal(await readFile(path, 'utf8'), original);
});
