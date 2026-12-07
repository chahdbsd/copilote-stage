import Anthropic from '@anthropic-ai/sdk';
import { kindFromStatus, ProviderError } from './errors.js';

export function createAnthropic({ apiKey, client, timeoutMs }) {
  // Les nouvelles tentatives sont gérées par src/extract.js, pas par le SDK.
  const api = client ?? new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 0 });

  return {
    async generate({ model, system, prompt, schema, maxTokens, signal }) {
      const response = await api.messages.create({
        model,
        max_tokens: maxTokens,
        system,
        output_config: { effort: 'low', format: { type: 'json_schema', schema } },
        messages: [{ role: 'user', content: prompt }],
      }, { signal, maxRetries: 0 });

      if (response.stop_reason === 'refusal') throw new ProviderError('refusal');
      const block = response.content.find((part) => part.type === 'text');
      if (response.stop_reason === 'max_tokens' || !block) throw new ProviderError('truncated');
      return block.text;
    },

    classify(err) {
      if (err instanceof Anthropic.APIConnectionTimeoutError) return 'timeout';
      if (err instanceof Anthropic.APIConnectionError) return 'network';
      if (err instanceof Anthropic.APIError && err.status) return kindFromStatus(err.status);
      return 'unknown';
    },
  };
}
