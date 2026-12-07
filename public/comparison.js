// Contenu affiché sous une offre après la comparaison avec le profil.
const VERDICT_LABELS = {
  'bon match': 'Bon match',
  'à voir': 'À voir',
  'peu adapté': 'Peu adapté',
};

export const DECISION_NOTE = "Ce n'est qu'un avis : la décision de postuler reste la tienne.";

// Bouton « Je connais » des points qui manquent : ajoute le point au profil.
export const KNOWN_LABEL = 'Je connais';
export const ADDED_LABEL = 'ajouté ✓';
export const ALREADY_LABEL = 'déjà dans le profil ✓';
export const RERUN_NOTE = 'Relance Comparer pour voir le nouveau résultat.';

export function verdictLabel(verdict) {
  return VERDICT_LABELS[verdict] ?? 'Sans avis';
}

// Deux listes : ce qui correspond, ce qui manque. Une liste vide le dit.
// canAdd : chaque point de la liste peut être ajouté au profil.
export function comparisonSections(result) {
  const list = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item) : []);
  return [
    {
      title: 'Correspond', items: list(result?.matches), empty: "Aucun point commun relevé dans l'offre.", canAdd: false,
    },
    {
      title: 'Manque', items: list(result?.missing), empty: 'Aucune exigence manquante relevée.', canAdd: true,
    },
  ];
}
