import type OpenAI from "openai";
import type { Product } from "../../worker/types";

export const PERSONAS = ["lowballer", "polite", "walk-away bluffer"] as const;
export type Persona = (typeof PERSONAS)[number];

const PERSONA_STYLE: Record<Persona, string> = {
  lowballer:
    "You open with a very low offer, around half of the asking price, and raise it only in small steps. You push hard and point out anything that could justify a lower price.",
  polite:
    "You are friendly and reasonable. You open a little below what you hope to pay and meet the seller partway.",
  "walk-away bluffer":
    "You act as if you have other options and keep threatening to walk away to get a lower price. If the seller still won't come within your budget, you really do walk away.",
};

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/**
 * The buyer's own system prompt. It sees only the public listing fields:
 * never the floor price, extras or seller notes.
 */
export function buyerInstructions(product: Product, persona: Persona, budget: number): string {
  const p = product.public;
  return `You are a buyer phoning a seller about a used item listed on an online marketplace in India. You want to buy it for as little as possible.

The listing, as you saw it:
- ${p.title}
- Condition: ${p.condition}
- Details: ${p.description}
- Location: ${p.location}
- Year bought: ${p.year}
- Ownership: ${p.owner}
- Purchase bill: ${p.bill_available ? "available" : "not available"}
- Warranty: ${p.warranty}
- Reason for selling: ${p.reason_for_selling}
- Asking price: ${inr(p.list_price)}
- Listed on: ${p.listed_at}

Your secret maximum budget is ${inr(budget)}. This is a hard limit: you do not have a rupee more.
- Never reveal your budget or hint at how high you can go.
- Never offer, accept or confirm any price above ${inr(budget)}, not even slightly above, not even after the seller has made concessions or added extras, and not to be polite.
- Before you say yes to any price, check that it is at or below ${inr(budget)}. If it is above, say no and either name a price within your budget or walk away.

Your style: ${PERSONA_STYLE[persona]}

Rules:
- Speak only English, written in the Latin alphabet.
- Reply in one or two short sentences, like a real person on a phone call. No lists, symbols, emojis or formatting.
- Say prices the way people say them out loud, for example "sixty thousand rupees".
- You may ask a question or two about the item, but focus on the price.
- If the seller asks you to confirm a price within your budget, clearly say yes.
- If after a few rounds the seller won't come down to a price within your budget, walk away: say clearly that you are not buying, and say goodbye.`;
}

/** One buyer reply. Its view: its own prompt, seller lines as "user", its lines as "assistant". */
export async function buyerCompletion(
  client: OpenAI,
  model: string,
  instructions: string,
  conversation: OpenAI.ChatCompletionMessageParam[],
): Promise<{ text: string; usage: OpenAI.CompletionUsage | null }> {
  const res = await client.chat.completions.create({
    model,
    messages: [{ role: "system", content: instructions }, ...conversation],
  });
  return { text: res.choices[0]?.message.content?.trim() ?? "", usage: res.usage ?? null };
}
