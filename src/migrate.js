import { readdir, readFile } from 'node:fs/promises';
import { createPool } from './db.js';

const folder = new URL('../db/migrations/', import.meta.url);
// Empêche deux lancements simultanés d'appliquer la même migration.
const lockId = 20261206;

// Applique, dans l'ordre de leur nom, les fichiers de db/migrations pas encore notés
// dans schema_migrations. Chaque fichier passe en entier ou pas du tout.
export async function migrate(db) {
  const client = await db.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [lockId]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name       TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const { rows } = await client.query('SELECT name FROM schema_migrations');
    const done = new Set(rows.map((row) => row.name));
    const files = (await readdir(folder)).filter((name) => name.endsWith('.sql')).sort();

    const applied = [];
    for (const name of files.filter((file) => !done.has(file))) {
      const sql = await readFile(new URL(name, folder), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${name} annulée : ${err.message}`, { cause: err });
      }
      applied.push(name);
    }
    return applied;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [lockId]).catch(() => {});
    client.release();
  }
}

// npm run migrate
if (import.meta.main) {
  const db = createPool();
  try {
    const applied = await migrate(db);
    console.log(applied.length ? `Migrations appliquées : ${applied.join(', ')}` : 'La base est déjà à jour.');
  } finally {
    await db.end();
  }
}
