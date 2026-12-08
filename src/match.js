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

// Pluriel simple : « APIs » = « API », « services » = « service ».
// Seul un s ou un x final est retiré, sur un mot de plus de 3 lettres :
// « AWS » ou « iOS » ne changent pas.
function singular(word) {
  return word.length > 3 ? word.replace(/[sx]$/, '') : word;
}

// Texte réduit à ses mots au singulier, entourés d'espaces.
export function looseWords(text) {
  const words = simplify(text).trim().split(' ').filter(Boolean).map(singular);
  return ` ${words.join(' ')} `;
}

// Comme appearsIn, en tolérant le pluriel simple. Mots entiers seulement :
// « Java » n'est pas trouvé dans « JavaScript ».
export function appearsInLoose(value, looseText) {
  const needle = looseWords(value);
  return needle.trim() !== '' && looseText.includes(needle);
}
