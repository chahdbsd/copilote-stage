import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@google/genai';
import { createExtractor, createExtractorFromEnv, PROVIDERS, SCHEMA } from '../src/extract.js';

// Faux client Gemini : aucun appel réseau, aucune clé.
function fakeGemini(...answers) {
  const calls = [];
  return {
    calls,
    models: {
      async generateContent(params) {
        calls.push(params);
        const answer = answers[Math.min(calls.length, answers.length) - 1];
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  };
}

const reply = (parts, finishReason = 'STOP') => ({
  candidates: [{ finishReason, content: { role: 'model', parts } }],
});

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
  provider: 'gemini', client, retryDelayMs: 0, ...options,
});

test('gemini est le fournisseur par défaut', async () => {
  for (const env of [{}, { LLM_PROVIDER: '' }]) {
    await assert.rejects(
      createExtractorFromEnv(env)(annonce),
      /fournisseur choisi est Gemini \(LLM_PROVIDER=gemini\)\. Ajoute GEMINI_API_KEY/,
    );
  }
});

test('gemini : choisi par LLM_PROVIDER, message clair sans clé', async () => {
  await assert.rejects(
    createExtractorFromEnv({ LLM_PROVIDER: 'gemini' })(annonce),
    /fournisseur choisi est Gemini \(LLM_PROVIDER=gemini\)\. Ajoute GEMINI_API_KEY/,
  );
});

test('gemini : envoie l\'annonce avec le schéma JSON imposé et renvoie les champs', async () => {
  const client = fakeGemini(reply([{ text: JSON.stringify(fields) }]));
  assert.deepEqual(await extractorWith(client)(annonce), fields);

  const [params] = client.calls;
  assert.equal(params.model, PROVIDERS.gemini.defaultModel);
  assert.deepEqual(params.contents, [{ role: 'user', parts: [{ text: `<annonce>\n${annonce}\n</annonce>` }] }]);
  assert.match(params.config.systemInstruction, /N'invente rien/);
  assert.equal(params.config.responseMimeType, 'application/json');
  assert.deepEqual(params.config.responseJsonSchema, SCHEMA);
  assert.ok(params.config.abortSignal instanceof AbortSignal);
});

test('gemini : ignore les parties « réflexion », et GEMINI_MODEL', async () => {
  const client = fakeGemini(reply([
    { text: 'Je réfléchis…', thought: true },
    { text: JSON.stringify(fields) },
  ]));
  assert.deepEqual(await extractorWith(client, { model: 'autre-modele' })(annonce), fields);
  assert.equal(client.calls[0].model, 'autre-modele');
});

test('gemini : même contrôle anti-invention', async () => {
  const client = fakeGemini(reply([{ text: JSON.stringify({ ...fields, city: 'Lyon', technologies: 'Python, Rust' }) }]));
  const result = await extractorWith(client)(annonce);
  assert.equal(result.city, 'non précisé');
  assert.equal(result.technologies, 'Python');
});

test('gemini : erreurs traduites avec le nom du fournisseur', async () => {
  const cases = [
    [new ApiError({ message: 'API key not valid', status: 400 }), 502, /Gemini a refusé la demande/, 1],
    [new ApiError({ message: 'forbidden', status: 403 }), 502, /GEMINI_API_KEY a été refusée par Gemini/, 1],
    [new ApiError({ message: 'quota', status: 429 }), 503, /Trop de demandes envoyées à Gemini/, 2],
    [new ApiError({ message: 'overloaded', status: 503 }), 503, /Gemini est indisponible/, 2],
    [new TypeError('fetch failed'), 503, /Impossible de joindre Gemini/, 2],
  ];
  for (const [error, status, message, calls] of cases) {
    const client = fakeGemini(error);
    await assert.rejects(extractorWith(client, { apiKey: 'cle-factice-de-test' })(annonce), (err) => {
      assert.equal(err.statusCode, status, error.message);
      assert.match(err.message, message);
      assert.doesNotMatch(err.message, /cle-factice-de-test/);
      return true;
    });
    assert.equal(client.calls.length, calls, error.message);
  }
});

test('gemini : contenu bloqué (422), réponse coupée ou vide (502)', async () => {
  await assert.rejects(extractorWith(fakeGemini({ promptFeedback: { blockReason: 'SAFETY' } }))(annonce), { statusCode: 422 });
  await assert.rejects(extractorWith(fakeGemini(reply([], 'SAFETY')))(annonce), { statusCode: 422 });
  await assert.rejects(extractorWith(fakeGemini(reply([{ text: '{"a"' }], 'MAX_TOKENS')))(annonce), { statusCode: 502 });
  await assert.rejects(extractorWith(fakeGemini({ candidates: [] }))(annonce), { statusCode: 502 });
});
