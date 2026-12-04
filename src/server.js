import { buildApp } from './app.js';
import { createPool } from './db.js';

const db = createPool();
const app = buildApp(db, { logger: true });
// Sans cet écouteur, une coupure de la base arrêterait l'API.
db.on('error', (err) => app.log.error(err));

try {
  await app.listen({
    host: process.env.API_HOST ?? 'localhost',
    port: Number(process.env.PORT ?? 3000),
  });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
