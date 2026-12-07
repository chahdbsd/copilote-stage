import { createAnthropic } from './providers/anthropic.js';
import { createGemini } from './providers/gemini.js';
import { createMistral } from './providers/mistral.js';
import { ProviderError } from './providers/errors.js';

// Appel au fournisseur d'IA choisi, partagé par l'extraction et la comparaison :
// même format JSON imposé, même délai maximum, même nouvelle tentative,
// mêmes messages d'erreur.

export { ProviderError };

// 20 secondes par essai et une seule nouvelle tentative : 40 secondes au plus.
const TIMEOUT_MS = 20_000;
const ATTEMPTS = 2;
const RETRY_DELAY_MS = 500;

// Fournisseurs possibles. Chaque modèle par défaut est un modèle économique,
// suffisant pour relever des champs dans une annonce.
export const PROVIDERS = {
  mistral: {
    label: 'Mistral',
    keyVariable: 'MISTRAL_API_KEY',
    modelVariable: 'MISTRAL_MODEL',
    defaultModel: 'mistral-small-latest',
    create: createMistral,
  },
  gemini: {
    label: 'Gemini',
    keyVariable: 'GEMINI_API_KEY',
    modelVariable: 'GEMINI_MODEL',
    defaultModel: 'gemini-3.5-flash-lite',
    create: createGemini,
  },
  anthropic: {
    label: 'Anthropic',
    keyVariable: 'ANTHROPIC_API_KEY',
    modelVariable: 'ANTHROPIC_MODEL',
    defaultModel: 'claude-haiku-5-5',
    create: createAnthropic,
  },
};
export const DEFAULT_PROVIDER = 'gemini';

// Erreur dont le message peut être montré tel quel à l'utilisateur.
export class AiError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = 'AiError';
    this.statusCode = statusCode;
  }
}

// Ce que chaque usage dit quand l'IA refuse, s'arrête ou répond mal.
// Les autres messages (clé, délai, réseau…) sont communs.
export const EXTRACTION_WORDING = {
  refusal: (label) => `${label} a refusé d'analyser ce texte. Remplis le formulaire à la main.`,
  truncated: "L'analyse n'a pas pu aller au bout. Réessaie avec une annonce plus courte.",
  failed: "L'analyse a échoué. Réessaie ou remplis le formulaire à la main.",
  unreadable: "L'analyse a renvoyé une réponse illisible. Réessaie.",
};

const RETRIED = new Set(['timeout', 'network', 'rate', 'unavailable']);

function explain(kind, provider, wording) {
  const { label, keyVariable, modelVariable } = provider;
  switch (kind) {
    case 'timeout':
      return new AiError(504, `${label} a mis trop de temps à répondre. Réessaie dans un instant.`);
    case 'auth':
      return new AiError(502, `La clé ${keyVariable} a été refusée par ${label}. Vérifie-la dans le fichier .env.`);
    case 'rate':
      return new AiError(503, `Trop de demandes envoyées à ${label}. Réessaie dans une minute.`);
    case 'network':
      return new AiError(503, `Impossible de joindre ${label}. Vérifie la connexion internet.`);
    case 'unavailable':
      return new AiError(503, `${label} est indisponible pour le moment. Réessaie plus tard.`);
    case 'request':
      return new AiError(502, `${label} a refusé la demande. Vérifie le modèle choisi (${modelVariable}).`);
    case 'refusal':
      return new AiError(422, wording.refusal(label));
    case 'truncated':
      return new AiError(502, wording.truncated);
    default:
      return new AiError(502, wording.failed);
  }
}

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Appelle le fournisseur avec un délai maximum par essai, et une seule
// nouvelle tentative si l'erreur est passagère.
async function generateWithRetry(adapter, request, { timeoutMs, retryDelayMs }) {
  for (let attempt = 1; ; attempt += 1) {
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      return await adapter.generate({ ...request, signal });
    } catch (err) {
      let kind = 'unknown';
      if (err instanceof ProviderError) kind = err.kind;
      else if (signal.aborted) kind = 'timeout';
      else kind = adapter.classify(err);
      if (attempt >= ATTEMPTS || !RETRIED.has(kind)) throw new ProviderError(kind);
      await wait(retryDelayMs);
    }
  }
}

// Renvoie une fonction qui envoie une demande au fournisseur et rend
// l'objet JSON de sa réponse.
// client : seulement pour les tests, qui passent un faux client sans réseau.
// timeoutMs et retryDelayMs : seulement pour raccourcir les tests.
export function createLlm({
  provider: name = DEFAULT_PROVIDER,
  apiKey,
  model,
  client,
  timeoutMs = TIMEOUT_MS,
  retryDelayMs = RETRY_DELAY_MS,
} = {}) {
  const provider = PROVIDERS[name];
  const adapter = provider && (client || apiKey) ? provider.create({ apiKey, client, timeoutMs }) : null;

  return async function generateJson({ system, prompt, schema, maxTokens }, wording) {
    if (!provider) {
      throw new AiError(503, `LLM_PROVIDER vaut « ${name} » : choisis ${Object.keys(PROVIDERS).join(', ')} dans le fichier .env, puis redémarre l'API.`);
    }
    if (!adapter) {
      throw new AiError(503, `L'analyse par IA n'est pas configurée : le fournisseur choisi est ${provider.label} (LLM_PROVIDER=${name}). Ajoute ${provider.keyVariable} dans le fichier .env, puis redémarre l'API.`);
    }

    let answer;
    try {
      answer = await generateWithRetry(adapter, {
        model: model || provider.defaultModel, system, prompt, schema, maxTokens,
      }, { timeoutMs, retryDelayMs });
    } catch (err) {
      throw explain(err instanceof ProviderError ? err.kind : 'unknown', provider, wording);
    }

    try {
      return JSON.parse(answer);
    } catch {
      throw new AiError(502, wording.unreadable);
    }
  };
}

// Lit LLM_PROVIDER, puis la clé et le modèle de ce fournisseur.
export function llmOptionsFromEnv(env = process.env) {
  const name = (env.LLM_PROVIDER || DEFAULT_PROVIDER).trim().toLowerCase();
  const provider = PROVIDERS[name];
  return {
    provider: name,
    apiKey: provider && env[provider.keyVariable],
    model: provider && env[provider.modelVariable],
  };
}
