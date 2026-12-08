import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';

// Ces tests n'atteignent jamais la base.
const app = buildApp(null);

test('sert la page et ses fichiers', async () => {
  const page = await app.inject('/');
  assert.equal(page.statusCode, 200);
  assert.match(page.headers['content-type'], /^text\/html/);
  assert.match(page.body, /<form id="offer-form"/);
  assert.match(page.body, /<form id="analyze-form"/);
  assert.match(page.body, /<textarea name="text"/);

  const script = await app.inject('/main.js');
  const paths = [
    ...page.body.matchAll(/(?:src|href)="(\/[^"]+)"/g),
    ...script.body.matchAll(/from '(\/[^']+)'/g),
  ];
  // Le lien d'export interroge la base : il est testé dans export.test.js.
  assert.match(page.body, /<a class="export" href="\/offers\/export\.xlsx" download>/);
  paths.splice(paths.findIndex(([, path]) => path === '/offers/export.xlsx'), 1);
  assert.equal(paths.length, 7);
  for (const [, path] of paths) {
    assert.equal((await app.inject(path)).statusCode, 200, path);
  }

  for (const [, id] of page.body.matchAll(/href="#([^"]+)"/g)) {
    assert.ok(page.body.includes(`<section id="${id}"`), `section du menu : ${id}`);
  }
});

test('refuse un lien qui n\'est ni http ni https (400)', async () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'ftp://exemple.test']) {
    const res = await app.inject({
      method: 'POST',
      url: '/offers',
      payload: { company: 'Exemple', title: 'Stage', url },
    });
    assert.equal(res.statusCode, 400, url);
  }
});

test('les cartes n\'affichent plus la date d\'ajout, mais gardent la candidature', async () => {
  const script = (await app.inject('/main.js')).body;
  assert.doesNotMatch(script, /Ajoutée le/);
  assert.doesNotMatch(script, /created_at/);
  assert.match(script, /\['Candidature', offer\.applied_at && formatDay\(offer\.applied_at\)\]/);
});

