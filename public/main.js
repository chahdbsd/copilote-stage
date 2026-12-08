import {
  ADDED_LABEL, ALREADY_LABEL, comparisonSections, DECISION_NOTE, KNOWN_LABEL, RERUN_NOTE, verdictLabel,
} from '/comparison.js';
import { analysisSource, linkNote } from '/link.js';
import { missionItems } from '/missions.js';
import { summarize } from '/stats.js';

const form = document.querySelector('#offer-form');
const button = form.querySelector('button');
const message = document.querySelector('#message');
const listInfo = document.querySelector('#list-info');
const list = document.querySelector('#offers');
const chart = document.querySelector('#chart');
const chartInfo = document.querySelector('#chart-info');
const analyzeForm = document.querySelector('#analyze-form');
const analyzeButton = analyzeForm.querySelector('button');
const analyzeMessage = document.querySelector('#analyze-message');
const startDateRead = document.querySelector('#start-date-read');
const compareInfo = document.querySelector('#compare-info');

// Sans profil utilisable, le bouton « Comparer » est désactivé et
// compareInfo explique comment créer le profil.
let profile = { available: false, message: '' };

const NOT_SPECIFIED = 'non précisé';
const MAX_TEXT_LENGTH = 20000;
// Champs du formulaire préremplis par l'analyse (la date de début est à part).
// Un champ vide ou une date incomplète est signalé « à compléter ».
const PREFILLED = ['company', 'title', 'city', 'duration', 'missions', 'technologies', 'tools', 'url'];

function showMessage(kind, text) {
  message.dataset.kind = kind;
  message.textContent = text;
}

function showAnalyzeMessage(kind, text) {
  analyzeMessage.dataset.kind = kind;
  analyzeMessage.textContent = text;
}

