import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_PAGE_TEXT, needsLogin, pageText,
} from '../src/page-text.js';

const annonce = `<!doctype html>
<html><head>
  <title>Stage développeur web &ndash; Société Exemple</title>
  <style>body { color: red }</style>
  <script>window.secret = "ne pas lire";</script>
</head>
<body>
  <header><a href="/">Accueil</a></header>
  <nav><ul><li>Offres</li><li>Entreprises</li></ul></nav>
  <main>
    <h1>Stage développeur web</h1>
    <p>Société Exemple &amp; associés, à Lyon.<br>Début : mars 2027 (6&nbsp;mois).</p>
    <h2>Missions</h2>
    <ul>
      <li>Créer des tableaux de bord</li>
      <li>Écrire des tests</li>
    </ul>
    <!-- commentaire caché -->
    <script type="application/json">{"piste": "invisible"}</script>
    <table><tr><td>Technologies</td><td>React, Node.js</td></tr></table>
    <noscript>Activez JavaScript</noscript>
    <button>Postuler</button>
  </main>
  <footer><p>Mentions légales</p><nav>Plan du site</nav></footer>
</body></html>`;

test('garde le texte de l\'annonce, retire script, style, navigation et pied de page', () => {
  const { text, truncated } = pageText(annonce);
  assert.equal(truncated, false);
  assert.equal(text, [
    'Stage développeur web – Société Exemple',
    '',
    'Accueil',
    '',
    'Stage développeur web',
    '',
    'Société Exemple & associés, à Lyon.',
    'Début : mars 2027 (6 mois).',
    '',
    'Missions',
    '',
    '- Créer des tableaux de bord',
    '- Écrire des tests',
    '',
    'Technologies React, Node.js',
  ].join('\n'));
  for (const hidden of ['color: red', 'ne pas lire', 'invisible', 'commentaire', 'Offres', 'Mentions légales', 'Plan du site', 'Activez', 'Postuler']) {
    assert.ok(!text.includes(hidden), hidden);
  }
});

test('le texte des balises reste du texte, entités décodées une seule fois', () => {
  const { text } = pageText('<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp;lt; &#233;t&#xE9;</p>');
  assert.equal(text, '<script>alert(1)</script> &lt; été');
});

test('navigation imbriquée et script jamais fermé : retirés', () => {
  assert.equal(pageText('<p>Avant</p><nav><nav>a</nav>b</nav><p>Après</p>').text, 'Avant\n\nAprès');
  assert.equal(pageText('<p>Texte</p><script>var x = "<p>non</p>"').text, 'Texte');
});

test('texte limité à 20 000 caractères, coupé en fin de ligne', () => {
  const line = `<p>${'mot '.repeat(24)}</p>`;
  const { text, truncated } = pageText(line.repeat(400));
  assert.equal(truncated, true);
  assert.ok(text.length <= MAX_PAGE_TEXT);
  assert.match(text, /mot$/);

  const long = pageText(`<p>${'x'.repeat(MAX_PAGE_TEXT + 50)}</p>`);
  assert.equal(long.text.length, MAX_PAGE_TEXT);
});

test('une page vide donne un texte vide', () => {
  assert.equal(pageText('').text, '');
  assert.equal(pageText('<html><body><div id="app"></div><script src="/app.js"></script></body></html>').text, '');
});

test('une page piégée de 1 Mo est lue vite (pas de blocage de l\'API)', () => {
  for (const html of [
    '<'.repeat(1_000_000),
    '<title>'.repeat(140_000),
    '<input '.repeat(140_000),
    `${'<nav><p>'.repeat(120_000)}${'</nav>'.repeat(120_000)}`,
    '<!--'.repeat(250_000),
  ]) {
    const start = performance.now();
    pageText(html);
    needsLogin(html);
    assert.ok(performance.now() - start < 1000, html.slice(0, 10));
  }
});

test('repère une page de connexion (champ mot de passe)', () => {
  assert.equal(needsLogin('<form><input name="p" type="password"></form>'), true);
  assert.equal(needsLogin("<input type='PASSWORD'>"), true);
  assert.equal(needsLogin(annonce), false);
});
