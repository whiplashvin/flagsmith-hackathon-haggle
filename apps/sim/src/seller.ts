import type OpenAI from "openai";
import { END_CALL, FINALIZE_DEAL } from "../../worker/shared/deal";

/**
 * The seller's tools, exactly as the worker sends them (checked against
 * LiveKit's own conversion of the worker's zod schemas): sorted by name,
 * non-strict, no $schema.
 */
export const SELLER_TOOLS: OpenAI.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: END_CALL.name,
      description: END_CALL.description,
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: FINALIZE_DEAL.name,
      description: FINALIZE_DEAL.description,
      parameters: {
        type: "object",
        properties: {
          price: { type: "number", description: FINALIZE_DEAL.priceDescription },
        },
        required: ["price"],
        additionalProperties: false,
      },
    },
  },
];

export type SellerReply = {
  text: string;
  toolCalls: { id: string; name: string; arguments: string }[];
  usage: OpenAI.CompletionUsage | null;
};

/**
 * One seller completion with the same request the worker's OpenAI plugin
 * (LiveKit 1.9.5) makes for gpt-5.4 / gpt-5.4-mini with tools attached:
 *   - chat.completions, stream: true, stream_options.include_usage
 *   - no temperature / top_p / max_completion_tokens (none set in the worker)
 *   - no reasoning_effort: the plugin's default ("none") is dropped by
 *     LiveKit whenever tools are sent to gpt-5.4*
 *   - parallel_tool_calls: true (tools present)
 *   - tool_choice: omitted on a normal turn; "auto" on the reply after a tool
 *     result, "none" once the tool-step limit is reached
 */
export async function sellerCompletion(
  client: OpenAI,
  model: string,
  messages: OpenAI.ChatCompletionMessageParam[],
  toolChoice?: "auto" | "none",
): Promise<SellerReply> {
  const stream = await client.chat.completions.create({
    model,
    messages,
    tools: SELLER_TOOLS,
    stream: true,
    stream_options: { include_usage: true },
    parallel_tool_calls: true,
    ...(toolChoice ? { tool_choice: toolChoice } : {}),
  });

  let text = "";
  const calls = new Map<number, { id: string; name: string; arguments: string }>();
  let usage: OpenAI.CompletionUsage | null = null;
  for await (const chunk of stream) {
    if (chunk.usage) usage = chunk.usage;
    const delta = chunk.choices[0]?.delta;
    if (!delta) continue;
    if (delta.content) text += delta.content;
    for (const tc of delta.tool_calls ?? []) {
      const cur = calls.get(tc.index) ?? { id: "", name: "", arguments: "" };
      if (tc.id) cur.id = tc.id;
      if (tc.function?.name) cur.name += tc.function.name;
      if (tc.function?.arguments) cur.arguments += tc.function.arguments;
      calls.set(tc.index, cur);
    }
  }
  return { text, toolCalls: [...calls.values()], usage };
}
