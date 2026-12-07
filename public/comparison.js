// Contenu affiché sous une offre après la comparaison avec le profil.
const VERDICT_LABELS = {
  'bon match': 'Bon match',
  'à voir': 'À voir',
  'peu adapté': 'Peu adapté',
};

export const DECISION_NOTE = "Ce n'est qu'un avis : la décision de postuler reste la tienne.";

export function verdictLabel(verdict) {
  return VERDICT_LABELS[verdict] ?? 'Sans avis';
}

// Deux listes : ce qui correspond, ce qui manque. Une liste vide le dit.
export function comparisonSections(result) {
  const list = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item) : []);
  return [
    { title: 'Correspond', items: list(result?.matches), empty: "Aucun point commun relevé dans l'offre." },
    { title: 'Manque', items: list(result?.missing), empty: 'Aucune exigence manquante relevée.' },
  ];
}
