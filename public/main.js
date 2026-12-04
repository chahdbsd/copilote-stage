import { summarize } from '/stats.js';

const form = document.querySelector('#offer-form');
const button = form.querySelector('button');
const message = document.querySelector('#message');
const listInfo = document.querySelector('#list-info');
const list = document.querySelector('#offers');
const chart = document.querySelector('#chart');
const chartInfo = document.querySelector('#chart-info');

function showMessage(kind, text) {
  message.dataset.kind = kind;
  message.textContent = text;
}

// textContent affiche toujours du texte, même si la valeur contient du HTML.
function element(tag, text, className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function isWebLink(url) {
  return URL.canParse(url) && ['http:', 'https:'].includes(new URL(url).protocol);
}

function offerItem(offer) {
  const item = document.createElement('li');
  item.dataset.color = offer.id % 4;
  const place = offer.city ? `${offer.company}, ${offer.city}` : offer.company;
  const date = new Date(offer.created_at).toLocaleDateString('fr-FR', { dateStyle: 'long' });
  item.append(
    element('h3', offer.title),
    element('p', place),
    element('p', `Ajoutée le ${date}`, 'date'),
  );

  if (isWebLink(offer.url)) {
    const link = element('a', "Voir l'offre");
    link.href = offer.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    item.append(link);
  }
  return item;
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

async function addOffer() {
  const offer = Object.fromEntries(new FormData(form));
  offer.url = offer.url.trim();
  if (!offer.url) delete offer.url;

  const response = await fetch('/offers', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(offer),
  });

  if (response.status === 201) {
    showMessage('success', 'Offre ajoutée.');
    form.reset();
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
