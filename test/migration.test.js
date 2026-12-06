import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { migrate } from '../src/migrate.js';
import { createTempDatabase } from './helpers/temp-db.js';

let temp;

// La base part de init.sql, comme une base créée avant le suivi des candidatures.
before(async () => {
  temp = await createTempDatabase({ migrated: false });
});

after(() => temp.drop());

test('la migration garde les offres existantes et ne s\'applique qu\'une fois', async () => {
  const { db } = temp;
  await db.query(
    `INSERT INTO offers (company, title, city, url, dedup_key)
     VALUES ('Exemple', 'Stage web', 'Tours', 'https://exemple.test/offre', 'exemple|stage web|tours')`,
  );
  const [before] = (await db.query('SELECT * FROM offers')).rows;

  assert.deepEqual(await migrate(db), ['001_suivi_candidatures.sql']);

  const [after] = (await db.query('SELECT * FROM offers')).rows;
  for (const key of Object.keys(before)) assert.deepEqual(after[key], before[key], key);
  assert.equal(after.status, 'a_postuler');
  assert.equal(after.applied_at, null);
  assert.equal(after.start_date, null);
  for (const key of ['missions', 'technologies', 'tools', 'duration', 'notes']) {
    assert.equal(after[key], '', key);
  }

  // Deuxième lancement : rien à faire, rien d'appliqué deux fois.
  assert.deepEqual(await migrate(db), []);
  const { rows } = await db.query('SELECT name FROM schema_migrations');
  assert.deepEqual(rows, [{ name: '001_suivi_candidatures.sql' }]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM offers')).rows[0].n, 1);
});

test('la base refuse un statut inconnu', async () => {
  await assert.rejects(
    temp.db.query("UPDATE offers SET status = 'perdu'"),
    /offers_status_check/,
  );
});
