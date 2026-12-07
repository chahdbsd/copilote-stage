import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import Anthropic from '@anthropic-ai/sdk';
import { buildApp } from '../src/app.js';
import { createExtractor, NOT_SPECIFIED } from '../src/extract.js';

// La base vaut null : la moindre écriture ferait échouer le test.
// Le modèle est remplacé par une fonction : aucun appel réseau, aucune clé.
function appWith(extractOffer) {
  const logs = [];
  const stream = new Writable({
    write(chunk, encoding, done) {
      logs.push(chunk.toString());
      done();
    },
  });
  return { app: buildApp(null, { logger: { level: 'info', stream } }, { extractOffer }), logs };
}

const analyze = (app, payload) => app.inject({ method: 'POST', url: '/offers/analyze', payload });

const fields = {
  company: 'Société Exemple',
  title: 'Stage développeur web',
  city: NOT_SPECIFIED,
  start_date: '2027-03-01',
  duration: '6 mois',
  missions: 'Créer des tableaux de bord.',
  technologies: 'React',
  tools: NOT_SPECIFIED,
};

test('renvoie les champs extraits et le lien, sans rien enregistrer', async () => {
  const received = [];
  const { app } = appWith(async (text) => {
    received.push(text);
    return fields;
  });

  const res = await analyze(app, { text: '  Texte de l\'annonce  ', url: 'https://exemple.test/offre' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ...fields, url: 'https://exemple.test/offre' });
  assert.deepEqual(received, ["Texte de l'annonce"]);

  const withoutUrl = await analyze(app, { text: 'Annonce' });
  assert.equal(withoutUrl.json().url, '');
});

test('refuse un texte vide, trop long ou un lien invalide (400) sans appeler l\'IA', async () => {
  let calls = 0;
  const { app } = appWith(async () => {
    calls += 1;
    return fields;
  });

  const empty = await analyze(app, { text: '   ' });
  assert.equal(empty.statusCode, 400);
  assert.match(empty.json().message, /Colle le texte/);

  const long = await analyze(app, { text: 'a'.repeat(20_001) });
  assert.equal(long.statusCode, 400);
  assert.match(long.json().message, /trop longue \(20001 caractères, 20000 au maximum\)/);

  assert.equal((await analyze(app, {})).statusCode, 400);
  assert.equal((await analyze(app, { text: 'Annonce', url: 'javascript:alert(1)' })).statusCode, 400);
  assert.equal(calls, 0);
});

test('sans clé configurée : 503 avec un message qui nomme le fournisseur', async () => {
  const { app } = appWith(createExtractor({ provider: 'anthropic' }));
  const res = await analyze(app, { text: 'Annonce' });
  assert.equal(res.statusCode, 503);
  assert.match(res.json().message, /fournisseur choisi est Anthropic.*Ajoute ANTHROPIC_API_KEY dans le fichier \.env/);
});

test('API indisponible ou trop lente : message clair, sans clé ni annonce dans les journaux', async () => {
  const cases = [
    [new Anthropic.APIConnectionTimeoutError(), 504],
    [new Anthropic.APIConnectionError({ message: 'réseau coupé' }), 503],
    [new Anthropic.AuthenticationError(401, undefined, 'invalid x-api-key', undefined), 502],
  ];
  for (const [error, status] of cases) {
    const client = { messages: { create: async () => { throw error; } } };
    const { app, logs } = appWith(createExtractor({
      provider: 'anthropic', apiKey: 'cle-factice-de-test', client, retryDelayMs: 0,
    }));

    const res = await analyze(app, { text: 'Annonce confidentielle XYZ' });
    assert.equal(res.statusCode, status);
    assert.ok(res.json().message.length > 10);
    assert.doesNotMatch(res.body, /cle-factice-de-test/);

    const journal = logs.join('');
    assert.match(journal, /analyse impossible/);
    assert.doesNotMatch(journal, /cle-factice-de-test/);
    assert.doesNotMatch(journal, /confidentielle XYZ/);
  }
});
