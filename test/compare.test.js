import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import Anthropic from '@anthropic-ai/sdk';
import { buildApp } from '../src/app.js';
import { COMPARE_SCHEMA, createComparer, offerText, VERDICTS } from '../src/compare.js';
import { createTempDatabase } from './helpers/temp-db.js';

// Faux client Anthropic : aucun appel réseau, aucune clé.
function fakeAnthropic(...answers) {
  const calls = [];
  return {
    calls,
    messages: {
      async create(params) {
        calls.push(params);
        const answer = answers[Math.min(calls.length, answers.length) - 1];
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  };
}

const reply = (result) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(result) }] });
const comparerWith = (client) => createComparer({ provider: 'anthropic', client, retryDelayMs: 0 });

const offer = {
  id: 1,
  company: 'Société Exemple',
  title: 'Stage data',
  city: 'Tours',
  url: 'https://exemple.test/offre',
  missions: '- Créer des tableaux de bord\n- Automatiser des rapports',
  technologies: 'Python, SQL, Kubernetes',
  tools: 'Power BI',
  notes: 'Note personnelle à ne pas envoyer',
  duration: '6 mois',
  start_date: null,
};
const profile = '## Compétences et technologies maîtrisées\n- Python\n- SQL\n\n## Outils connus\n- Excel';

