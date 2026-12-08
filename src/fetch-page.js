import { promises as dns } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { pipeline, Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { isPublicAddress } from './net-guard.js';

// Lecture de la page d'une annonce, à partir de son lien.
// Garde-fous : http et https seulement, ports 80 et 443, adresses publiques
// seulement (vérifiées à chaque redirection), 3 redirections au plus,
// 10 secondes, 1 Mo, text/html seulement. Aucun cookie ni identifiant n'est envoyé.

export const MAX_REDIRECTS = 3;
export const FETCH_TIMEOUT_MS = 10_000;
export const MAX_PAGE_BYTES = 1024 * 1024;
export const USER_AGENT = 'copilote-stage/0.1 (outil personnel de recherche de stage ; lit une annonce a la demande)';

// Les seuls en-têtes envoyés.
const HEADERS = {
  'user-agent': USER_AGENT,
  accept: 'text/html',
  'accept-language': 'fr,en;q=0.5',
  'accept-encoding': 'identity',
};

// Erreur dont le message peut être montré tel quel. Il ne contient jamais le lien.
export class PageError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = 'PageError';
    this.statusCode = statusCode;
  }
}

const PASTE = "Colle le texte de l'annonce.";
export const MESSAGES = {
  badLink: 'Le lien doit commencer par http:// ou https://.',
  credentials: `Le lien ne doit contenir ni identifiant ni mot de passe. Retire-les, ou ${PASTE.toLowerCase()}`,
  port: `Seuls les liens sur les ports 80 et 443 sont lus. ${PASTE}`,
  login: `Cette page demande une connexion : elle n'est pas lue ici. ${PASTE}`,
  notFound: `Le site est introuvable. Vérifie le lien, ou ${PASTE.toLowerCase()}`,
  private: `Ce lien mène à une adresse privée ou réservée : il n'est pas lu. Utilise le lien public de l'annonce, ou ${PASTE.toLowerCase()}`,
  redirects: `Le lien redirige trop de fois (${MAX_REDIRECTS} au maximum). ${PASTE}`,
  badRedirect: `Le site redirige vers un lien illisible. ${PASTE}`,
  blocked: `Ce site refuse la lecture automatique ou demande une connexion. ${PASTE}`,
  missing: `La page de l'annonce est introuvable. Vérifie le lien, ou ${PASTE.toLowerCase()}`,
  type: `Ce lien ne mène pas à une page web (HTML). ${PASTE}`,
  encoding: `La page est envoyée dans un format compressé non pris en charge. ${PASTE}`,
  tooBig: `La page est trop lourde (plus de 1 Mo). ${PASTE}`,
  timeout: `Le site n'a pas répondu en ${FETCH_TIMEOUT_MS / 1000} secondes. Réessaie plus tard, ou ${PASTE.toLowerCase()}`,
  network: `La page n'a pas pu être lue (connexion impossible). Vérifie le lien, ou ${PASTE.toLowerCase()}`,
};
const siteError = (status) => `Le site a répondu par une erreur (code ${status}). Réessaie plus tard, ou ${PASTE.toLowerCase()}`;

// Sites qui demandent une connexion pour voir une annonce : on ne les contourne pas.
const LOGIN_SITES = [
  [/(^|\.)linkedin\.(co\.)?[a-z]{2,3}$|(^|\.)lnkd\.in$/, 'LinkedIn'],
  [/(^|\.)indeed\.(co\.)?[a-z]{2,3}$/, 'Indeed'],
];
const LOGIN_PATH = /\/(log-?in|sign-?in|sign_in|connexion|authwall)(\/|\.|$)/i;

// Vérifie un lien (le premier comme chaque redirection) avant toute connexion.
export function checkLink(link) {
  let url;
  try {
    url = new URL(link);
  } catch {
    throw new PageError(400, MESSAGES.badLink);
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new PageError(400, MESSAGES.badLink);
  if (url.username || url.password) throw new PageError(400, MESSAGES.credentials);
  const port = url.port === '' ? { 'http:': 80, 'https:': 443 }[url.protocol] : Number(url.port);
  if (port !== 80 && port !== 443) throw new PageError(400, MESSAGES.port);

  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const site = LOGIN_SITES.find(([pattern]) => pattern.test(host));
  if (site) {
    throw new PageError(422, `${site[1]} demande une connexion pour voir les annonces : la page n'est pas lue ici. ${PASTE}`);
  }
  if (LOGIN_PATH.test(url.pathname)) throw new PageError(422, MESSAGES.login);
  url.hash = '';
  return url;
}

// Résout le nom de domaine et vérifie chaque adresse obtenue.
// La connexion se fera à l'adresse renvoyée ici, sans nouvelle résolution.
async function resolveTarget(url, lookup) {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  let addresses;
  if (isIP(host)) {
    addresses = [{ address: host, family: isIP(host) }];
  } else {
    try {
      addresses = await lookup(host);
    } catch {
      throw new PageError(502, MESSAGES.notFound);
    }
  }
  if (!addresses?.length) throw new PageError(502, MESSAGES.notFound);
  if (!addresses.every(({ address }) => isPublicAddress(address))) {
    throw new PageError(400, MESSAGES.private);
  }
  return addresses[0];
}

const systemLookup = (host) => dns.lookup(host, { all: true, verbatim: true });

// Vraie requête : se connecte à l'adresse déjà vérifiée (pas de DNS rebinding).
// Un faux « request » le remplace dans les tests.
export function nodeRequest({ url, address, family, headers, signal }) {
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.request(url, {
      headers,
      signal,
      agent: false,
      lookup: (hostname, options, callback) => (
        options?.all ? callback(null, [{ address, family }]) : callback(null, address, family)
      ),
    }, (res) => resolve({ status: res.statusCode, headers: res.headers, body: res }));
    req.on('error', reject);
    req.end();
  });
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

