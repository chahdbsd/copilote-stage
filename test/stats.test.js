import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../public/stats.js';

test('calcule les chiffres du tableau de bord', () => {
  const stats = summarize([
    { company: 'Société A', city: 'Orléans' },
    { company: 'SOCIETE A', city: 'orleans' },
    { company: 'B', city: 'Tours' },
    { company: 'B', city: '' },
  ]);

  assert.deepEqual(stats, {
    total: 4,
    companies: 2,
    cities: 2,
    byCity: [{ name: 'Orléans', count: 2 }, { name: 'Tours', count: 1 }],
    withoutCity: 1,
  });
});

test('affiche des zéros quand il n\'y a aucune offre', () => {
  assert.deepEqual(summarize([]), {
    total: 0, companies: 0, cities: 0, byCity: [], withoutCity: 0,
  });
});

test('ne calcule plus les offres ajoutées cette semaine', () => {
  const stats = summarize([{ company: 'A', city: 'Tours', created_at: new Date().toISOString() }]);
  assert.equal('thisWeek' in stats, false);
});
