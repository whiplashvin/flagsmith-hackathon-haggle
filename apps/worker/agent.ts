import { voice } from "@livekit/agents";
import type { Product } from "./types";
import { sellerInstructions } from "./shared/prompt";
import type { makeTools } from "./tools";
import { makeFilteredLlmNode } from "./leak_filter";

export function createAgent({
  product,
  tools,
  onLeakedEndCall,
}: {
  product: Product;
  tools: ReturnType<typeof makeTools>;
  onLeakedEndCall: (info: { spoke: boolean }) => void;
}) {
  return voice.Agent.create({
    instructions: sellerInstructions(product),
    tools,
    // Strip tool-call syntax the model writes as text before TTS and the transcript.
    llmNode: makeFilteredLlmNode({ onLeakedEndCall }),
  });
}