const header = (headers, name) => {
  const value = headers?.[name];
  return Array.isArray(value) ? value[0] : value;
};

const discard = (body) => body?.destroy?.();

function checkResponse(status, headers) {
  if ([401, 403, 407, 429, 451].includes(status)) throw new PageError(422, MESSAGES.blocked);
  if ([404, 410].includes(status)) throw new PageError(422, MESSAGES.missing);
  if (status < 200 || status > 299) throw new PageError(502, siteError(status));

  const type = (header(headers, 'content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'text/html') throw new PageError(422, MESSAGES.type);
  const length = Number(header(headers, 'content-length'));
  if (length > MAX_PAGE_BYTES) throw new PageError(422, MESSAGES.tooBig);
}

const DECODERS = {
  gzip: createGunzip, 'x-gzip': createGunzip, deflate: createInflate, br: createBrotliDecompress,
};

// Lit le corps sans dépasser 1 Mo (après décompression).
async function readBody(body, headers) {
  const encoding = (header(headers, 'content-encoding') ?? 'identity').trim().toLowerCase();
  let source = body;
  if (encoding !== 'identity' && encoding !== '') {
    const decoder = DECODERS[encoding];
    if (!decoder) throw new PageError(422, MESSAGES.encoding);
    source = decoder();
    pipeline(Readable.from(body), source, () => {});
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of source) {
    size += chunk.length;
    if (size > MAX_PAGE_BYTES) {
      discard(source);
      discard(body);
      throw new PageError(422, MESSAGES.tooBig);
    }
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

// Jeu de caractères : celui de l'en-tête, sinon celui de la page, sinon UTF-8.
function decode(bytes, headers) {
  const fromHeader = /charset\s*=\s*"?([\w-]+)/i.exec(header(headers, 'content-type') ?? '')?.[1];
  const head = bytes.subarray(0, 2048).toString('latin1');
  const fromPage = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1];
  try {
    return new TextDecoder(fromHeader ?? fromPage ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

// Renvoie fetchPage(lien) → le HTML de la page, ou une PageError au message clair.
export function createPageFetcher({
  request = nodeRequest, lookup = systemLookup, timeoutMs = FETCH_TIMEOUT_MS,
} = {}) {
  async function follow(link, signal) {
    let url = checkLink(link);
    for (let redirects = 0; ; redirects += 1) {
      const target = await resolveTarget(url, lookup);
      signal.throwIfAborted();
      const response = await request({
        url, address: target.address, family: target.family, headers: { ...HEADERS }, signal,
      });

      if (REDIRECTS.has(response.status)) {
        discard(response.body);
        if (redirects === MAX_REDIRECTS) throw new PageError(502, MESSAGES.redirects);
        const location = header(response.headers, 'location');
        if (!location) throw new PageError(502, MESSAGES.badRedirect);
        let next;
        try {
          next = new URL(location, url).href;
        } catch {
          throw new PageError(502, MESSAGES.badRedirect);
        }
        // Chaque redirection est vérifiée comme le premier lien.
        url = checkLink(next);
        continue;
      }

      try {
        checkResponse(response.status, response.headers);
      } catch (err) {
        discard(response.body);
        throw err;
      }
      return decode(await readBody(response.body, response.headers), response.headers);
    }
  }

  return async function fetchPage(link) {
    const signal = AbortSignal.timeout(timeoutMs);
    const timedOut = new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new PageError(504, MESSAGES.timeout)), { once: true });
    });
    const reading = follow(link, signal);
    // Évite un rejet non suivi quand le délai gagne la course.
    reading.catch(() => {});
    timedOut.catch(() => {});
    try {
      return await Promise.race([reading, timedOut]);
    } catch (err) {
      if (err instanceof PageError) throw err;
      if (signal.aborted) throw new PageError(504, MESSAGES.timeout);
      // Message fixe : celui du système peut contenir le nom du site.
      throw new PageError(502, MESSAGES.network);
    }
  };
}
