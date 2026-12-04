import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { buildApp } from '../src/app.js';
import { createPool } from '../src/db.js';

// Base temporaire, créée puis supprimée à chaque lancement :
// la base de développement n'est jamais utilisée.
const testDatabase = `copilote_test_${randomBytes(6).toString('hex')}`;
const admin = createPool('postgres');
const db = createPool(testDatabase);
const app = buildApp(db);

before(async () => {
  await admin.query(`CREATE DATABASE ${testDatabase}`);
  await db.query(await readFile(new URL('../db/init.sql', import.meta.url), 'utf8'));
});

beforeEach(() => db.query('TRUNCATE offers'));

after(async () => {
  await app.close();
  await db.end();
  await admin.query(`DROP DATABASE IF EXISTS ${testDatabase}`);
  await admin.end();
});

const post = (payload) => app.inject({ method: 'POST', url: '/offers', payload });
const list = async () => (await app.inject('/offers')).json();

test('ajoute une offre (201), ville vide par défaut', async () => {
  const res = await post({ company: 'Société Exemple', title: 'Stage Développeur Web' });

  assert.equal(res.statusCode, 201);
  assert.equal(res.json().company, 'Société Exemple');
  assert.equal(res.json().city, '');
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
