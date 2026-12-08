import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import {
  createPageFetcher, MAX_PAGE_BYTES, nodeRequest, PageError, USER_AGENT,
} from '../src/fetch-page.js';

// Faux DNS et faux « request » : aucun accès au réseau.
const DNS = {
  'emploi.exemple.fr': ['93.184.215.14'],
  'autre.exemple.fr': ['93.184.215.15'],
  'interne.exemple.fr': ['10.0.0.5'],
  'melange.exemple.fr': ['93.184.215.14', '127.0.0.1'],
  'metadonnees.exemple.fr': ['169.254.169.254'],
  'v6.exemple.fr': ['::1'],
  'mappee.exemple.fr': ['::ffff:127.0.0.1'],
  localhost: ['127.0.0.1'],
};

async function fakeLookup(host) {
  const addresses = DNS[host];
  if (!addresses) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' });
  return addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
}

const html = (body = '<p>Annonce</p>') => `<!doctype html><html><body>${body}</body></html>`;
const page = (body, headers = {}) => ({
  status: 200,
  headers: { 'content-type': 'text/html; charset=utf-8', ...headers },
  body: [Buffer.from(body)],
});
const redirect = (location, status = 302) => ({ status, headers: { location }, body: [] });

// routes : lien → réponse (ou fonction qui la renvoie).
function fetcherWith(routes, options = {}) {
  const calls = [];
  const request = async (args) => {
    calls.push({ url: args.url.href, address: args.address, headers: args.headers });
    const answer = routes[args.url.href];
    if (!answer) throw new Error('aucune réponse prévue');
    return typeof answer === 'function' ? answer(args) : answer;
  };
  return { fetchPage: createPageFetcher({ request, lookup: fakeLookup, ...options }), calls };
}

async function rejects(promise, statusCode, message) {
  await assert.rejects(promise, (err) => {
    assert.ok(err instanceof PageError, err.message);
    assert.equal(err.statusCode, statusCode);
    assert.match(err.message, message);
    return true;
  });
}

test('lit une page publique, à l\'adresse déjà vérifiée, sans cookie ni identifiant', async () => {
  const { fetchPage, calls } = fetcherWith({ 'https://emploi.exemple.fr/offre?id=7': page(html()) });
  assert.equal(await fetchPage('https://emploi.exemple.fr/offre?id=7#haut'), html());

  assert.equal(calls.length, 1);
  assert.equal(calls[0].address, '93.184.215.14');
  assert.deepEqual(Object.keys(calls[0].headers).sort(), ['accept', 'accept-encoding', 'accept-language', 'user-agent']);
  assert.equal(calls[0].headers['user-agent'], USER_AGENT);
  assert.match(USER_AGENT, /outil personnel/);
});

