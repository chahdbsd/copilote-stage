import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as errors from '@mistralai/mistralai/models/errors';
import { createExtractor, createExtractorFromEnv, PROVIDERS, SCHEMA } from '../src/extract.js';

// Faux client Mistral : aucun appel réseau, aucune clé.
function fakeMistral(...answers) {
  const calls = [];
  return {
    calls,
    chat: {
      async complete(params, options) {
        calls.push({ params, options });
        const answer = answers[Math.min(calls.length, answers.length) - 1];
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  };
}

const reply = (content, finishReason = 'stop') => ({
  choices: [{ index: 0, finishReason, message: { role: 'assistant', content } }],
});

function httpError(status) {
  return new errors.SDKError(`HTTP ${status}`, {
    response: new Response('', { status }),
    request: new Request('https://api.mistral.test/v1/chat/completions'),
    body: '',
  });
}

const annonce = 'Société Exemple recrute un stagiaire data à Tours pour 6 mois. Python et SQL.';
const fields = {
  company: 'Société Exemple',
  title: 'Stagiaire data',
  city: 'Tours',
  start_date: 'non précisé',
  duration: '6 mois',
  missions: 'non précisé',
  technologies: 'Python, SQL',
  tools: 'non précisé',
};

const extractorWith = (client, options = {}) => createExtractor({
  provider: 'mistral', client, retryDelayMs: 0, ...options,
});

test('mistral : choisi par LLM_PROVIDER, message clair sans clé', async () => {
  await assert.rejects(
    createExtractorFromEnv({ LLM_PROVIDER: 'mistral' })(annonce),
    /fournisseur choisi est Mistral \(LLM_PROVIDER=mistral\)\. Ajoute MISTRAL_API_KEY/,
  );
});

test('mistral : envoie l\'annonce avec le schéma JSON imposé et renvoie les champs', async () => {
  const client = fakeMistral(reply(JSON.stringify(fields)));
  assert.deepEqual(await extractorWith(client)(annonce), fields);

  const [{ params, options }] = client.calls;
  assert.equal(params.model, PROVIDERS.mistral.defaultModel);
  assert.deepEqual(params.responseFormat, {
    type: 'json_schema',
    jsonSchema: { name: 'offre', schemaDefinition: SCHEMA, strict: true },
  });
  assert.equal(params.messages[0].role, 'system');
  assert.match(params.messages[0].content, /N'invente rien/);
  assert.deepEqual(params.messages[1], { role: 'user', content: `<annonce>\n${annonce}\n</annonce>` });
  assert.ok(options.signal instanceof AbortSignal);
  assert.deepEqual(options.retries, { strategy: 'none' });
});

test('mistral : lit aussi une réponse découpée en morceaux, et MISTRAL_MODEL', async () => {
  const json = JSON.stringify(fields);
  const client = fakeMistral(reply([
    { type: 'text', text: json.slice(0, 20) },
    { type: 'text', text: json.slice(20) },
  ]));
  assert.deepEqual(await extractorWith(client, { model: 'autre-modele' })(annonce), fields);
  assert.equal(client.calls[0].params.model, 'autre-modele');
});

test('mistral : même contrôle anti-invention', async () => {
  const client = fakeMistral(reply(JSON.stringify({ ...fields, company: 'Autre Société', tools: 'Excel' })));
  const result = await extractorWith(client)(annonce);
  assert.equal(result.company, 'non précisé');
  assert.equal(result.tools, 'non précisé');
});

test('mistral : erreurs traduites avec le nom du fournisseur', async () => {
  const cases = [
    [httpError(401), 502, /MISTRAL_API_KEY a été refusée par Mistral/, 1],
    [httpError(404), 502, /Mistral a refusé la demande\. Vérifie le modèle choisi \(MISTRAL_MODEL\)/, 1],
    [httpError(429), 503, /Trop de demandes envoyées à Mistral/, 2],
    [httpError(503), 503, /Mistral est indisponible/, 2],
    [new errors.ConnectionError('réseau coupé'), 503, /Impossible de joindre Mistral/, 2],
    [new errors.RequestTimeoutError('trop long'), 504, /Mistral a mis trop de temps/, 2],
  ];
  for (const [error, status, message, calls] of cases) {
    const client = fakeMistral(error);
    await assert.rejects(extractorWith(client, { apiKey: 'cle-factice-de-test' })(annonce), (err) => {
      assert.equal(err.statusCode, status, error.message);
      assert.match(err.message, message);
      assert.doesNotMatch(err.message, /cle-factice-de-test/);
      return true;
    });
    assert.equal(client.calls.length, calls, error.message);
  }
});

test('mistral : réponse coupée ou vide (502)', async () => {
  for (const answer of [reply('{"company":', 'length'), reply('{}', 'model_length'), reply(null)]) {
    await assert.rejects(extractorWith(fakeMistral(answer))(annonce), { statusCode: 502 });
  }
});
