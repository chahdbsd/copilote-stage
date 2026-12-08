// Texte lisible d'une page HTML, pour l'analyse de l'annonce.
// Sans dépendance : script, style, navigation et pied de page sont retirés,
// les blocs deviennent des lignes et les éléments de liste des tirets.

export const MAX_PAGE_TEXT = 20_000;
export const MIN_PAGE_TEXT = 200;
export const EMPTY_PAGE_MESSAGE = "Cette page ne donne pas son texte (page dynamique ou bloquée). Colle le texte de l'annonce.";

// Parties retirées avec tout leur contenu (le titre est repris à part).
const REMOVED = new Set(['title', 'script', 'style', 'noscript', 'template', 'svg', 'iframe', 'nav', 'footer', 'button', 'select']);
// Leur contenu est du texte brut : une balise à l'intérieur n'en est pas une.
const RAW = new Set(['title', 'script', 'style']);
// Balises qui commencent une nouvelle ligne.
const BLOCKS = 'address|article|aside|blockquote|br|dd|div|dl|dt|fieldset|figcaption|figure|h[1-6]|header|hr|main|ol|p|pre|section|table|tbody|thead|tfoot|tr|ul';

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', ndash: '–', mdash: '—',
  bull: '•', middot: '·', euro: '€', eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë',
  agrave: 'à', acirc: 'â', ccedil: 'ç', icirc: 'î', iuml: 'ï', ocirc: 'ô', ugrave: 'ù',
  ucirc: 'û', uuml: 'ü', Eacute: 'É', Egrave: 'È', Agrave: 'À', Ccedil: 'Ç', oelig: 'œ',
};

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (entity, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return ENTITIES[name] ?? entity;
  });
}

// Retire les parties de REMOVED avec leur contenu, même imbriquées, en une
// seule lecture : une page piégée ne peut pas bloquer l'API.
// Une partie jamais fermée est retirée jusqu'à la fin.
function removeElements(html) {
  let out = '';
  let last = 0;
  let inside = null;
  let depth = 0;
  for (const match of html.matchAll(/<(\/?)([a-z][a-z0-9-]*)\b[^<>]*>/gi)) {
    const [tag, closing, rawName] = match;
    const name = rawName.toLowerCase();
    if (inside === null) {
      if (!closing && REMOVED.has(name) && !tag.endsWith('/>')) {
        out += `${html.slice(last, match.index)} `;
        inside = name;
        depth = 1;
      }
    } else if (name === inside && (closing || !RAW.has(name))) {
      depth += closing ? -1 : 1;
      if (depth === 0) {
        inside = null;
        last = match.index + tag.length;
      }
    }
  }
  return inside === null ? out + html.slice(last) : out;
}

// Coupe à 20 000 caractères au plus, en fin de ligne si possible.
function limit(text) {
  if (text.length <= MAX_PAGE_TEXT) return { text, truncated: false };
  const cut = text.slice(0, MAX_PAGE_TEXT);
  const end = cut.lastIndexOf('\n');
  return { text: (end > MAX_PAGE_TEXT / 2 ? cut.slice(0, end) : cut).trimEnd(), truncated: true };
}

// Titre de la page (souvent l'intitulé du poste). Cherché sans expression
// régulière ouverte : une page piégée ne peut pas bloquer l'API.
function pageTitle(html) {
  const lower = html.toLowerCase();
  const open = lower.indexOf('<title');
  if (open === -1) return '';
  const start = lower.indexOf('>', open);
  const end = lower.indexOf('</title', start);
  return start === -1 || end === -1 ? '' : html.slice(start + 1, end);
}

// Renvoie { text, truncated }.
export function pageText(html) {
  const title = pageTitle(html);
  const body = removeElements(html.replace(/<!--[\s\S]*?(-->|$)/g, ' '))
    .replace(/<li\b[^<>]*>/gi, '\n- ')
    .replace(/<(td|th)\b[^<>]*>/gi, ' ')
    .replace(new RegExp(`</?(?:${BLOCKS})\\b[^<>]*>`, 'gi'), '\n')
    .replace(/<\/li\s*>/gi, '\n')
    .replace(/<[^<>]*>/g, ' ');

  const lines = decodeEntities(`${title}\n${body}`)
    .split(/\r?\n/)
    .map((line) => line.replace(/[\s ]+/g, ' ').trim())
    // Un tiret seul (élément de liste vide) ne sert à rien.
    .filter((line) => line !== '-')
    // Une seule ligne vide de suite.
    .filter((line, i, all) => line !== '' || all[i - 1] !== '');

  // Pas de ligne vide entre deux éléments d'une même liste.
  const isItem = (line) => line?.startsWith('- ');
  const kept = lines.filter((line, i) => line !== '' || !(isItem(lines[i - 1]) && isItem(lines[i + 1])));

  const text = kept.join('\n').trim();
  return limit(text);
}

// Une page qui demande un mot de passe est une page de connexion.
export function needsLogin(html) {
  return /<input\b[^<>]*\btype\s*=\s*["']?password\b/i.test(html);
}