test('compare l\'offre et le profil, avec le format JSON imposé', async () => {
  const client = fakeAnthropic(reply({ matches: ['Python', 'SQL'], missing: ['Kubernetes', 'Power BI'], verdict: 'à voir' }));
  const result = await comparerWith(client)(offer, profile);

  assert.deepEqual(result, { verdict: 'à voir', matches: ['Python', 'SQL'], missing: ['Kubernetes', 'Power BI'] });
  const [params] = client.calls;
  assert.deepEqual(params.output_config.format, { type: 'json_schema', schema: COMPARE_SCHEMA });
  assert.deepEqual(COMPARE_SCHEMA.properties.verdict.enum, VERDICTS);
  assert.match(params.system, /N'invente rien/);
  assert.match(params.system, /aucune note, aucun pourcentage/);
  assert.match(params.system, /la décision de postuler appartient à la personne/);

  const prompt = params.messages[0].content;
  assert.ok(prompt.includes(`<offre>\n${offerText(offer)}\n</offre>`));
  assert.ok(prompt.includes(`<profil>\n${profile}\n</profil>`));
  // Les notes personnelles et le lien ne partent pas chez le fournisseur.
  assert.doesNotMatch(prompt, /Note personnelle/);
  assert.doesNotMatch(prompt, /exemple\.test/);
});

test('écarte tout point qui n\'est pas écrit dans l\'offre ou dans le profil', async () => {
  const client = fakeAnthropic(reply({
    matches: ['Python', 'python', 'Java', 'Excel', 'Kubernetes', '', 42],
    missing: ['Kubernetes', 'Docker', 'SQL', 'Power BI', 'Python'],
    verdict: 'bon match',
  }));
  const result = await comparerWith(client)(offer, profile);
  // Java : dans aucun des deux. Excel : seulement dans le profil. Docker : absent de l'offre.
  // Ces trois points sont écartés. Kubernetes, mal rangé par le modèle, va dans « manque » ;
  // SQL, mal rangé aussi, va dans « correspond ».
  assert.deepEqual(result.matches, ['Python', 'SQL']);
  assert.deepEqual(result.missing, ['Kubernetes', 'Power BI']);
  assert.deepEqual(Object.keys(result).sort(), ['matches', 'missing', 'verdict']);
});

// Défaut vu sur une vraie offre : JavaScript, écrit dans l'offre et dans le profil,
// n'apparaissait dans aucune liste. Chaque cause trouvée est testée.
const webOffer = { title: 'Stage web', technologies: 'JavaScript, React, Node.js, SQL', tools: 'Git' };
const webProfile = '## Compétences\n- JavaScript\n- SQL\n- Git';
const where = (result, item) => {
  if (result.matches.includes(item)) return 'correspond';
  return result.missing.includes(item) ? 'manque' : 'absent';
};

test('un point mal rangé par le modèle est déplacé, pas perdu', async () => {
  const client = fakeAnthropic(reply({ matches: ['SQL', 'React'], missing: ['JavaScript', 'Git'], verdict: 'à voir' }));
  const result = await comparerWith(client)(webOffer, webProfile);
  assert.equal(where(result, 'JavaScript'), 'correspond');
  assert.equal(where(result, 'Git'), 'correspond');
  assert.equal(where(result, 'React'), 'manque');
});

test('un point oublié par le modèle ou écrit autrement est repris de l\'offre', async () => {
  for (const answer of [
    { matches: ['SQL'], missing: ['React'] },
    { matches: ['JavaScript (ES6)', 'SQL'], missing: ['React'] },
    { matches: [], missing: [] },
  ]) {
    const result = await comparerWith(fakeAnthropic(reply({ ...answer, verdict: 'à voir' })))(webOffer, webProfile);
    assert.equal(where(result, 'JavaScript'), 'correspond', JSON.stringify(answer));
    assert.equal(where(result, 'Node.js'), 'manque', JSON.stringify(answer));
    // « JavaScript (ES6) » n'est pas écrit dans l'offre : il reste écarté.
    assert.ok(!result.matches.includes('JavaScript (ES6)'));
  }
});

test('la limite de points ne coupe plus les listes d\'une offre ordinaire', async () => {
  const many = Array.from({ length: 20 }, (_, i) => `Outil${i}`);
  const longOffer = { ...webOffer, tools: `Git, ${many.join(', ')}` };
  const client = fakeAnthropic(reply({ matches: [...many, 'JavaScript'], missing: [], verdict: 'à voir' }));
  const result = await comparerWith(client)(longOffer, `${webProfile}\n${many.join('\n')}`);
  assert.equal(where(result, 'JavaScript'), 'correspond');
  assert.equal(result.matches.length, 23);
});

test('une liste renvoyée en texte au lieu d\'un tableau est lue quand même', async () => {
  const client = fakeAnthropic(reply({ matches: 'JavaScript, SQL', missing: 'React', verdict: 'à voir' }));
  const result = await comparerWith(client)(webOffer, webProfile);
  assert.deepEqual(result.matches, ['JavaScript', 'SQL', 'Git']);
  assert.deepEqual(result.missing, ['React', 'Node.js']);
});

test('« non précisé » dans les technologies de l\'offre n\'est jamais un point', async () => {
  const client = fakeAnthropic(reply({ matches: [], missing: [], verdict: 'peu adapté' }));
  const result = await comparerWith(client)({ title: 'Stage', technologies: 'non précisé', tools: 'Non précisé' }, webProfile);
  assert.deepEqual([result.matches, result.missing], [[], []]);
});

test('un avis hors des trois choix, ou une note chiffrée, est refusé', async () => {
  for (const verdict of ['85 %', 'excellent', 8, undefined]) {
    const client = fakeAnthropic(reply({ matches: [], missing: [], verdict }));
    await assert.rejects(comparerWith(client)(offer, profile), { statusCode: 502, message: /illisible/ });
  }
});

test('tolère le pluriel simple : « APIs » dans l\'offre correspond à « API REST » du profil', async () => {
  const apiOffer = { title: 'Stage back-end', technologies: 'APIs, services, Docker' };
  const apiProfile = '## Compétences\n- API REST\n- Service web\n- Dockers';
  const client = fakeAnthropic(reply({ matches: ['APIs', 'services', 'Docker'], missing: ['APIs'], verdict: 'bon match' }));
  const result = await comparerWith(client)(apiOffer, apiProfile);
  // APIs = API, services = service, Docker = Dockers : tous présents dans le profil.
  assert.deepEqual(result.matches, ['APIs', 'services', 'Docker']);
  assert.deepEqual(result.missing, []);
});

test('le pluriel ne rapproche que des mots entiers : Java n\'est pas JavaScript', async () => {
  const javaOffer = { title: 'Stage', technologies: 'Java, API' };
  const javaProfile = '## Compétences\n- JavaScript\n- APIs';
  const client = fakeAnthropic(reply({ matches: ['Java', 'API'], missing: [], verdict: 'à voir' }));
  const result = await comparerWith(client)(javaOffer, javaProfile);
  assert.ok(result.matches.includes('API'));
  assert.ok(!result.matches.includes('Java'));
});

test('les erreurs du fournisseur gardent les messages clairs, sans la clé', async () => {
  const client = fakeAnthropic(new Anthropic.AuthenticationError(401, undefined, 'x', undefined));
  const compare = createComparer({ provider: 'anthropic', apiKey: 'cle-factice-de-test', client, retryDelayMs: 0 });
  await assert.rejects(compare(offer, profile), (err) => {
    assert.equal(err.statusCode, 502);
    assert.match(err.message, /ANTHROPIC_API_KEY a été refusée par Anthropic/);
    assert.doesNotMatch(err.message, /cle-factice-de-test/);
    return true;
  });
  const refused = fakeAnthropic({ stop_reason: 'refusal', content: [] });
  await assert.rejects(comparerWith(refused)(offer, profile), { statusCode: 422, message: /refusé de comparer/ });
  await assert.rejects(createComparer({ provider: 'gemini' })(offer, profile), { statusCode: 503, message: /GEMINI_API_KEY/ });
});

// Route POST /offers/:id/compare, sur une base temporaire.
let temp;
let dir;
let profilePath;

before(async () => {
  temp = await createTempDatabase();
  dir = await mkdtemp(join(tmpdir(), 'profil-'));
  profilePath = join(dir, 'profil.md');
});
beforeEach(async () => {
  await temp.db.query('TRUNCATE offers');
  await writeFile(profilePath, profile);
});
after(async () => {
  await temp.drop();
  await rm(dir, { recursive: true, force: true });
});

function appWith(compareOffer, path = profilePath) {
  const logs = [];
  const stream = new Writable({
    write(chunk, encoding, done) {
      logs.push(chunk.toString());
      done();
    },
  });
  const app = buildApp(temp.db, { logger: { level: 'info', stream } }, { compareOffer, profilePath: path });
  return { app, logs };
}

async function addOffer(app) {
  const res = await app.inject({ method: 'POST', url: '/offers', payload: { ...offer, id: undefined, start_date: undefined } });
  assert.equal(res.statusCode, 201, res.body);
  return res.json();
}

const compareRoute = (app, id) => app.inject({ method: 'POST', url: `/offers/${id}/compare` });

test('POST /offers/:id/compare renvoie la comparaison sans modifier l\'offre', async () => {
  const received = [];
  const { app } = appWith(async (saved, text) => {
    received.push({ saved, text });
    return { verdict: 'bon match', matches: ['Python'], missing: [] };
  });
  const saved = await addOffer(app);
  const before = (await app.inject('/offers')).json();

  const res = await compareRoute(app, saved.id);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { verdict: 'bon match', matches: ['Python'], missing: [] });
  assert.equal(received[0].saved.id, saved.id);
  assert.equal(received[0].text, profile);
  assert.deepEqual((await app.inject('/offers')).json(), before);
  await app.close();
});

