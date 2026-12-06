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

const todayInParis = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date());

async function addOffer(extra = {}) {
  const res = await app.inject({
    method: 'POST',
    url: '/offers',
    payload: { company: 'Exemple', title: `Stage ${Math.random()}`, ...extra },
  });
  assert.equal(res.statusCode, 201);
  return res.json();
}

const setStatus = (id, status) => app.inject({
  method: 'PATCH',
  url: `/offers/${id}/status`,
  payload: { status },
});

test('passer à « postulé » remplit la date de candidature du jour', async () => {
  const offer = await addOffer();
  const res = await setStatus(offer.id, 'postule');

  assert.equal(res.statusCode, 200);
  assert.equal(res.json().status, 'postule');
  assert.equal(res.json().applied_at, todayInParis());
});

test('une date de candidature déjà saisie n\'est pas remplacée', async () => {
  const offer = await addOffer({ applied_at: '2026-10-02' });
  assert.equal((await setStatus(offer.id, 'postule')).json().applied_at, '2026-10-02');
  // Passer ensuite à « entretien » garde aussi la date.
  assert.equal((await setStatus(offer.id, 'entretien')).json().applied_at, '2026-10-02');
});

test('ajouter une offre déjà « postulé » remplit aussi la date', async () => {
  const offer = await addOffer({ status: 'postule' });
  assert.equal(offer.applied_at, todayInParis());
});

test('les autres statuts ne remplissent pas la date', async () => {
  const offer = await addOffer();
  for (const status of ['entretien', 'refuse', 'accepte', 'a_postuler']) {
    const res = await setStatus(offer.id, status);
    assert.equal(res.statusCode, 200, status);
    assert.equal(res.json().applied_at, null, status);
  }
});

test('refuse un statut inconnu (400) sans rien modifier', async () => {
  const offer = await addOffer();
  for (const status of ['perdu', '', null]) {
    assert.equal((await setStatus(offer.id, status)).statusCode, 400, String(status));
  }
  const missing = await app.inject({ method: 'PATCH', url: `/offers/${offer.id}/status`, payload: {} });
  assert.equal(missing.statusCode, 400);

  const [saved] = (await app.inject('/offers')).json();
  assert.equal(saved.status, 'a_postuler');
});

test('renvoie 404 pour une offre qui n\'existe pas, 400 pour un id invalide', async () => {
  assert.equal((await setStatus(999999, 'postule')).statusCode, 404);
  assert.equal((await setStatus('abc', 'postule')).statusCode, 400);
  assert.equal((await setStatus(99999999999, 'postule')).statusCode, 400);
});