// textContent affiche toujours du texte, même si la valeur contient du HTML.
function element(tag, text, className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

const STATUSES = {
  a_postuler: 'À postuler',
  postule: 'Postulé',
  entretien: 'Entretien',
  refuse: 'Refusé',
  accepte: 'Accepté',
};

// « 2026-12-06 » → « 6 décembre 2026 », sans décalage de fuseau horaire.
function formatDay(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('fr-FR', { dateStyle: 'long' });
}

function isWebLink(url) {
  return URL.canParse(url) && ['http:', 'https:'].includes(new URL(url).protocol);
}

function offerItem(offer) {
  const item = document.createElement('li');
  item.dataset.color = offer.id % 4;
  const place = offer.city ? `${offer.company}, ${offer.city}` : offer.company;
  item.dataset.id = offer.id;
  item.append(
    element('h3', offer.title),
    element('p', place),
    statusPicker(offer),
  );

  const facts = [
    ['Candidature', offer.applied_at && formatDay(offer.applied_at)],
    ['Début', offer.start_date && formatDay(offer.start_date)],
    ['Durée', offer.duration],
    ['Missions', offer.missions],
    ['Technologies', offer.technologies],
    ['Outils', offer.tools],
    ['Notes', offer.notes],
  ].filter(([, value]) => value);
  if (facts.length) {
    const list = document.createElement('dl');
    list.className = 'facts';
    for (const [term, value] of facts) {
      const row = document.createElement('div');
      row.append(element('dt', term), term === 'Missions' ? missionsValue(value) : element('dd', value));
      list.append(row);
    }
    item.append(list);
  }

  if (isWebLink(offer.url)) {
    const link = element('a', "Voir l'offre");
    link.href = offer.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    item.append(link);
  }
  item.append(compareBlock(offer));
  return item;
}

function compareBlock(offer) {
  const block = element('div', '', 'compare');
  const compareButton = element('button', 'Comparer');
  compareButton.type = 'button';
  const result = element('div', '', 'comparison');
  result.setAttribute('aria-live', 'polite');
  if (!profile.available) {
    compareButton.disabled = true;
    compareButton.setAttribute('aria-describedby', 'compare-info');
    compareButton.title = profile.message;
  }
  compareButton.addEventListener('click', () => compareWithProfile(offer, compareButton, result));
  block.append(compareButton, result);
  return block;
}

async function compareWithProfile(offer, compareButton, result) {
  compareButton.disabled = true;
  compareButton.textContent = 'Comparaison…';
  result.replaceChildren(element('p', 'Comparaison avec ton profil en cours…', 'hint'));
  try {
    let response;
    try {
      response = await fetch(`/offers/${offer.id}/compare`, { method: 'POST' });
    } catch {
      throw new Error("Impossible de joindre l'API. Vérifie qu'elle est lancée.");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'La comparaison a échoué. Réessaie.');
    showComparison(result, data);
  } catch (err) {
    result.replaceChildren(element('p', err.message, 'status-error'));
  } finally {
    compareButton.disabled = false;
    compareButton.textContent = 'Comparer';
  }
}

// « Correspond » et « Manque » en listes ; chaque point est écrit avec textContent.
function showComparison(result, data) {
  const verdict = element('p', '', 'verdict');
  verdict.append(element('strong', 'Avis : '), document.createTextNode(verdictLabel(data.verdict)));
  result.replaceChildren(verdict);
  for (const { title, items, empty, canAdd } of comparisonSections(data)) {
    result.append(element('h4', title));
    if (items.length) {
      const points = document.createElement('ul');
      for (const point of items) points.append(canAdd ? missingPoint(point, result) : element('li', point));
      result.append(points);
    } else {
      result.append(element('p', empty, 'hint'));
    }
  }
  result.append(element('p', DECISION_NOTE, 'hint'));
}

// Un point qui manque, avec le bouton « Je connais » qui l'ajoute au profil.
function missingPoint(point, result) {
  const item = document.createElement('li');
  const knownButton = element('button', KNOWN_LABEL, 'known');
  knownButton.type = 'button';
  knownButton.setAttribute('aria-label', `${KNOWN_LABEL} : ${point}`);
  knownButton.addEventListener('click', () => addToProfile(point, item, knownButton, result));
  item.append(element('span', point), ' ', knownButton);
  return item;
}

// Ajoute le point au profil. La comparaison n'est pas relancée toute seule.
async function addToProfile(point, item, knownButton, result) {
  knownButton.disabled = true;
  item.querySelector('.status-error')?.remove();
  try {
    let response;
    try {
      response = await fetch('/profile/skills', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ skill: point }),
      });
    } catch {
      throw new Error("Impossible de joindre l'API. Vérifie qu'elle est lancée.");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || "Le point n'a pas pu être ajouté au profil.");
    knownButton.replaceWith(element('span', data.added ? ADDED_LABEL : ALREADY_LABEL, 'added'));
    if (!result.querySelector('.rerun')) result.append(element('p', RERUN_NOTE, 'rerun'));
  } catch (err) {
    knownButton.disabled = false;
    item.append(element('span', ` ${err.message}`, 'status-error'));
  }
}

async function loadProfile() {
  try {
    const response = await fetch('/profile');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    profile = await response.json();
  } catch {
    profile = { available: false, message: "Impossible de vérifier le profil. Recharge la page pour réessayer." };
  }
  compareInfo.textContent = profile.available ? '' : profile.message;
  compareInfo.hidden = profile.available;
}

// Une mission par ligne « - … » : une liste à puces. Sinon (ancien paragraphe),
// le texte s'affiche tel quel.
function missionsValue(text) {
  const items = missionItems(text);
  if (!items) return element('dd', text);
  const value = element('dd', '', 'missions');
  const bullets = document.createElement('ul');
  for (const item of items) bullets.append(element('li', item));
  value.append(bullets);
  return value;
}

function statusPicker(offer) {
  const label = element('label', 'Statut', 'status');
  const select = document.createElement('select');
  select.dataset.status = offer.status;
  for (const [value, text] of Object.entries(STATUSES)) {
    const option = element('option', text);
    option.value = value;
    option.selected = value === offer.status;
    select.append(option);
  }
  select.addEventListener('change', () => changeStatus(offer, select));
  label.append(select);
  return label;
}

