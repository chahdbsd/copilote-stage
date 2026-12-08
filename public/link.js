// Ce que lit le bouton « Analyser » : le texte collé garde la priorité,
// le lien n'est lu que si le champ « Annonce » est vide.
export function analysisSource(text, url) {
  if (text.trim()) return 'text';
  if (url.trim()) return 'link';
  return 'none';
}

export const LINK_READ_NOTE = 'Texte récupéré depuis le lien';

// Note affichée après la lecture du lien, avant le résultat de l'analyse.
export function linkNote(truncated) {
  return truncated ? `${LINK_READ_NOTE} (coupé à 20 000 caractères).` : `${LINK_READ_NOTE}.`;
}