test('refuse les liens et adresses interdits, sans se connecter', async () => {
  const { fetchPage, calls } = fetcherWith({});
  const cases = [
    ['ftp://emploi.exemple.fr/offre', 400, /http:\/\/ ou https:\/\//],
    ['file:///etc/passwd', 400, /http:\/\/ ou https:\/\//],
    ['pas un lien', 400, /http:\/\/ ou https:\/\//],
    ['https://emploi.exemple.fr:8443/offre', 400, /ports 80 et 443/],
    ['http://emploi.exemple.fr:22/', 400, /ports 80 et 443/],
    ['https://moi:secret@emploi.exemple.fr/', 400, /ni identifiant ni mot de passe/],
    ['http://localhost/', 400, /adresse privée ou réservée/],
    ['http://127.0.0.1/', 400, /adresse privée ou réservée/],
    ['http://2130706433/', 400, /adresse privée ou réservée/],
    ['http://0.0.0.0/', 400, /adresse privée ou réservée/],
    ['http://169.254.169.254/latest/meta-data/', 400, /adresse privée ou réservée/],
    ['http://[::1]/', 400, /adresse privée ou réservée/],
    ['http://[::ffff:127.0.0.1]/', 400, /adresse privée ou réservée/],
    ['http://[fe80::1]/', 400, /adresse privée ou réservée/],
    ['https://interne.exemple.fr/', 400, /adresse privée ou réservée/],
    ['https://metadonnees.exemple.fr/', 400, /adresse privée ou réservée/],
    ['https://melange.exemple.fr/', 400, /adresse privée ou réservée/],
    ['https://v6.exemple.fr/', 400, /adresse privée ou réservée/],
    ['https://mappee.exemple.fr/', 400, /adresse privée ou réservée/],
    ['https://inconnu.exemple.fr/', 502, /Le site est introuvable/],
  ];
  for (const [link, statusCode, message] of cases) {
    await rejects(fetchPage(link), statusCode, message);
  }
  assert.equal(calls.length, 0);
});

test('LinkedIn, Indeed ou une page de connexion : il faut coller le texte', async () => {
  const { fetchPage, calls } = fetcherWith({});
  for (const [link, message] of [
    ['https://www.linkedin.com/jobs/view/123', /LinkedIn demande une connexion.*Colle le texte/],
    ['https://fr.indeed.com/viewjob?jk=abc', /Indeed demande une connexion.*Colle le texte/],
    ['https://www.indeed.fr/emploi', /Indeed demande une connexion/],
    ['https://emploi.exemple.fr/login?next=/offre', /demande une connexion.*Colle le texte/],
  ]) {
    await rejects(fetchPage(link), 422, message);
  }
  assert.equal(calls.length, 0);
});

test('suit 3 redirections au plus, chacune revérifiée', async () => {
  const { fetchPage, calls } = fetcherWith({
    'http://emploi.exemple.fr/a': redirect('https://emploi.exemple.fr/b', 301),
    'https://emploi.exemple.fr/b': redirect('/c'),
    'https://emploi.exemple.fr/c': redirect('https://autre.exemple.fr/d', 307),
    'https://autre.exemple.fr/d': page(html()),
  });
  assert.equal(await fetchPage('http://emploi.exemple.fr/a'), html());
  assert.deepEqual(calls.map(({ address }) => address), ['93.184.215.14', '93.184.215.14', '93.184.215.14', '93.184.215.15']);

  const tooMany = fetcherWith({
    'https://emploi.exemple.fr/1': redirect('/2'),
    'https://emploi.exemple.fr/2': redirect('/3'),
    'https://emploi.exemple.fr/3': redirect('/4'),
    'https://emploi.exemple.fr/4': redirect('/5'),
  });
  await rejects(tooMany.fetchPage('https://emploi.exemple.fr/1'), 502, /redirige trop de fois \(3 au maximum\)/);
  assert.equal(tooMany.calls.length, 4);
});

test('une redirection vers une adresse privée est refusée', async () => {
  for (const location of [
    'http://127.0.0.1/admin',
    'http://169.254.169.254/latest/meta-data/',
    'https://interne.exemple.fr/',
    'http://[::ffff:10.0.0.1]/',
    'http://localhost:80/',
    'http://emploi.exemple.fr:6379/',
    'file:///etc/passwd',
    'https://www.linkedin.com/login',
  ]) {
    const { fetchPage, calls } = fetcherWith({ 'https://emploi.exemple.fr/offre': redirect(location) });
    await assert.rejects(fetchPage('https://emploi.exemple.fr/offre'), PageError, location);
    assert.equal(calls.length, 1, location);
  }
});

test('page trop grosse : refusée, annoncée ou non par Content-Length', async () => {
  const big = 'x'.repeat(MAX_PAGE_BYTES + 1);
  const announced = fetcherWith({ 'https://emploi.exemple.fr/': page('', { 'content-length': String(MAX_PAGE_BYTES + 1) }) });
  await rejects(announced.fetchPage('https://emploi.exemple.fr/'), 422, /trop lourde \(plus de 1 Mo\)/);

  let destroyed = false;
  const chunks = [Buffer.from(big.slice(0, 600_000)), Buffer.from(big.slice(600_000))];
  const body = { destroy: () => { destroyed = true; }, [Symbol.asyncIterator]: async function* stream() { yield* chunks; } };
  const streamed = fetcherWith({ 'https://emploi.exemple.fr/': { ...page(''), body } });
  await rejects(streamed.fetchPage('https://emploi.exemple.fr/'), 422, /trop lourde/);
  assert.ok(destroyed);

  // Une page compressée compte après décompression.
  const zipped = createPageFetcher({
    lookup: fakeLookup,
    request: async () => ({ ...page('', { 'content-encoding': 'gzip' }), body: [gzipSync(big)] }),
  });
  await rejects(zipped('https://emploi.exemple.fr/'), 422, /trop lourde/);
});

test('page compressée en gzip : décompressée', async () => {
  const fetchPage = createPageFetcher({
    lookup: fakeLookup,
    request: async () => ({ ...page('', { 'content-encoding': 'gzip' }), body: [gzipSync(html('<p>été</p>'))] }),
  });
  assert.equal(await fetchPage('https://emploi.exemple.fr/'), html('<p>été</p>'));
});

test('mauvais type : seule une page text/html est lue', async () => {
  for (const type of ['application/pdf', 'application/json', 'text/plain', 'image/png', undefined]) {
    const headers = type ? { 'content-type': type } : {};
    const { fetchPage } = fetcherWith({ 'https://emploi.exemple.fr/': { status: 200, headers, body: [Buffer.from('%PDF')] } });
    await rejects(fetchPage('https://emploi.exemple.fr/'), 422, /ne mène pas à une page web \(HTML\)/);
  }
});

test('erreurs du site : messages clairs qui disent quoi faire', async () => {
  for (const [status, statusCode, message] of [
    [403, 422, /refuse la lecture automatique ou demande une connexion\. Colle le texte/],
    [401, 422, /demande une connexion/],
    [429, 422, /refuse la lecture automatique/],
    [404, 422, /introuvable\. Vérifie le lien/],
    [500, 502, /erreur \(code 500\)\. Réessaie plus tard/],
  ]) {
    const { fetchPage } = fetcherWith({ 'https://emploi.exemple.fr/': { status, headers: {}, body: [] } });
    await rejects(fetchPage('https://emploi.exemple.fr/'), statusCode, message);
  }

  const { fetchPage } = fetcherWith({
    'https://emploi.exemple.fr/': () => { throw new Error('connect ECONNREFUSED emploi.exemple.fr'); },
  });
  await assert.rejects(fetchPage('https://emploi.exemple.fr/'), (err) => {
    assert.equal(err.statusCode, 502);
    assert.doesNotMatch(err.message, /exemple/);
    return true;
  });
});

test('délai dépassé : 504', async () => {
  const fetchPage = createPageFetcher({ lookup: fakeLookup, request: () => new Promise(() => {}), timeoutMs: 20 });
  await rejects(fetchPage('https://emploi.exemple.fr/'), 504, /n'a pas répondu en 10 secondes/);
});

test('jeu de caractères de l\'en-tête ou de la page', async () => {
  const latin = Buffer.from(html('<p>Créer des écrans</p>'), 'latin1');
  for (const [headers, body] of [
    [{ 'content-type': 'text/html; charset=ISO-8859-1' }, latin],
    [{ 'content-type': 'text/html' }, Buffer.concat([Buffer.from('<meta charset="windows-1252">'), latin])],
  ]) {
    const fetchPage = createPageFetcher({ lookup: fakeLookup, request: async () => ({ status: 200, headers, body: [body] }) });
    assert.match(await fetchPage('https://emploi.exemple.fr/'), /Créer des écrans/);
  }
});

// Seul test avec une vraie connexion : un serveur local, sur 127.0.0.1.
test("la vraie requête se connecte à l'adresse donnée, sans nouvelle résolution DNS", async () => {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push({ host: req.headers.host, cookie: req.headers.cookie, authorization: req.headers.authorization });
    res.writeHead(200, { 'content-type': 'text/html' }).end('ok');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    // « .invalid » ne se résout jamais : la connexion utilise l'adresse fournie.
    const url = new URL(`http://annonce.invalid:${port}/offre`);
    const response = await nodeRequest({
      url, address: '127.0.0.1', family: 4, headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(2000),
    });
    const chunks = [];
    for await (const chunk of response.body) chunks.push(chunk);
    assert.equal(response.status, 200);
    assert.equal(Buffer.concat(chunks).toString(), 'ok');
    assert.deepEqual(seen, [{ host: `annonce.invalid:${port}`, cookie: undefined, authorization: undefined }]);
  } finally {
    server.close();
  }
});
