import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { buildApp } from '../src/app.js';
import { createPageFetcher } from '../src/fetch-page.js';

// Faux DNS et faux réseau : aucun accès à Internet, aucune clé.
// La base vaut null : la moindre écriture ferait échouer le test.
const DNS = { 'emploi.exemple.fr': '93.184.215.14', 'interne.exemple.fr': '10.0.0.5' };
const lookup = async (host) => {
  if (!DNS[host]) throw new Error(`ENOTFOUND ${host}`);
  return [{ address: DNS[host], family: 4 }];
};

const description = 'Nous recherchons un stagiaire pour créer des tableaux de bord en React, écrire des tests '
  + 'et participer aux revues de code au sein d\'une équipe de six personnes, à Lyon, dès mars 2027.';
const annonce = `<html><head><title>Stage développeur web</title><script>var jeton = "abc";</script></head>
<body><nav>Menu du site</nav><main><h1>Stage développeur web</h1><p>${description}</p></main>
<footer>Mentions légales</footer></body></html>`;

const page = (html) => ({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: [Buffer.from(html)] });

function appWith(routes, extractOffer = async () => ({})) {
  const calls = [];
  const request = async ({ url }) => {
    calls.push(url.href);
    const answer = routes[url.href];
    if (!answer) throw new Error('aucune réponse prévue');
    return answer;
  };
  const logs = [];
  const stream = new Writable({
    write(chunk, encoding, done) {
      logs.push(chunk.toString());
      done();
    },
  });
  const fetchPage = createPageFetcher({ request, lookup });
  const app = buildApp(null, { logger: { level: 'info', stream } }, { fetchPage, extractOffer });
  return { app, calls, logs };
}

const readLink = (app, url) => app.inject({ method: 'POST', url: '/offers/read-link', payload: { url } });

test('renvoie le texte de la page, sans script, navigation ni pied de page', async () => {
  const { app, calls } = appWith({ 'https://emploi.exemple.fr/offre?id=42&source=mail': page(annonce) });
  const res = await readLink(app, '  https://emploi.exemple.fr/offre?id=42&source=mail  ');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), {
    text: `Stage développeur web\n\nStage développeur web\n\n${description}`,
    truncated: false,
  });
  assert.equal(calls.length, 1);
});

test('page dynamique, vide ou bloquée (moins de 200 caractères) : message clair', async () => {
  const { app } = appWith({
    'https://emploi.exemple.fr/app': page('<html><body><div id="root"></div><script src="/app.js"></script></body></html>'),
    'https://emploi.exemple.fr/court': page('<p>Chargement…</p>'),
  });
  for (const link of ['https://emploi.exemple.fr/app', 'https://emploi.exemple.fr/court']) {
    const res = await readLink(app, link);
    assert.equal(res.statusCode, 422);
    assert.equal(res.json().message, "Cette page ne donne pas son texte (page dynamique ou bloquée). Colle le texte de l'annonce.");
  }
});

test('page de connexion : il faut coller le texte', async () => {
  const login = `<form><p>${description}</p><input type="password" name="mdp"></form>`;
  const { app } = appWith({ 'https://emploi.exemple.fr/espace': page(login) });
  const res = await readLink(app, 'https://emploi.exemple.fr/espace');
  assert.equal(res.statusCode, 422);
  assert.match(res.json().message, /demande une connexion.*Colle le texte de l'annonce/);
});

test('adresse privée, redirection vers une adresse privée, LinkedIn : refusés sans lecture', async () => {
  const { app, calls } = appWith({
    'https://emploi.exemple.fr/redirige': { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' }, body: [] },
  });
  for (const [link, statusCode, message] of [
    ['http://127.0.0.1:80/', 400, /adresse privée ou réservée/],
    ['https://interne.exemple.fr/offre', 400, /adresse privée ou réservée/],
    ['https://emploi.exemple.fr/redirige', 400, /adresse privée ou réservée/],
    ['https://www.linkedin.com/jobs/view/1', 422, /LinkedIn demande une connexion/],
    ['javascript:alert(1)', 400, /http:\/\/ ou https:\/\//],
  ]) {
    const res = await readLink(app, link);
    assert.equal(res.statusCode, statusCode, link);
    assert.match(res.json().message, message, link);
  }
  assert.deepEqual(calls, ['https://emploi.exemple.fr/redirige']);

  const missing = await app.inject({ method: 'POST', url: '/offers/read-link', payload: {} });
  assert.equal(missing.statusCode, 400);
});

test('ni le lien complet, ni le contenu de la page dans les journaux', async () => {
  const { app, logs } = appWith({
    'https://emploi.exemple.fr/offre?jeton=secret123': page(annonce),
    'https://emploi.exemple.fr/vide?jeton=secret456': page('<p>Rien</p>'),
  });
  await readLink(app, 'https://emploi.exemple.fr/offre?jeton=secret123');
  await readLink(app, 'https://emploi.exemple.fr/vide?jeton=secret456');
  await readLink(app, 'https://interne.exemple.fr/?jeton=secret789');

  const journal = logs.join('');
  assert.match(journal, /lecture du lien impossible/);
  for (const hidden of ['secret', 'jeton', 'exemple.fr', 'tableaux de bord', 'Rien']) {
    assert.ok(!journal.includes(hidden), hidden);
  }
});

test('texte collé prioritaire : l\'analyse ne lit jamais le lien', async () => {
  const received = [];
  const { app, calls } = appWith({}, async (text) => {
    received.push(text);
    return { title: 'Stage' };
  });
  const res = await app.inject({
    method: 'POST',
    url: '/offers/analyze',
    payload: { text: 'Texte collé de l\'annonce', url: 'https://emploi.exemple.fr/offre' },
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(received, ["Texte collé de l'annonce"]);
  assert.equal(res.json().url, 'https://emploi.exemple.fr/offre');
  assert.equal(calls.length, 0);
});
