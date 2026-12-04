import { buildApp } from './app.js';

const app = buildApp({ logger: true });

try {
  await app.listen({ port: Number(process.env.PORT ?? 3000) });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
