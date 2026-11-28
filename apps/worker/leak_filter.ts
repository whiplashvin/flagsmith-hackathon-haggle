import type { llm, voice } from "@livekit/agents";
import { voice as voiceRuntime } from "@livekit/agents";
import { ToolSyntaxFilter } from "./shared/tool_syntax";

export { ToolSyntaxFilter };

/**
 * The agent's LLM node with leaked tool-call text removed. Both TTS and the
 * transcript are fed from this node's text, so neither sees the leak, and it
 * stays out of the chat history too. Real tool calls (toolCalls) and usage
 * pass through untouched.
 *
 * A leaked end_call is treated like a real one: `onLeakedEndCall` is called
 * at the end of the reply (with whether any goodbye text was spoken), and the
 * caller hangs up once that goodbye has played. A leaked finalize_deal does
 * nothing beyond the warning: no deal is recorded.
 */
export function makeFilteredLlmNode(opts: {
  onLeakedEndCall: (info: { spoke: boolean }) => void;
}): NonNullable<voice.AgentCreateOptions["llmNode"]> {
  return async function* (ctx, chatCtx, toolCtx, modelSettings) {
    const stream = await voiceRuntime.Agent.default.llmNode(
      ctx.agent,
      chatCtx,
      toolCtx,
      modelSettings,
    );
    if (!stream) return;

    const filter = new ToolSyntaxFilter();
    for await (const chunk of stream as AsyncIterable<llm.ChatChunk | string>) {
      if (typeof chunk === "string") {
        const out = filter.push(chunk);
        if (out) yield out;
        continue;
      }

      const content = chunk.delta?.content;
      if (content == null || chunk.delta == null) {
        yield chunk;
        continue;
      }

      const out = filter.push(content);
      if (out || chunk.delta.toolCalls?.length || chunk.usage) {
        yield { ...chunk, delta: { ...chunk.delta, content: out || undefined } };
      }
    }

    const rest = filter.flush();
    if (rest) yield rest;
    if (filter.removed) {
      const tool = filter.leakedTool;
      console.warn(
        `Removed leaked tool-call text from the agent's reply (tool: ${tool ?? "unknown"})`,
      );
      if (tool === "end_call") opts.onLeakedEndCall({ spoke: filter.spoke });
    }
  };
}
