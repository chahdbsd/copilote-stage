import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';

// Ces tests n'atteignent jamais la base.
const app = buildApp(null);

test('sert la page et ses fichiers', async () => {
  const page = await app.inject('/');
  assert.equal(page.statusCode, 200);
  assert.match(page.headers['content-type'], /^text\/html/);
  assert.match(page.body, /<form id="offer-form"/);
  assert.match(page.body, /<form id="analyze-form"/);
  assert.match(page.body, /<textarea name="text"/);

  const script = await app.inject('/main.js');
  const paths = [
    ...page.body.matchAll(/(?:src|href)="(\/[^"]+)"/g),
    ...script.body.matchAll(/from '(\/[^']+)'/g),
  ];
  // Le lien d'export interroge la base : il est testé dans export.test.js.
  assert.match(page.body, /<a class="export" href="\/offers\/export\.xlsx" download>/);
  paths.splice(paths.findIndex(([, path]) => path === '/offers/export.xlsx'), 1);
  assert.equal(paths.length, 6);
  for (const [, path] of paths) {
    assert.equal((await app.inject(path)).statusCode, 200, path);
  }

  for (const [, id] of page.body.matchAll(/href="#([^"]+)"/g)) {
    assert.ok(page.body.includes(`<section id="${id}"`), `section du menu : ${id}`);
  }
});

test('refuse un lien qui n\'est ni http ni https (400)', async () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'ftp://exemple.test']) {
    const res = await app.inject({
      method: 'POST',
      url: '/offers',
      payload: { company: 'Exemple', title: 'Stage', url },
    });
    assert.equal(res.statusCode, 400, url);
  }
});

test('les cartes n\'affichent plus la date d\'ajout, mais gardent la candidature et la semaine', async () => {
  const script = (await app.inject('/main.js')).body;
  assert.doesNotMatch(script, /Ajoutée le/);
  assert.doesNotMatch(script, /created_at/);
  assert.match(script, /\['Candidature', offer\.applied_at && formatDay\(offer\.applied_at\)\]/);

  // « Ajoutées cette semaine » compte toujours avec la date de création en base.
  const page = (await app.inject('/')).body;
  assert.match(page, /<dt>Ajoutées cette semaine<\/dt><dd data-stat="thisWeek">/);
  assert.match((await app.inject('/stats.js')).body, /offer\.created_at/);
});

test('les missions à tirets s\'affichent en liste, un ancien paragraphe tel quel', async () => {
  const script = (await app.inject('/main.js')).body;
  assert.ok(script.includes("import { missionItems } from '/missions.js';"));
  assert.ok(script.includes("term === 'Missions' ? missionsValue(value)"));
  // Une liste <ul> avec une puce <li> par mission, écrite avec textContent.
  assert.ok(script.includes("document.createElement('ul')"));
  assert.ok(script.includes("bullets.append(element('li', item))"));
  // Sans liste (ancien paragraphe), le texte est affiché tel quel.
  assert.ok(script.includes("if (!items) return element('dd', text);"));

  const module = await app.inject('/missions.js');
  assert.equal(module.statusCode, 200);
  assert.match(module.headers['content-type'], /^text\/javascript/);

  // Le formulaire garde un champ texte où les lignes à tirets restent modifiables.
  const page = (await app.inject('/')).body;
  assert.ok(page.includes('<textarea name="missions" maxlength="5000" rows="5" placeholder="- une mission par ligne"></textarea>'));
});

test('bouton « Comparer » sur chaque offre, désactivé sans profil, résultat en listes', async () => {
  const script = (await app.inject('/main.js')).body;
  assert.ok(script.includes("import { comparisonSections, DECISION_NOTE, verdictLabel } from '/comparison.js';"));
  assert.ok(script.includes("item.append(compareBlock(offer));"));
  assert.ok(script.includes("element('button', 'Comparer')"));
  // Sans profil : bouton désactivé, relié au message qui explique quoi faire.
  assert.match(script, /if \(!profile\.available\) \{\s+compareButton\.disabled = true;/);
  assert.ok(script.includes("compareButton.setAttribute('aria-describedby', 'compare-info');"));
  assert.ok(script.includes('compareInfo.textContent = profile.available ? \'\' : profile.message;'));
  assert.ok(script.includes("fetch(`/offers/${offer.id}/compare`, { method: 'POST' })"));
  // « Correspond » et « Manque » en listes <ul>, chaque point écrit avec textContent.
  assert.ok(script.includes("points.append(element('li', point))"));

  const page = (await app.inject('/')).body;
  assert.ok(page.includes('<p id="compare-info" class="hint" hidden></p>'));
});
