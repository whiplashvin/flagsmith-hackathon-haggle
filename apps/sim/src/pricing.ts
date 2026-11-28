import type OpenAI from "openai";

/**
 * Standard-tier prices in USD per 1M tokens, from
 * https://developers.openai.com/api/docs/pricing (checked 2026-11-27).
 * gpt-5.4 is the <272K-context price.
 */
export const PRICES: Record<string, { input: number; cached: number; output: number }> = {
  "gpt-5.4": { input: 2.5, cached: 0.25, output: 15.0 },
  "gpt-5.4-mini": { input: 0.75, cached: 0.075, output: 4.5 },
  "gpt-5.4-nano": { input: 0.2, cached: 0.02, output: 1.25 },
};

/** Cost of one response from its token usage. Reasoning tokens are billed as output. */
export function costOf(model: string, usage: OpenAI.CompletionUsage | null | undefined): number {
  const price = PRICES[model];
  if (!price) throw new Error(`No price for model ${model}; add it to pricing.ts`);
  if (!usage) return 0;
  const cached = usage.prompt_tokens_details?.cached_tokens ?? 0;
  const uncached = usage.prompt_tokens - cached;
  return (
    (uncached * price.input + cached * price.cached + usage.completion_tokens * price.output) /
    1_000_000
  );
}
