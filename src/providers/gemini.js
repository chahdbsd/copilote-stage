import { ApiError, GoogleGenAI } from '@google/genai';
import { kindFromStatus, ProviderError } from './errors.js';

// Le SDK n'essaie qu'une fois (5 essais par défaut) : les nouvelles tentatives
// sont gérées par src/extract.js. Son délai, un peu plus long que celui de
// src/extract.js, ne sert que de filet.
const NO_RETRY = { attempts: 1 };

// Réponses bloquées par les filtres du fournisseur.
const REFUSED = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION']);

export function createGemini({ apiKey, client, timeoutMs }) {
  const api = client ?? new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: timeoutMs + 1000, retryOptions: NO_RETRY },
  });

  return {
    async generate({ model, system, prompt, schema, maxTokens, signal }) {
      const response = await api.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: {
          systemInstruction: system,
          responseMimeType: 'application/json',
          responseJsonSchema: schema,
          maxOutputTokens: maxTokens,
          abortSignal: signal,
        },
      });

      if (response.promptFeedback?.blockReason) throw new ProviderError('refusal');
      const candidate = response.candidates?.[0];
      if (REFUSED.has(candidate?.finishReason)) throw new ProviderError('refusal');
      if (candidate?.finishReason === 'MAX_TOKENS') throw new ProviderError('truncated');
      // Les parties « réflexion » du modèle ne font pas partie de la réponse.
      const text = (candidate?.content?.parts ?? [])
        .filter((part) => typeof part.text === 'string' && !part.thought)
        .map((part) => part.text)
        .join('');
      if (!text) throw new ProviderError('truncated');
      return text;
    },

    classify(err) {
      if (err instanceof ApiError) return kindFromStatus(err.status);
      // fetch signale une coupure réseau par une TypeError.
      if (err instanceof TypeError) return 'network';
      return 'unknown';
    },
  };
}
