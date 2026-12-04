import pg from 'pg';

export function createPool(database = 'copilote') {
  return new pg.Pool({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? 5433),
    user: 'copilote',
    database,
    password: process.env.POSTGRES_PASSWORD,
  });
}
