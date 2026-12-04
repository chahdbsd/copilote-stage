import pg from 'pg';

export function createPool() {
  return new pg.Pool({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? 5433),
    user: 'copilote',
    database: 'copilote',
    password: process.env.POSTGRES_PASSWORD,
  });
}
