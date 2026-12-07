import { Mistral } from '@mistralai/mistralai';
import * as errors from '@mistralai/mistralai/models/errors';
import { kindFromStatus, ProviderError } from './errors.js';

// Le SDK n'essaie qu'une fois : les nouvelles tentatives sont gérées par src/extract.js.
const NO_RETRY = { strategy: 'none' };

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.filter((chunk) => chunk.type === 'text').map((chunk) => chunk.text).join('');
  }
  return '';
}

export function createMistral({ apiKey, client, timeoutMs }) {
  const api = client ?? new Mistral({ apiKey, timeoutMs, retryConfig: NO_RETRY });

  return {
    async generate({ model, system, prompt, schema, maxTokens, signal }) {
      const response = await api.chat.complete({
        model,
        maxTokens,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
        responseFormat: {
          type: 'json_schema',
          jsonSchema: { name: 'offre', schemaDefinition: schema, strict: true },
        },
      }, { signal, retries: NO_RETRY });

      const choice = response.choices?.[0];
      if (choice?.finishReason === 'length' || choice?.finishReason === 'model_length') {
        throw new ProviderError('truncated');
      }
      if (choice?.finishReason === 'error') throw new ProviderError('unavailable');
      const text = textOf(choice?.message?.content);
      if (!text) throw new ProviderError('truncated');
      return text;
    },

    classify(err) {
      if (err instanceof errors.RequestTimeoutError) return 'timeout';
      if (err instanceof errors.ConnectionError) return 'network';
      if (err instanceof errors.MistralError) return kindFromStatus(err.statusCode);
      return 'unknown';
    },
  };
}
