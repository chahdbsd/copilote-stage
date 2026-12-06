import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';
import { createTempDatabase } from './helpers/temp-db.js';

let temp;
let app;

before(async () => {
  temp = await createTempDatabase();
  app = buildApp(temp.db);
});

beforeEach(() => temp.db.query('TRUNCATE offers'));

after(async () => {
  await app.close();
  await temp.drop();
});

const post = (payload) => app.inject({ method: 'POST', url: '/offers', payload });
const list = async () => (await app.inject('/offers')).json();

test('ajoute une offre (201), ville vide par défaut', async () => {
  const res = await post({ company: 'Société Exemple', title: 'Stage Développeur Web' });

  assert.equal(res.statusCode, 201);
  assert.equal(res.json().company, 'Société Exemple');
  assert.equal(res.json().city, '');
  assert.equal(res.json().status, 'a_postuler');
  assert.equal(res.json().applied_at, null);
});

test('enregistre et relit les détails de suivi', async () => {
  const details = {
    company: 'Exemple',
    title: 'Stage data',
    missions: 'Tableaux de bord',
    technologies: 'Python, SQL',
    tools: 'Git',
    start_date: '2027-03-01',
    duration: '6 mois',
    notes: 'Relancer en janvier',
    status: 'entretien',
    applied_at: '2026-11-20',
  };
  const res = await post(details);
  assert.equal(res.statusCode, 201);

  const [saved] = await list();
  for (const [key, value] of Object.entries(details)) assert.equal(saved[key], value, key);
});

test('refuse une date ou un statut invalide (400)', async () => {
  for (const extra of [{ start_date: '01/03/2027' }, { applied_at: '2026-13-01' }, { status: 'perdu' }]) {
    const res = await post({ company: 'Exemple', title: 'Stage', ...extra });
    assert.equal(res.statusCode, 400, JSON.stringify(extra));
  }
  assert.deepEqual(await list(), []);
});

test('refuse la même offre écrite autrement (409) et ne la liste qu\'une fois', async () => {
  const first = await post({
    company: 'Société Exemple',
    title: 'Stage Développeur Web (H/F)',
    city: 'Orléans',
  });
  const second = await post({
    company: 'SOCIETE  EXEMPLE',
    title: 'stage développeur-web F/H',
    city: 'orleans',
  });

  assert.equal(first.statusCode, 201);
  assert.equal(second.statusCode, 409);

  const offers = await list();
  assert.equal(offers.length, 1);
  assert.equal(offers[0].title, 'Stage Développeur Web (H/F)');
});

test('refuse une entreprise ou un intitulé absent ou vide après normalisation (400)', async () => {
  const invalidOffers = [
    { title: 'Stage' },
    { company: 'Exemple' },
    { company: ' - ', title: 'Stage' },
    { company: 'Exemple', title: '(H/F)' },
  ];

  for (const offer of invalidOffers) {
    const res = await post(offer);
    assert.equal(res.statusCode, 400, JSON.stringify(offer));
  }
  assert.deepEqual(await list(), []);
});

test('distingue C, C++ et C#', async () => {
  for (const title of ['Stage C', 'Stage C++', 'Stage C#']) {
    const res = await post({ company: 'Exemple', title });
    assert.equal(res.statusCode, 201, title);
  }
  assert.equal((await list()).length, 3);
});