test('offre inconnue (404), id invalide (400), profil absent (409) : rien n\'est envoyé à l\'IA', async () => {
  let calls = 0;
  const { app } = appWith(async () => { calls += 1; });
  assert.equal((await compareRoute(app, 999)).statusCode, 404);
  assert.equal((await compareRoute(app, 'abc')).statusCode, 400);
  await app.close();

  const { app: noProfile } = appWith(async () => { calls += 1; }, join(dir, 'absent.md'));
  const saved = await addOffer(noProfile);
  const res = await compareRoute(noProfile, saved.id);
  assert.equal(res.statusCode, 409);
  assert.match(res.json().message, /Copie profil\/profil\.exemple\.md en profil\/profil\.md/);
  assert.equal(calls, 0);
  await noProfile.close();
});

test('erreur de l\'IA : message clair, sans profil, offre ni clé dans les journaux', async () => {
  const client = fakeAnthropic(new Anthropic.APIConnectionError({ message: 'réseau coupé' }));
  const { app, logs } = appWith(createComparer({
    provider: 'anthropic', apiKey: 'cle-factice-de-test', client, retryDelayMs: 0,
  }));
  const saved = await addOffer(app);

  const res = await compareRoute(app, saved.id);
  assert.equal(res.statusCode, 503);
  assert.match(res.json().message, /Impossible de joindre Anthropic/);

  const journal = logs.join('');
  assert.match(journal, /comparaison impossible/);
  for (const secret of [/cle-factice-de-test/, /Compétences et technologies/, /tableaux de bord/]) {
    assert.doesNotMatch(journal, secret);
  }
  await app.close();
});