test('le tableau de bord a 3 carreaux, sans « Ajoutées cette semaine »', async () => {
  const page = (await app.inject('/')).body;
  const start = page.indexOf('<dl class="stats">');
  const stats = page.slice(start, page.indexOf('</dl>', start));
  assert.deepEqual([...stats.matchAll(/data-stat="(\w+)"/g)].map(([, name]) => name), ['total', 'companies', 'cities']);
  assert.match(stats, /<dt>Offres au total<\/dt>/);
  assert.match(stats, /<dt>Entreprises<\/dt>/);
  assert.match(stats, /<dt>Villes<\/dt>/);
  assert.doesNotMatch(page, /Ajoutées cette semaine|thisWeek/);

  // Le calcul de la semaine n'existe plus.
  const module = (await app.inject('/stats.js')).body;
  assert.doesNotMatch(module, /thisWeek|startOfWeek|created_at/);

  // Les 3 carreaux se partagent la ligne, sans place vide pour un quatrième.
  const style = (await app.inject('/style.css')).body;
  assert.match(style, /\.stats \{[^}]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/);
  assert.doesNotMatch(style, /\.stats \{[^}]*repeat\((2|4),/);
  assert.doesNotMatch(style, /\.stats div:nth-child\(4\)/);
});

test('les missions à tirets s\'affichent en liste, un ancien paragraphe tel quel', async () => {
  const script = (await app.inject('/main.js')).body;
  assert.ok(script.includes("import { missionItems } from '/missions.js';"));
  assert.ok(script.includes("term === 'Missions' ? missionsValue(value)"));
  // Une liste <ul> avec une puce <li> par mission, écrite avec textContent.
  assert.ok(script.includes("document.createElement('ul')"));
  assert.ok(script.includes("bullets.append(element('li', item))"));
  // Sans liste (ancien paragraphe), le texte est affiché tel quel.
  assert.ok(script.includes("if (!items) return element('dd', text);"));

  const module = await app.inject('/missions.js');
  assert.equal(module.statusCode, 200);
  assert.match(module.headers['content-type'], /^text\/javascript/);

  // Le formulaire garde un champ texte où les lignes à tirets restent modifiables.
  const page = (await app.inject('/')).body;
  assert.ok(page.includes('<textarea name="missions" maxlength="5000" rows="5" placeholder="- une mission par ligne"></textarea>'));
});

test('bouton « Comparer » sur chaque offre, désactivé sans profil, résultat en listes', async () => {
  const script = (await app.inject('/main.js')).body;
  assert.match(script, /import \{\s+ADDED_LABEL, ALREADY_LABEL, comparisonSections, DECISION_NOTE, KNOWN_LABEL, RERUN_NOTE, verdictLabel,\s+\} from '\/comparison\.js';/);
  assert.ok(script.includes("item.append(compareBlock(offer));"));
  assert.ok(script.includes("element('button', 'Comparer')"));
  // Sans profil : bouton désactivé, relié au message qui explique quoi faire.
  assert.match(script, /if \(!profile\.available\) \{\s+compareButton\.disabled = true;/);
  assert.ok(script.includes("compareButton.setAttribute('aria-describedby', 'compare-info');"));
  assert.ok(script.includes('compareInfo.textContent = profile.available ? \'\' : profile.message;'));
  assert.ok(script.includes("fetch(`/offers/${offer.id}/compare`, { method: 'POST' })"));
  // « Correspond » et « Manque » en listes <ul>, chaque point écrit avec textContent.
  assert.ok(script.includes("points.append(canAdd ? missingPoint(point, result) : element('li', point))"));

  const page = (await app.inject('/')).body;
  assert.ok(page.includes('<p id="compare-info" class="hint" hidden></p>'));
});

test('« Je connais » ajoute le point au profil, puis affiche « ajouté ✓ » sans relancer la comparaison', async () => {
  const script = (await app.inject('/main.js')).body;
  // Seuls les points de « Manque » ont le bouton.
  assert.ok(script.includes('canAdd ? missingPoint(point, result) : element(\'li\', point)'));
  assert.ok(script.includes("fetch('/profile/skills', {"));
  assert.ok(script.includes('body: JSON.stringify({ skill: point })'));
  // Le point est écrit avec textContent (fonction element), jamais en HTML.
  assert.ok(script.includes("item.append(element('span', point), ' ', knownButton);"));
  assert.doesNotMatch(script, /innerHTML|insertAdjacentHTML|outerHTML/);
  // Après l'ajout : le bouton disparaît, remplacé par « ajouté ✓ », et le message invite à relancer.
  assert.ok(script.includes("knownButton.replaceWith(element('span', data.added ? ADDED_LABEL : ALREADY_LABEL, 'added'));"));
  assert.ok(script.includes("result.append(element('p', RERUN_NOTE, 'rerun'))"));
  // La comparaison n'est pas relancée toute seule.
  const addToProfile = script.slice(script.indexOf('async function addToProfile'), script.indexOf('async function loadProfile'));
  assert.doesNotMatch(addToProfile, /compareWithProfile|\/compare/);
});

test('« Analyser » lit le lien si l\'annonce est vide, et remplit le champ Annonce', async () => {
  const script = (await app.inject('/main.js')).body;
  assert.ok(script.includes("import { analysisSource, linkNote } from '/link.js';"));
  assert.ok(script.includes("fetch('/offers/read-link'"));
  // Le texte récupéré va dans le champ « Annonce » pour être relu, puis il est analysé.
  assert.ok(script.includes('analyzeForm.elements.text.value = data.text;'));
  assert.ok(script.includes("if (source === 'link') {"));
  // Rien n'est enregistré : seule l'analyse est appelée ensuite, jamais POST /offers.
  const readLink = script.slice(script.indexOf('async function readLink'), script.indexOf('async function analyze'));
  assert.doesNotMatch(readLink, /'\/offers'/);
  assert.doesNotMatch(readLink, /innerHTML/);

  const page = (await app.inject('/')).body;
  // Titres simples, aide dans les champs (placeholder), plus de texte d'aide à côté.
  const analyzeForm = page.slice(page.indexOf('<form id="analyze-form"'), page.indexOf('</form>'));
  assert.match(analyzeForm, /<label>Annonce\s+<textarea name="text" rows="6" placeholder="Colle l'annonce ici, ou laisse vide et mets seulement le lien"><\/textarea>/);
  assert.match(analyzeForm, /<label>Lien\s+<input name="url" type="url" maxlength="2000" placeholder="https:\/\/…" autocomplete="off">/);
  assert.doesNotMatch(analyzeForm, /class="hint"/);
  assert.doesNotMatch(page, /laisse vide pour lire le lien|lu seulement si l'annonce est vide|Lien de l'annonce/);
});

test('le formulaire d\'enregistrement n\'a plus de consigne au-dessus des champs', async () => {
  const page = (await app.inject('/')).body;
  assert.doesNotMatch(page, /Relis et corrige avant d'enregistrer/);
  assert.doesNotMatch(page, /class="step"/);
  // Le formulaire reste là, et le message après l'analyse ne change pas.
  assert.match(page, /<form id="offer-form" novalidate>\s+<label>Entreprise/);
  const script = (await app.inject('/main.js')).body;
  assert.ok(script.includes("Relis tout avant d'enregistrer."));
});
