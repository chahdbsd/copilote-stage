import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missionItems } from '../public/missions.js';

test('des lignes à tirets deviennent une liste de missions', () => {
  assert.deepEqual(missionItems('- Créer des tableaux de bord\n- Écrire les tests'), [
    'Créer des tableaux de bord',
    'Écrire les tests',
  ]);
  // Retours à la ligne Windows, lignes vides, espaces et puces « • » acceptés.
  assert.deepEqual(missionItems('  - Analyser les besoins\r\n\r\n• Documenter  \n'), [
    'Analyser les besoins',
    'Documenter',
  ]);
});

test('un ancien paragraphe sans tirets n\'est pas une liste : il s\'affiche tel quel', () => {
  assert.equal(missionItems('Créer des tableaux de bord et écrire les tests.'), null);
  assert.equal(missionItems('Première phrase.\nDeuxième phrase.'), null);
  // Un texte mélangé reste aussi un paragraphe, pour ne rien perdre.
  assert.equal(missionItems('Missions :\n- Créer des tableaux de bord'), null);
  assert.equal(missionItems('-5 % de temps de chargement'), null);
});

test('un texte vide ou absent ne casse rien', () => {
  for (const value of ['', '   ', '\n\n', '-', '- ', null, undefined]) {
    assert.equal(missionItems(value), null, JSON.stringify(value));
  }
});

test('le HTML d\'une mission reste du texte', () => {
  // La page écrit chaque mission avec textContent : rien n'est interprété.
  assert.deepEqual(missionItems('- <img src=x onerror=alert(1)>'), ['<img src=x onerror=alert(1)>']);
});
