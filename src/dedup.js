// H/F, F/H, h-f, F/H/X...
const GENDER_MENTION = /(?<![\p{L}\p{N}])(?:h\s*[/-]\s*f|f\s*[/-]\s*h)(?:\s*\/\s*x)?(?![\p{L}\p{N}])/gu;

function simplify(text) {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(GENDER_MENTION, '')
    // + et # sont gardés pour distinguer C, C++ et C#.
    .replace(/[^\p{L}\p{N}+#]/gu, '');
}

// Renvoie null si l'entreprise ou l'intitulé est vide une fois simplifié.
export function dedupKey({ company, title, city }) {
  const parts = [company, title, city].map(simplify);
  if (!parts[0] || !parts[1]) return null;
  return parts.join('|');
}
