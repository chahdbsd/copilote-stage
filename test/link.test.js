import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analysisSource, LINK_READ_NOTE, linkNote } from '../public/link.js';

test('le texte collé garde la priorité sur le lien', () => {
  assert.equal(analysisSource('Texte de l\'annonce', 'https://emploi.exemple.fr/offre'), 'text');
  assert.equal(analysisSource('Texte', ''), 'text');
  assert.equal(analysisSource('', 'https://emploi.exemple.fr/offre'), 'link');
  assert.equal(analysisSource('   \n ', 'https://emploi.exemple.fr/offre'), 'link');
  assert.equal(analysisSource('  ', '  '), 'none');
});

test('message « Texte récupéré depuis le lien »', () => {
  assert.equal(LINK_READ_NOTE, 'Texte récupéré depuis le lien');
  assert.equal(linkNote(false), 'Texte récupéré depuis le lien.');
  assert.equal(linkNote(true), 'Texte récupéré depuis le lien (coupé à 20 000 caractères).');
});
