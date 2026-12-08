import { readFile } from 'node:fs/promises';
import Fastify from 'fastify';
import { dedupKey } from './dedup.js';
import { createComparer } from './compare.js';
import { createExtractor, ExtractionError, MAX_TEXT_LENGTH } from './extract.js';
import { createPageFetcher, MESSAGES as PAGE_MESSAGES, PageError } from './fetch-page.js';
import {
  EMPTY_PAGE_MESSAGE, MIN_PAGE_TEXT, needsLogin, pageText,
} from './page-text.js';
import {
  addSkill, PROFILE_PATH, ProfileError, readProfile,
} from './profile.js';
import { buildXlsx } from './xlsx.js';

export const STATUSES = {
  a_postuler: 'À postuler',
  postule: 'Postulé',
  entretien: 'Entretien',
  refuse: 'Refusé',
  accepte: 'Accepté',
};

const text = (maxLength) => ({ type: 'string', maxLength, default: '' });
const date = { type: 'string', format: 'date' };
const status = { type: 'string', enum: Object.keys(STATUSES) };

const offerSchema = {
  type: 'object',
  required: ['company', 'title'],
  properties: {
    company: { type: 'string', maxLength: 200 },
    title: { type: 'string', maxLength: 200 },
    city: text(200),
    url: { type: 'string', maxLength: 2000, pattern: '^https?://' },
    missions: text(5000),
    technologies: text(1000),
    tools: text(1000),
    start_date: date,
    duration: text(100),
    notes: text(5000),
    status: { ...status, default: 'a_postuler' },
    applied_at: date,
  },
};

const idParams = {
  type: 'object',
  properties: { id: { type: 'integer', minimum: 1, maximum: 2147483647 } },
};

const statusSchema = {
  params: idParams,
  body: { type: 'object', required: ['status'], properties: { status } },
};

const analyzeSchema = {
  body: {
    type: 'object',
    required: ['text'],
    properties: {
      text: { type: 'string' },
      url: { type: 'string', maxLength: 2000, pattern: '^https?://' },
    },
  },
};

const readLinkSchema = {
  body: {
    type: 'object',
    required: ['url'],
    properties: { url: { type: 'string', maxLength: 2000 } },
  },
};

const COLUMNS = `id, company, title, city, url, missions, technologies, tools,
  start_date, duration, notes, status, applied_at, created_at`;

// Date du jour en France, même si le serveur tourne en UTC.
const TODAY = "(now() AT TIME ZONE 'Europe/Paris')::date";

// Jour (AAAA-MM-JJ) à Paris d'un horodatage.
const parisDay = (moment) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(moment);

const exportColumns = [
  { title: 'Entreprise', key: 'company', width: 24 },
  { title: 'Intitulé', key: 'title', width: 32 },
  { title: 'Ville', key: 'city' },
  { title: 'Statut', key: 'status', label: (value) => STATUSES[value], width: 12 },
  { title: 'Date de candidature', key: 'applied_at', kind: 'date', width: 14 },
  { title: 'Date de début', key: 'start_date', kind: 'date', width: 14 },
  { title: 'Durée', key: 'duration', width: 12 },
  { title: 'Missions', key: 'missions', width: 40, wrap: true },
  { title: 'Technologies', key: 'technologies', width: 24 },
  { title: 'Outils', key: 'tools', width: 24 },
  { title: 'Notes', key: 'notes', width: 40 },
  { title: 'Lien', key: 'url', width: 40 },
  { title: 'Ajoutée le', key: 'created_at', kind: 'date', width: 14, label: parisDay },
];

const pageFiles = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/main.js': ['main.js', 'text/javascript; charset=utf-8'],
  '/stats.js': ['stats.js', 'text/javascript; charset=utf-8'],
  '/missions.js': ['missions.js', 'text/javascript; charset=utf-8'],
  '/link.js': ['link.js', 'text/javascript; charset=utf-8'],
  '/comparison.js': ['comparison.js', 'text/javascript; charset=utf-8'],
};

