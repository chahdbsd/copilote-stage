import { test } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { createExtractor, DEFAULT_MODEL, ExtractionError, NOT_SPECIFIED } from '../src/extract.js';

// Aucun appel réseau : un faux client répond à la place de l'API.
function fakeClient(answer) {
  const calls = [];
  return {
    calls,
    messages: {
      async create(params) {
        calls.push(params);
        if (answer instanceof Error) throw answer;
        return typeof answer === 'function' ? answer(params) : answer;
      },
    },
  };
}

const reply = (fields, stopReason = 'end_turn') => ({
  stop_reason: stopReason,
  content: [{ type: 'text', text: JSON.stringify(fields) }],
});

const annonce = `Société Exemple recrute un stagiaire développeur web à Orléans.
Début : 1er mars 2027, pour 6 mois. Missions : créer des tableaux de bord.
Technologies : React, Node.js et PostgreSQL. Outils : Git et Figma.`;

const complete = {
  company: 'Société Exemple',
  title: 'Stagiaire développeur web',
  city: 'Orléans',
  start_date: '2027-03-01',
  duration: '6 mois',
  missions: 'Créer des tableaux de bord.',
  technologies: 'React, Node.js, PostgreSQL',
  tools: 'Git, Figma',
};

test('envoie l\'annonce au modèle avec un format JSON imposé et renvoie les champs', async () => {
  const client = fakeClient(reply(complete));
  const fields = await createExtractor({ client })(annonce);

  assert.deepEqual(fields, complete);
  const [params] = client.calls;
  assert.equal(params.model, DEFAULT_MODEL);
  assert.equal(params.output_config.format.type, 'json_schema');
  assert.deepEqual(params.output_config.format.schema.required, Object.keys(complete));
  assert.equal(params.messages[0].content, `<annonce>\n${annonce}\n</annonce>`);
  assert.match(params.system, /N'invente rien/);
});

test('ANTHROPIC_MODEL remplace le modèle par défaut', async () => {
  const client = fakeClient(reply(complete));
  await createExtractor({ client, model: 'autre-modele' })(annonce);
  assert.equal(client.calls[0].model, 'autre-modele');
});

test('une information absente vaut « non précisé »', async () => {
  const client = fakeClient(reply({ ...complete, city: '', duration: 'Non précisé', tools: '  ' }));
  const fields = await createExtractor({ client })(annonce);
  assert.equal(fields.city, NOT_SPECIFIED);
  assert.equal(fields.duration, NOT_SPECIFIED);
  assert.equal(fields.tools, NOT_SPECIFIED);

  const missing = await createExtractor({ client: fakeClient(reply({ company: 'Société Exemple' })) })(annonce);
  assert.equal(missing.title, NOT_SPECIFIED);
});

test('écarte une entreprise, une ville ou une technologie absente de l\'annonce', async () => {
  const client = fakeClient(reply({
    ...complete,
    company: 'Entreprise Inventée',
    city: 'Paris',
    technologies: 'React, Kubernetes',
    tools: 'Jira',
  }));
  const fields = await createExtractor({ client })(annonce);
  assert.equal(fields.company, NOT_SPECIFIED);
  assert.equal(fields.city, NOT_SPECIFIED);
  assert.equal(fields.technologies, 'React');
  assert.equal(fields.tools, NOT_SPECIFIED);
});

test('reconnaît les noms écrits autrement (majuscules, accents)', async () => {
  const client = fakeClient(reply({ ...complete, company: 'SOCIETE EXEMPLE', city: 'orleans' }));
  const fields = await createExtractor({ client })(annonce);
  assert.equal(fields.company, 'SOCIETE EXEMPLE');
  assert.equal(fields.city, 'orleans');
});

test('sans clé, un message clair et aucun appel', async () => {
  const extract = createExtractor({ apiKey: undefined });
  await assert.rejects(extract(annonce), (err) => {
    assert.ok(err instanceof ExtractionError);
    assert.equal(err.statusCode, 503);
    assert.match(err.message, /ANTHROPIC_API_KEY/);
    return true;
  });
});

test('traduit les erreurs de l\'API en messages clairs, sans la clé', async () => {
  const cases = [
    [new Anthropic.APIConnectionTimeoutError(), 504, /trop de temps/],
    [new Anthropic.APIConnectionError({ message: 'réseau coupé' }), 503, /joindre/],
    [new Anthropic.AuthenticationError(401, undefined, 'invalid x-api-key', undefined), 502, /refusée/],
    [new Anthropic.RateLimitError(429, undefined, 'rate limited', undefined), 503, /Trop de demandes/],
    [new Anthropic.InternalServerError(529, undefined, 'overloaded', undefined), 503, /indisponible/],
    [new Error('inattendue'), 502, /échoué/],
  ];
  for (const [error, status, message] of cases) {
    const extract = createExtractor({ apiKey: 'cle-factice-de-test', client: fakeClient(error) });
    await assert.rejects(extract(annonce), (err) => {
      assert.equal(err.statusCode, status, error.constructor.name);
      assert.match(err.message, message);
      assert.doesNotMatch(err.message, /cle-factice-de-test/);
      return true;
    });
  }
});

test('refus, réponse coupée ou illisible : erreur claire', async () => {
  const cases = [
    [{ stop_reason: 'refusal', content: [] }, 422],
    [reply(complete, 'max_tokens'), 502],
    [{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'pas du JSON' }] }, 502],
  ];
  for (const [answer, status] of cases) {
    await assert.rejects(createExtractor({ client: fakeClient(answer) })(annonce), { statusCode: status });
  }
});
