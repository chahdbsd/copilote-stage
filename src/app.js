import Fastify from 'fastify';
import { dedupKey } from './dedup.js';

const offerSchema = {
  type: 'object',
  required: ['company', 'title'],
  properties: {
    company: { type: 'string', maxLength: 200 },
    title: { type: 'string', maxLength: 200 },
    city: { type: 'string', maxLength: 200, default: '' },
    url: { type: 'string', maxLength: 2000, pattern: '^https?://' },
  },
};

export function buildApp(db, options = {}) {
  const app = Fastify(options);

  app.get('/health', async () => ({ status: 'ok' }));

  app.post('/offers', { schema: { body: offerSchema } }, async (request, reply) => {
    const { company, title, city, url } = request.body;

    const key = dedupKey({ company, title, city });
    if (!key) {
      return reply.code(400).send(new Error("L'entreprise et l'intitulé sont obligatoires."));
    }

    const { rows } = await db.query(
      `INSERT INTO offers (company, title, city, url, dedup_key)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (dedup_key) DO NOTHING
       RETURNING id, company, title, city, url, created_at`,
      [company.trim(), title.trim(), city.trim(), url, key],
    );
    if (rows.length === 0) {
      return reply.code(409).send(new Error('Cette offre existe déjà.'));
    }

    return reply.code(201).send(rows[0]);
  });

  app.get('/offers', async () => {
    const { rows } = await db.query(
      'SELECT id, company, title, city, url, created_at FROM offers ORDER BY id DESC',
    );
    return rows;
  });

  return app;
}
