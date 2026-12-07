import { buildApp } from './app.js';
import { createPool } from './db.js';
import { createComparerFromEnv } from './compare.js';
import { createExtractorFromEnv } from './extract.js';
import { migrate } from './migrate.js';

const db = createPool();
// LLM_PROVIDER choisit le fournisseur ; sa clé et son modèle viennent de .env.
const extractOffer = createExtractorFromEnv();
const compareOffer = createComparerFromEnv();
const app = buildApp(db, { logger: true }, { extractOffer, compareOffer });
// Sans cet écouteur, une coupure de la base arrêterait l'API.
db.on('error', (err) => app.log.error(err));

try {
  // Met la base à jour (ajoute ce qui manque, n'efface rien) avant d'accepter des requêtes.
  const applied = await migrate(db);
  if (applied.length) app.log.info(`Migrations appliquées : ${applied.join(', ')}`);
  await app.listen({
    host: process.env.API_HOST ?? 'localhost',
    port: Number(process.env.PORT ?? 3000),
  });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
