import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createPool } from '../../src/db.js';
import { migrate } from '../../src/migrate.js';

// Base temporaire, créée puis supprimée à chaque lancement :
// la base de développement n'est jamais utilisée.
export async function createTempDatabase({ migrated = true } = {}) {
  const name = `copilote_test_${randomBytes(6).toString('hex')}`;
  const admin = createPool('postgres');
  await admin.query(`CREATE DATABASE ${name}`);
  const db = createPool(name);
  // init.sql : la table telle qu'elle était au départ, avant toute migration.
  await db.query(await readFile(new URL('../../db/init.sql', import.meta.url), 'utf8'));
  if (migrated) await migrate(db);

  return {
    db,
    async drop() {
      await db.end();
      await admin.query(`DROP DATABASE IF EXISTS ${name}`);
      await admin.end();
    },
  };
}
