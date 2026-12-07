import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADDED_LABEL, ALREADY_LABEL, comparisonSections, DECISION_NOTE, KNOWN_LABEL, RERUN_NOTE, verdictLabel,
} from '../public/comparison.js';

test('la page montre « Correspond » et « Manque » en deux listes', () => {
  const sections = comparisonSections({ verdict: 'à voir', matches: ['Python', 'SQL'], missing: ['Kubernetes'] });
  assert.deepEqual(sections.map(({ title, items }) => [title, items]), [
    ['Correspond', ['Python', 'SQL']],
    ['Manque', ['Kubernetes']],
  ]);
});

test('une liste vide ou une réponse incomplète ne casse rien', () => {
  for (const result of [{}, null, { matches: 'Python', missing: [null, '', 3] }]) {
    const sections = comparisonSections(result);
    assert.deepEqual(sections.map(({ items }) => items), [[], []]);
    assert.ok(sections.every(({ empty }) => empty.length > 10));
  }
});

test('l\'avis s\'affiche en mots, et la décision reste à l\'utilisateur', () => {
  assert.equal(verdictLabel('bon match'), 'Bon match');
  assert.equal(verdictLabel('à voir'), 'À voir');
  assert.equal(verdictLabel('peu adapté'), 'Peu adapté');
  assert.equal(verdictLabel('85 %'), 'Sans avis');
  assert.match(DECISION_NOTE, /la décision de postuler reste la tienne/);
});

test('seuls les points qui manquent ont le bouton « Je connais »', () => {
  const [matches, missing] = comparisonSections({ matches: ['Python'], missing: ['Jira'] });
  assert.equal(matches.canAdd, false);
  assert.equal(missing.canAdd, true);
  assert.equal(KNOWN_LABEL, 'Je connais');
  assert.equal(ADDED_LABEL, 'ajouté ✓');
  assert.match(ALREADY_LABEL, /déjà dans le profil/);
  assert.equal(RERUN_NOTE, 'Relance Comparer pour voir le nouveau résultat.');
});
