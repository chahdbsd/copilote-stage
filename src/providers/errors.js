// Erreur d'un fournisseur, rangée dans une catégorie commune :
// timeout, network, rate, unavailable, auth, request, refusal, truncated ou unknown.
export class ProviderError extends Error {
  constructor(kind) {
    super(kind);
    this.name = 'ProviderError';
    this.kind = kind;
  }
}

// Catégorie d'une réponse HTTP d'erreur, commune à tous les fournisseurs.
export function kindFromStatus(status) {
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'rate';
  if (status >= 500) return 'unavailable';
  if (status >= 400) return 'request';
  return 'unknown';
}
