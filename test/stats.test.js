import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../public/stats.js';

test('calcule les chiffres du tableau de bord', () => {
  const wednesday = new Date(2026, 0, 14, 12);
  const monday = new Date(2026, 0, 12, 0, 0).toISOString();
  const sunday = new Date(2026, 0, 11, 23, 59).toISOString();

  const stats = summarize([
    { company: 'Société A', city: 'Orléans', created_at: monday },
    { company: 'SOCIETE A', city: 'orleans', created_at: sunday },
    { company: 'B', city: 'Tours', created_at: sunday },
    { company: 'B', city: '', created_at: sunday },
  ], wednesday);

  assert.deepEqual(stats, {
    total: 4,
    companies: 2,
    cities: 2,
    thisWeek: 1,
    byCity: [{ name: 'Orléans', count: 2 }, { name: 'Tours', count: 1 }],
    withoutCity: 1,
  });
});

test('affiche des zéros quand il n\'y a aucune offre', () => {
  assert.deepEqual(summarize([]), {
    total: 0, companies: 0, cities: 0, thisWeek: 0, byCity: [], withoutCity: 0,
  });
});
