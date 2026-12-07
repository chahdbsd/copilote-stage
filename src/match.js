// Comparaison de textes qui ignore majuscules, accents et ponctuation :
// « Société Générale » et « SOCIETE GENERALE » se comparent de la même façon.
export function simplify(text) {
  return ` ${text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim()} `;
}

// Vrai si value apparaît dans un texte déjà passé par simplify().
export function appearsIn(value, simplifiedText) {
  const needle = simplify(value);
  return needle.trim() !== '' && simplifiedText.includes(needle);
}