// services.extractOffer : l'extraction par IA (un faux modèle dans les tests).
// services.compareOffer : la comparaison avec le profil (un faux modèle dans les tests).
// services.profilePath : le fichier du profil (un fichier temporaire dans les tests).
// services.fetchPage : la lecture d'une page web (faux DNS et faux réseau dans les tests).
export function buildApp(db, options = {}, services = {}) {
  const app = Fastify(options);
  const extractOffer = services.extractOffer ?? createExtractor();
  const fetchPage = services.fetchPage ?? createPageFetcher();
  const compareOffer = services.compareOffer ?? createComparer();
  const profilePath = services.profilePath ?? PROFILE_PATH;

  for (const [path, [file, type]] of Object.entries(pageFiles)) {
    app.get(path, async (request, reply) => {
      // Le navigateur n'exécute que les scripts servis par l'API.
      reply.header('content-security-policy', "default-src 'self'").type(type);
      return readFile(new URL(`../public/${file}`, import.meta.url));
    });
  }

  app.get('/health', async () => ({ status: 'ok' }));

  // Dit seulement si le profil est utilisable, sans jamais renvoyer son contenu.
  app.get('/profile', async () => {
    const { available, message } = await readProfile(profilePath);
    return available ? { available } : { available, message };
  });

  // Ajoute un point au profil (bouton « Je connais » de la comparaison).
  // Le texte est vérifié dans addSkill, pour donner un message clair.
  app.post('/profile/skills', {
    schema: { body: { type: 'object', properties: { skill: { type: 'string' } } } },
  }, async (request, reply) => {
    try {
      const result = await addSkill(profilePath, request.body?.skill);
      return reply.code(result.added ? 201 : 200).send(result);
    } catch (err) {
      if (!(err instanceof ProfileError)) throw err;
      return reply.code(err.statusCode).send({ statusCode: err.statusCode, message: err.message });
    }
  });

  app.post('/offers', { schema: { body: offerSchema } }, async (request, reply) => {
    const offer = request.body;
    const { company, title, city } = offer;

    const key = dedupKey({ company, title, city });
    if (!key) {
      return reply.code(400).send(new Error("L'entreprise et l'intitulé sont obligatoires."));
    }

    const { rows } = await db.query(
      `INSERT INTO offers (company, title, city, url, missions, technologies, tools,
                           start_date, duration, notes, status, applied_at, dedup_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::text,
               CASE WHEN $11::text = 'postule' THEN COALESCE($12, ${TODAY}) ELSE $12 END, $13)
       ON CONFLICT (dedup_key) DO NOTHING
       RETURNING ${COLUMNS}`,
      [
        company.trim(), title.trim(), city.trim(), offer.url,
        offer.missions.trim(), offer.technologies.trim(), offer.tools.trim(),
        offer.start_date, offer.duration.trim(), offer.notes.trim(),
        offer.status, offer.applied_at, key,
      ],
    );
    if (rows.length === 0) {
      return reply.code(409).send(new Error('Cette offre existe déjà.'));
    }

    return reply.code(201).send(rows[0]);
  });

  app.get('/offers', async () => {
    const { rows } = await db.query(`SELECT ${COLUMNS} FROM offers ORDER BY id DESC`);
    return rows;
  });

  // Lit une annonce collée et renvoie les champs trouvés. N'enregistre rien.
  app.post('/offers/analyze', { schema: analyzeSchema }, async (request, reply) => {
    const text = request.body.text.trim();
    if (!text) {
      return reply.code(400).send(new Error("Colle le texte de l'annonce avant de lancer l'analyse."));
    }
    if (text.length > MAX_TEXT_LENGTH) {
      return reply.code(400).send(new Error(
        `L'annonce est trop longue (${text.length} caractères, ${MAX_TEXT_LENGTH} au maximum). Garde seulement la description du poste.`,
      ));
    }

    try {
      const fields = await extractOffer(text);
      return { ...fields, url: request.body.url ?? '' };
    } catch (err) {
      if (!(err instanceof ExtractionError)) throw err;
      // Ni le texte de l'annonce ni la clé ne vont dans les journaux.
      request.log.warn({ statusCode: err.statusCode }, 'analyse impossible');
      return reply.code(err.statusCode).send({ statusCode: err.statusCode, message: err.message });
    }
  });

  // Lit la page d'une annonce et renvoie son texte, pour l'analyser ensuite
  // comme un texte collé. N'enregistre rien.
  app.post('/offers/read-link', { schema: readLinkSchema }, async (request, reply) => {
    try {
      const html = await fetchPage(request.body.url.trim());
      if (needsLogin(html)) throw new PageError(422, PAGE_MESSAGES.login);
      const { text, truncated } = pageText(html);
      if (text.length < MIN_PAGE_TEXT) throw new PageError(422, EMPTY_PAGE_MESSAGE);
      return { text, truncated };
    } catch (err) {
      if (!(err instanceof PageError)) throw err;
      // Ni le lien, ni le contenu de la page ne vont dans les journaux.
      request.log.warn({ statusCode: err.statusCode }, 'lecture du lien impossible');
      return reply.code(err.statusCode).send({ statusCode: err.statusCode, message: err.message });
    }
  });

  // Compare une offre enregistrée avec le profil local. Lit seulement :
  // l'offre n'est pas modifiée, et la décision de postuler reste à l'utilisateur.
  app.post('/offers/:id/compare', { schema: { params: idParams } }, async (request, reply) => {
    const { rows } = await db.query(`SELECT ${COLUMNS} FROM offers WHERE id = $1`, [request.params.id]);
    if (rows.length === 0) {
      return reply.code(404).send(new Error("Cette offre n'existe pas."));
    }

    const profile = await readProfile(profilePath);
    if (!profile.available) {
      return reply.code(409).send({ statusCode: 409, message: profile.message });
    }

    try {
      return await compareOffer(rows[0], profile.text);
    } catch (err) {
      if (!(err instanceof ExtractionError)) throw err;
      // Ni le profil, ni l'offre, ni la clé ne vont dans les journaux.
      request.log.warn({ statusCode: err.statusCode }, 'comparaison impossible');
      return reply.code(err.statusCode).send({ statusCode: err.statusCode, message: err.message });
    }
  });

  // Passer à « postulé » remplit la date de candidature si elle est vide.
  app.patch('/offers/:id/status', { schema: statusSchema }, async (request, reply) => {
    const { rows } = await db.query(
      `UPDATE offers
       SET status = $2::text,
           applied_at = CASE WHEN $2::text = 'postule' THEN COALESCE(applied_at, ${TODAY})
                             ELSE applied_at END
       WHERE id = $1
       RETURNING ${COLUMNS}`,
      [request.params.id, request.body.status],
    );
    if (rows.length === 0) {
      return reply.code(404).send(new Error("Cette offre n'existe pas."));
    }
    return rows[0];
  });

  app.get('/offers/export.xlsx', async (request, reply) => {
    const { rows } = await db.query(`SELECT ${COLUMNS} FROM offers ORDER BY id DESC`);
    const file = buildXlsx(
      'Offres',
      exportColumns,
      rows.map((offer) => exportColumns.map(({ key, label }) => (
        label && offer[key] !== null ? label(offer[key]) : offer[key]
      ))),
    );
    return reply
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', 'attachment; filename="offres-de-stage.xlsx"')
      .send(file);
  });

  return app;
}
