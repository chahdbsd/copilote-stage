import { test } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import {
  createExtractor, createExtractorFromEnv, ExtractionError, NOT_SPECIFIED, PROVIDERS, SCHEMA,
} from '../src/extract.js';

// Aucun appel réseau : un faux client répond à la place de l'API.
// answers : une réponse (ou une erreur) par appel ; la dernière se répète.
function fakeAnthropic(...answers) {
  const calls = [];
  return {
    calls,
    messages: {
      async create(params, options) {
        calls.push({ params, options });
        const answer = answers[Math.min(calls.length, answers.length) - 1];
        if (answer instanceof Error) throw answer;
        return typeof answer === 'function' ? answer(params, options) : answer;
      },
    },
  };
}

const reply = (fields, stopReason = 'end_turn') => ({
  stop_reason: stopReason,
  content: [{ type: 'text', text: JSON.stringify(fields) }],
});

const extractorWith = (client, options = {}) => createExtractor({
  provider: 'anthropic', client, retryDelayMs: 0, ...options,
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

test('anthropic : envoie l\'annonce avec le format JSON imposé et renvoie les champs', async () => {
  const client = fakeAnthropic(reply(complete));
  const fields = await extractorWith(client)(annonce);

  assert.deepEqual(fields, complete);
  const [{ params, options }] = client.calls;
  assert.equal(params.model, PROVIDERS.anthropic.defaultModel);
  assert.deepEqual(params.output_config.format, { type: 'json_schema', schema: SCHEMA });
  assert.equal(params.messages[0].content, `<annonce>\n${annonce}\n</annonce>`);
  assert.match(params.system, /N'invente rien/);
  assert.ok(options.signal instanceof AbortSignal);
  assert.equal(options.maxRetries, 0);
});

test('le modèle choisi remplace le modèle par défaut', async () => {
  const client = fakeAnthropic(reply(complete));
  await extractorWith(client, { model: 'autre-modele' })(annonce);
  assert.equal(client.calls[0].params.model, 'autre-modele');
});

test('une information absente vaut « non précisé »', async () => {
  const client = fakeAnthropic(reply({ ...complete, city: '', duration: 'Non précisé', tools: '  ' }));
  const fields = await extractorWith(client)(annonce);
  assert.equal(fields.city, NOT_SPECIFIED);
  assert.equal(fields.duration, NOT_SPECIFIED);
  assert.equal(fields.tools, NOT_SPECIFIED);

  const missing = await extractorWith(fakeAnthropic(reply({ company: 'Société Exemple' })))(annonce);
  assert.equal(missing.title, NOT_SPECIFIED);
});

test('écarte une entreprise, une ville ou une technologie absente de l\'annonce', async () => {
  const client = fakeAnthropic(reply({
    ...complete,
    company: 'Entreprise Inventée',
    city: 'Paris',
    technologies: 'React, Kubernetes',
    tools: 'Jira',
  }));
  const fields = await extractorWith(client)(annonce);
  assert.equal(fields.company, NOT_SPECIFIED);
  assert.equal(fields.city, NOT_SPECIFIED);
  assert.equal(fields.technologies, 'React');
  assert.equal(fields.tools, NOT_SPECIFIED);
});

test('annonce sans titre : un intitulé inventé devient « non précisé »', async () => {
  const sansTitre = `Société Exemple, Orléans. Tu rejoins l'équipe produit pendant 6 mois.
Missions : créer des tableaux de bord avec React.`;
  const client = fakeAnthropic(reply({ ...complete, title: 'Stagiaire développeur front-end' }));
  const fields = await extractorWith(client)(sansTitre);
  assert.equal(fields.title, NOT_SPECIFIED);
  assert.equal(fields.company, 'Société Exemple');
  assert.match(client.calls[0].params.system, /intitulé du poste doit être recopié mot pour mot/i);

  // Un intitulé présent dans le texte, même écrit autrement, est gardé.
  const kept = await extractorWith(fakeAnthropic(reply({ ...complete, title: 'STAGIAIRE DEVELOPPEUR WEB' })))(annonce);
  assert.equal(kept.title, 'STAGIAIRE DEVELOPPEUR WEB');
});

test('les missions sont des lignes courtes à tirets, tirées de l\'annonce', async () => {
  const missions = '- Créer des tableaux de bord\n- Présenter les résultats';
  const client = fakeAnthropic(reply({ ...complete, missions }));
  const fields = await extractorWith(client)(annonce);
  assert.equal(fields.missions, missions);

  const { system, output_config: { format } } = client.calls[0].params;
  assert.match(system, /missions sont écrites une par ligne, en lignes courtes qui commencent chacune par « - », et viennent toutes du texte de l'annonce/);
  assert.match(system, /N'invente rien/);
  assert.match(format.schema.properties.missions.description, /une par ligne.*commence par « - »/);
});

test('reconnaît les noms écrits autrement (majuscules, accents)', async () => {
  const client = fakeAnthropic(reply({ ...complete, company: 'SOCIETE EXEMPLE', city: 'orleans' }));
  const fields = await extractorWith(client)(annonce);
  assert.equal(fields.company, 'SOCIETE EXEMPLE');
  assert.equal(fields.city, 'orleans');
});

test('sans clé, le message nomme le fournisseur choisi et sa variable', async () => {
  for (const [name, provider] of Object.entries(PROVIDERS)) {
    await assert.rejects(createExtractor({ provider: name })(annonce), (err) => {
      assert.ok(err instanceof ExtractionError);
      assert.equal(err.statusCode, 503);
      assert.match(err.message, new RegExp(`le fournisseur choisi est ${provider.label}`));
      assert.match(err.message, new RegExp(`Ajoute ${provider.keyVariable}`));
      return true;
    });
  }
});

test('lit LLM_PROVIDER dans l\'environnement et refuse un fournisseur inconnu', async () => {
  await assert.rejects(
    createExtractorFromEnv({ LLM_PROVIDER: ' Anthropic ' })(annonce),
    /fournisseur choisi est Anthropic \(LLM_PROVIDER=anthropic\)\. Ajoute ANTHROPIC_API_KEY/,
  );
  await assert.rejects(
    createExtractorFromEnv({ LLM_PROVIDER: 'inconnu' })(annonce),
    /LLM_PROVIDER vaut « inconnu » : choisis/,
  );
});

test('traduit les erreurs en messages clairs qui nomment le fournisseur, sans la clé', async () => {
  const cases = [
    [new Anthropic.APIConnectionTimeoutError(), 504, /Anthropic a mis trop de temps/],
    [new Anthropic.APIConnectionError({ message: 'réseau coupé' }), 503, /Impossible de joindre Anthropic/],
    [new Anthropic.AuthenticationError(401, undefined, 'invalid x-api-key', undefined), 502, /ANTHROPIC_API_KEY a été refusée par Anthropic/],
    [new Anthropic.RateLimitError(429, undefined, 'rate limited', undefined), 503, /Trop de demandes envoyées à Anthropic/],
    [new Anthropic.InternalServerError(529, undefined, 'overloaded', undefined), 503, /Anthropic est indisponible/],
    [new Anthropic.NotFoundError(404, undefined, 'model not found', undefined), 502, /ANTHROPIC_MODEL/],
    [new Error('inattendue'), 502, /échoué/],
  ];
  for (const [error, status, message] of cases) {
    const extract = extractorWith(fakeAnthropic(error), { apiKey: 'cle-factice-de-test' });
    await assert.rejects(extract(annonce), (err) => {
      assert.equal(err.statusCode, status, error.constructor.name);
      assert.match(err.message, message);
      assert.doesNotMatch(err.message, /cle-factice-de-test/);
      return true;
    });
  }
});

test('une erreur passagère est réessayée une seule fois', async () => {
  const network = new Anthropic.APIConnectionError({ message: 'réseau coupé' });

  const recovered = fakeAnthropic(network, reply(complete));
  assert.deepEqual(await extractorWith(recovered)(annonce), complete);
  assert.equal(recovered.calls.length, 2);

  const down = fakeAnthropic(network);
  await assert.rejects(extractorWith(down)(annonce), { statusCode: 503 });
  assert.equal(down.calls.length, 2);

  const refused = fakeAnthropic(new Anthropic.AuthenticationError(401, undefined, 'x', undefined));
  await assert.rejects(extractorWith(refused)(annonce), { statusCode: 502 });
  assert.equal(refused.calls.length, 1);
});

test('coupe un appel trop long et le signale (504)', async () => {
  // Le faux client ne répond jamais : seul le délai maximum l'arrête.
  const client = fakeAnthropic((params, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Anthropic.APIUserAbortError()));
  }));
  const started = Date.now();
  await assert.rejects(extractorWith(client, { timeoutMs: 30 })(annonce), { statusCode: 504 });
  assert.equal(client.calls.length, 2);
  assert.ok(Date.now() - started < 1000);
});

test('refus, réponse coupée ou illisible : erreur claire, sans nouvelle tentative', async () => {
  const cases = [
    [{ stop_reason: 'refusal', content: [] }, 422],
    [reply(complete, 'max_tokens'), 502],
    [{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'pas du JSON' }] }, 502],
  ];
  for (const [answer, status] of cases) {
    const client = fakeAnthropic(answer);
    await assert.rejects(extractorWith(client)(annonce), { statusCode: status });
    assert.equal(client.calls.length, 1);
  }
});
