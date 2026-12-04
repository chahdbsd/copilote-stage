// enlève la mention H/F
const GENDER_MENTION = /(?<![\p{L}\p{N}])(?:h\s*[/-]\s*f|f\s*[/-]\s*h)(?:\s*\/\s*x)?(?![\p{L}\p{N}])/gu;

function simplify(text) {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(GENDER_MENTION, '')
    // on garde + et # (C++, C#)
    .replace(/[^\p{L}\p{N}+#]/gu, '');
}

// null si pas d'entreprise ou pas de titre
export function dedupKey({ company, title, city }) {
  const parts = [company, title, city].map(simplify);
  if (!parts[0] || !parts[1]) return null;
  return parts.join('|');
}