async function changeStatus(offer, select) {
  select.disabled = true;
  try {
    const response = await fetch(`/offers/${offer.id}/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: select.value }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    // La carte est redessinée : la date de candidature a pu être remplie.
    const card = offerItem(await response.json());
    select.closest('li').replaceWith(card);
    card.querySelector('select').focus();
  } catch {
    select.value = offer.status;
    select.disabled = false;
    const item = select.closest('li');
    item.querySelector('.status-error')?.remove();
    item.append(element('p', "Le statut n'a pas pu être enregistré. Réessaie.", 'status-error'));
  }
}

function svgElement(tag, attributes, text = '') {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.textContent = text;
  return node;
}

function chartRows({ byCity, withoutCity }) {
  const rows = byCity.slice(0, 7);
  const others = byCity.slice(7).reduce((sum, city) => sum + city.count, 0);
  if (others) rows.push({ name: 'Autres villes', count: others, other: true });
  if (withoutCity) rows.push({ name: 'Ville non précisée', count: withoutCity, other: true });
  return rows;
}

function drawChart(stats) {
  const rows = chartRows(stats);
  const rowHeight = 50;
  const max = Math.max(...rows.map((row) => row.count));

  chart.setAttribute('height', rows.length * rowHeight);
  chart.setAttribute('aria-label', rows.map((row) => `${row.name} : ${row.count}`).join(', '));
  chart.replaceChildren(...rows.map(({ name, count, other }, index) => {
    const top = index * rowHeight;
    const width = (count / max) * 88;
    const label = name.length > 30 ? `${name.slice(0, 29)}…` : name;
    // La barre dépasse de 4 px à gauche : seul son bout droit paraît arrondi.
    const bar = svgElement('rect', { x: -4, y: top + 22, height: 16, rx: 4 });
    bar.style.width = `calc(${width}% + 4px)`;

    const group = svgElement('g', { class: other ? 'other' : '' });
    group.append(
      svgElement('title', {}, `${name} : ${count}`),
      svgElement('text', { x: 0, y: top + 15 }, label),
      bar,
      svgElement('text', { x: `${width}%`, dx: 8, y: top + 35, class: 'value' }, count),
    );
    return group;
  }));
}

function showStats(offers) {
  const stats = summarize(offers);
  for (const node of document.querySelectorAll('[data-stat]')) {
    node.textContent = stats[node.dataset.stat];
  }
  chartInfo.textContent = offers.length ? '' : 'Le graphique se dessinera avec ta première offre.';
  drawChart(stats);
}

async function loadOffers() {
  await loadProfile();
  try {
    const response = await fetch('/offers');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const offers = await response.json();
    list.replaceChildren(...offers.map(offerItem));
    showStats(offers);
    listInfo.textContent = offers.length ? '' : "Ta liste n'attend que sa première offre. Ajoute celle qui te fait envie, même si tu hésites encore.";
  } catch {
    listInfo.textContent = 'Impossible de charger les offres. Recharge la page pour réessayer.';
    chartInfo.textContent = 'Graphique indisponible.';
  }
}

// Un champ « non précisé » reste vide, avec ce mot en indication et un fond qui le signale.
function markField(input, value) {
  input.dataset.placeholder ??= input.placeholder;
  const missing = !value || value === NOT_SPECIFIED;
  input.value = missing ? '' : value;
  input.classList.toggle('missing', missing);
  input.placeholder = missing ? NOT_SPECIFIED : input.dataset.placeholder;
  return missing;
}

function clearMarks() {
  for (const input of form.querySelectorAll('.missing')) {
    input.classList.remove('missing');
    input.placeholder = input.dataset.placeholder ?? '';
  }
  startDateRead.textContent = '';
}

function prefill(fields) {
  form.reset();
  clearMarks();
  let missing = 0;
  for (const name of PREFILLED) {
    const empty = markField(form.elements[name], fields[name]);
    // Une annonce sans lien n'est pas un manque à signaler.
    if (name === 'url') {
      form.elements.url.classList.remove('missing');
      form.elements.url.placeholder = form.elements.url.dataset.placeholder;
    } else if (empty) {
      missing += 1;
    }
  }

  // Le champ date n'accepte que AAAA-MM-JJ : sinon, la date lue est affichée à côté.
  const start = fields.start_date ?? NOT_SPECIFIED;
  const exactDate = /^\d{4}-\d{2}-\d{2}$/.test(start);
  if (markField(form.elements.start_date, exactDate ? start : '')) missing += 1;
  if (!exactDate && start !== NOT_SPECIFIED) {
    startDateRead.textContent = `Lu dans l'annonce : ${start}`;
  }

  form.querySelector('details').open = true;
  return missing;
}

// Lit la page du lien et met son texte dans le champ « Annonce », pour le relire.
// Renvoie la note à afficher, ou null si la page n'a pas pu être lue.
async function readLink(url) {
  showAnalyzeMessage('info', 'Lecture de la page du lien…');
  const response = await fetch('/offers/read-link', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    showAnalyzeMessage('error', data.message ?? "La page n'a pas pu être lue. Colle le texte de l'annonce.");
    return null;
  }
  analyzeForm.elements.text.value = data.text;
  return linkNote(data.truncated);
}

async function analyze() {
  let text = analyzeForm.elements.text.value.trim();
  const url = analyzeForm.elements.url.value.trim();
  const source = analysisSource(text, url);
  if (source === 'none') {
    showAnalyzeMessage('error', "Colle le texte de l'annonce, ou indique son lien, avant de lancer l'analyse.");
    return;
  }
  if (url && !isWebLink(url)) {
    showAnalyzeMessage('error', 'Le lien doit commencer par http:// ou https://.');
    return;
  }
  // Le texte collé garde la priorité : le lien n'est lu que sans texte.
  let note = '';
  if (source === 'link') {
    note = await readLink(url);
    if (note === null) return;
    text = analyzeForm.elements.text.value.trim();
    note += ' ';
  }
  if (text.length > MAX_TEXT_LENGTH) {
    showAnalyzeMessage('error', `L'annonce est trop longue (${text.length} caractères, ${MAX_TEXT_LENGTH} au maximum). Garde seulement la description du poste.`);
    return;
  }

  showAnalyzeMessage('info', `${note}Analyse en cours… Cela peut prendre jusqu'à 40 secondes.`);
  const response = await fetch('/offers/analyze', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(url ? { text, url } : { text }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    showAnalyzeMessage('error', `${note}${data.message ?? "L'analyse a échoué. Remplis le formulaire à la main."}`);
    return;
  }

  const missing = prefill(data);
  showAnalyzeMessage('success', note + (missing
    ? `Formulaire prérempli. ${missing} champ${missing > 1 ? 's' : ''} à compléter (en jaune). Relis tout avant d'enregistrer.`
    : 'Formulaire prérempli. Relis tout avant d\'enregistrer.'));
  form.elements.company.focus();
}

analyzeForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  analyzeButton.disabled = true;
  try {
    await analyze();
  } catch {
    showAnalyzeMessage('error', "L'analyse n'a pas pu être lancée. Vérifie que l'API est démarrée.");
  } finally {
    analyzeButton.disabled = false;
  }
});

