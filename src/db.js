import pg from 'pg';

// Les dates (sans heure) restent du texte « 2026-12-06 » : converties en Date,
// elles pourraient reculer d'un jour à cause du fuseau horaire.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export function createPool(database = 'copilote') {
  return new pg.Pool({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? 5433),
    user: 'copilote',
    database,
    password: process.env.POSTGRES_PASSWORD,
  });
}
