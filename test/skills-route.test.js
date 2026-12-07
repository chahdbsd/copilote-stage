import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdir, mkdtemp, readdir, readFile, rm, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/app.js';
import { createComparer } from '../src/compare.js';

// La base vaut null : la route ne touche qu'au fichier du profil.
const dir = await mkdtemp(join(tmpdir(), 'profil-'));
after(() => rm(dir, { recursive: true, force: true }));

const original = '# Mon profil\n\n## Outils connus\n\n- Git\n\n## Langues\n\n- Anglais : B2\n';

let count = 0;
async function appWithProfile(content = original) {
  count += 1;
  const sub = join(dir, `cas-${count}`);
  await mkdir(sub);
  const profilePath = join(sub, 'profil.md');
  if (content !== null) await writeFile(profilePath, content);
  return { app: buildApp(null, {}, { profilePath }), profilePath, sub };
}

const addRoute = (app, payload) => app.inject({ method: 'POST', url: '/profile/skills', payload });

test('POST /profile/skills ajoute le point (201) sans effacer le reste', async () => {
  const { app, profilePath, sub } = await appWithProfile();
  const res = await addRoute(app, { skill: 'Jira' });
  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.json(), { added: true, skill: 'Jira', message: '« Jira » est ajouté au profil.' });

  assert.equal(
    await readFile(profilePath, 'utf8'),
    `${original}\n## Ajouté depuis les comparaisons\n\n- Jira\n`,
  );
  assert.deepEqual(await readdir(sub), ['profil.md']);
});

test('doublon : 200, « déjà là », fichier inchangé', async () => {
  const { app, profilePath } = await appWithProfile();
  await addRoute(app, { skill: 'Jira' });
  const before = await readFile(profilePath, 'utf8');

  for (const skill of ['JIRA', 'git', 'anglais']) {
    const res = await addRoute(app, { skill });
    assert.equal(res.statusCode, 200, skill);
    assert.equal(res.json().added, false);
    assert.match(res.json().message, /est déjà dans le profil/);
  }
  assert.equal(await readFile(profilePath, 'utf8'), before);
});

test('refus (400) avec un message clair, fichier intact', async () => {
  const { app, profilePath } = await appWithProfile();
  const cases = [
    [{ skill: '' }, /vide/],
    [{}, /Indique le point/],
    [{ skill: 'x'.repeat(61) }, /trop long/],
    [{ skill: 'Jira\n## Autre rubrique' }, /une seule ligne/],
    [{ skill: 'prenom.nom@exemple.fr' }, /adresse e-mail ou à un numéro de téléphone/],
    [{ skill: '+33 6 12 34 56 78' }, /adresse e-mail ou à un numéro de téléphone/],
  ];
  for (const [payload, message] of cases) {
    const res = await addRoute(app, payload);
    assert.equal(res.statusCode, 400, JSON.stringify(payload));
    assert.match(res.json().message, message);
  }
  assert.equal(await readFile(profilePath, 'utf8'), original);
});

test('profil absent : 409 comme pour la comparaison, aucun fichier créé', async () => {
  const { app, profilePath, sub } = await appWithProfile(null);
  const res = await addRoute(app, { skill: 'Jira' });
  assert.equal(res.statusCode, 409);
  assert.match(res.json().message, /Copie profil\/profil\.exemple\.md en profil\/profil\.md/);
  await assert.rejects(readFile(profilePath), { code: 'ENOENT' });
  assert.deepEqual(await readdir(sub), []);
});

test('le point ajouté est rangé dans « Correspond » à la comparaison suivante', async () => {
  const { app, profilePath } = await appWithProfile();
  // Faux client : l'IA cite Jira dans les deux listes ; le contrôle range Jira
  // selon ce qui est écrit dans le profil.
  const client = {
    messages: {
      create: async () => ({
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: JSON.stringify({ matches: ['Jira'], missing: ['Jira'], verdict: 'à voir' }) }],
      }),
    },
  };
  const compare = createComparer({ provider: 'anthropic', client });
  const offer = { title: 'Stage', company: 'Exemple', tools: 'Jira, Git' };

  const before = await compare(offer, await readFile(profilePath, 'utf8'));
  assert.deepEqual([before.matches, before.missing], [[], ['Jira']]);

  await addRoute(app, { skill: 'Jira' });
  const after = await compare(offer, await readFile(profilePath, 'utf8'));
  assert.deepEqual([after.matches, after.missing], [['Jira'], []]);
});