// Dès qu'on corrige un champ signalé, il n'est plus marqué.
form.addEventListener('input', (event) => event.target.classList.remove('missing'));

async function addOffer() {
  const offer = Object.fromEntries(new FormData(form));
  offer.url = offer.url.trim();
  // Un champ facultatif laissé vide n'est pas envoyé.
  for (const key of ['url', 'start_date', 'applied_at']) {
    if (!offer[key]) delete offer[key];
  }

  const response = await fetch('/offers', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(offer),
  });

  if (response.status === 201) {
    showMessage('success', 'Offre enregistrée.');
    form.reset();
    clearMarks();
    analyzeForm.reset();
    analyzeMessage.textContent = '';
    form.elements.company.focus();
    await loadOffers();
  } else if (response.status === 409) {
    showMessage('warning', "Cette offre existe déjà. Elle n'a pas été ajoutée une deuxième fois.");
  } else if (response.status === 400) {
    const { code, message: reason } = await response.json();
    // Les longueurs sont limitées par le formulaire : seul le lien peut échouer ici.
    showMessage('error', code === 'FST_ERR_VALIDATION'
      ? 'Le lien doit commencer par http:// ou https://.'
      : reason);
  } else {
    throw new Error(`HTTP ${response.status}`);
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  button.disabled = true;
  try {
    await addOffer();
  } catch {
    showMessage('error', "L'offre n'a pas pu être enregistrée. Vérifie que l'API et la base sont lancées.");
  } finally {
    button.disabled = false;
  }
});

loadOffers();
