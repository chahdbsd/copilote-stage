import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AiError, createLlm, llmOptionsFromEnv } from '../src/llm.js';
import { appearsIn, simplify } from '../src/match.js';

// Faux client Anthropic : aucun appel réseau, aucune clé.
function fakeAnthropic(answer) {
  const calls = [];
  return {
    calls,
    messages: {
      async create(params) {
        calls.push(params);
        return answer;
      },
    },
  };
}

const wording = {
  refusal: (label) => `${label} refuse ce test.`,
  truncated: 'Coupé.',
  failed: 'Échec.',
  unreadable: 'Illisible.',
};

const schema = { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] };

test('envoie la demande et renvoie l\'objet JSON de la réponse', async () => {
  const client = fakeAnthropic({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":true}' }] });
  const generateJson = createLlm({ provider: 'anthropic', client, retryDelayMs: 0 });
  assert.deepEqual(await generateJson({ system: 'Système', prompt: 'Demande', schema, maxTokens: 100 }, wording), { ok: true });
  assert.equal(client.calls[0].system, 'Système');
  assert.deepEqual(client.calls[0].output_config.format, { type: 'json_schema', schema });
});

test('chaque usage choisit ses messages pour un refus ou une réponse illisible', async () => {
  const refused = createLlm({ provider: 'anthropic', client: fakeAnthropic({ stop_reason: 'refusal', content: [] }) });
  await assert.rejects(refused({ system: '', prompt: '', schema }, wording), (err) => {
    assert.ok(err instanceof AiError);
    assert.equal(err.statusCode, 422);
    assert.equal(err.message, 'Anthropic refuse ce test.');
    return true;
  });

  const unreadable = createLlm({
    provider: 'anthropic',
    client: fakeAnthropic({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'pas du JSON' }] }),
  });
  await assert.rejects(unreadable({ system: '', prompt: '', schema }, wording), { statusCode: 502, message: 'Illisible.' });
});

test('lit le fournisseur, sa clé et son modèle dans l\'environnement', () => {
  assert.deepEqual(
    llmOptionsFromEnv({ LLM_PROVIDER: ' Mistral ', MISTRAL_API_KEY: 'cle-factice', MISTRAL_MODEL: 'modele' }),
    { provider: 'mistral', apiKey: 'cle-factice', model: 'modele' },
  );
  assert.equal(llmOptionsFromEnv({}).provider, 'gemini');
});

test('compare les mots sans tenir compte des majuscules ni des accents', () => {
  const text = simplify('Stage à Orléans : Python, C# et Node.js.');
  assert.ok(appearsIn('orleans', text));
  assert.ok(appearsIn('C#', text));
  assert.ok(appearsIn('NODE JS', text));
  assert.ok(!appearsIn('Java', text));
  // Un mot vide ou réduit à de la ponctuation n'est jamais « trouvé ».
  assert.ok(!appearsIn('', text));
  assert.ok(!appearsIn(' - ', text));
});
