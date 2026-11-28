import { appendFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type OpenAI from "openai";
import { Flagsmith } from "@flagsmith/nodejs";
import { callSummary, closeCall, startCall } from "../../worker/log";
import type { Product } from "../../worker/types";
import { sellerInstructions } from "../../worker/shared/prompt";
import {
  MODELS,
  getVariant,
  loggedVariant,
  type LoggedVariant,
  type VariantSource,
} from "../../worker/shared/experiment";
import {
  END_CALL,
  FINALIZE_DEAL,
  FINALIZE_DEAL_RESULT,
  GOOD_DEAL_THRESHOLD,
  finalizeDeal,
} from "../../worker/shared/deal";
import { ToolSyntaxFilter } from "../../worker/shared/tool_syntax";
import { sellerCompletion } from "./seller";
import {
  PERSONAS,
  buyerCompletion,
  buyerInstructions,
  type Persona,
} from "./buyer";
import { costOf } from "./pricing";

const TRANSCRIPTS_PATH = fileURLToPath(
  new URL("../transcripts.jsonl", import.meta.url),
);

const MAX_TURNS = 10; // per side
const MAX_TOOL_STEPS = 3; // LiveKit's default maxToolSteps for one reply

// The buyer's budget is a hard limit: a finalize_deal above it is never
// recorded. The buyer backs out instead.
const OVER_BUDGET_RESULT =
  "Rejected: the buyer can't pay that price and has backed out. No deal was recorded.";
const OVER_BUDGET_LINE = "Sorry, that's more than I can pay. I'll pass.";

/** The worker's opening instruction (apps/worker/index.ts, session.generateReply). */
const greeting = (p: Product) =>
  `Answer the call briefly as the seller of the ${p.public.title} and ask how you can help.`;

export type EndReason =
  | "deal"
  | "end_call"
  | "leaked end_call"
  | "turn limit"
  | "over budget"
  | "error";

export type SessionResult = {
  id: string;
  /** As logged in calls.jsonl: cheap, strong, killswitch or fallback. */
  variant: LoggedVariant;
  source: VariantSource;
  model: string;
  listing_id: string;
  title: string;
  persona: Persona;
  budget: number;
  outcome: "deal" | "no_deal";
  price: number | null;
  pct_of_list: number | null;
  events: { deal_closed: boolean; good_deal: boolean };
  turns: number;
  end_reason: EndReason;
  cost: number;
  error?: string;
};

type Line = { who: "seller" | "buyer" | "tool"; text: string };

const pick = <T>(xs: readonly T[]): T =>
  xs[Math.floor(Math.random() * xs.length)]!;

export async function runSession(opts: {
  openai: OpenAI;
  flagsmithKey: string;
  buyerModel: string;
  listings: Product[];
  onCost: (usd: number) => void;
}): Promise<SessionResult> {
  const { openai, buyerModel } = opts;
  const id = `sim_${randomUUID()}`;

  // Own Flagsmith client, exactly like the worker's per-call client.
  const flagsmith = new Flagsmith({
    environmentKey: opts.flagsmithKey,
    enableEvents: true,
  });

  const product = pick(opts.listings);
  const persona = pick(PERSONAS);
  const share = 0.78 + Math.random() * 0.22; // 78–100% of list
  const budget = Math.round((product.public.list_price * share) / 500) * 500;

  let cost = 0;
  const spend = (model: string, usage: OpenAI.CompletionUsage | null) => {
    const usd = costOf(model, usage);
    cost += usd;
    opts.onCost(usd);
  };

  const transcript: Line[] = [];
  const sellerHistory: OpenAI.ChatCompletionMessageParam[] = [];
  const buyerConversation: OpenAI.ChatCompletionMessageParam[] = [];
  const instructions = sellerInstructions(product);
  const buyerPrompt = buyerInstructions(product, persona, budget);

  let variant: LoggedVariant = "fallback";
  let source: VariantSource = "fallback";
  let model: string = MODELS.cheap;
  let sellerTurns = 0;
  let buyerTurns = 0;
  let dealDone = false;
  let ended: EndReason | null = null;
  let error: string | undefined;
  let started = false;

  /** One seller reply, including tool rounds and (after a deal) the closing line. */
  const sellerTurn = async (isGreeting: boolean) => {
    sellerTurns++;
    const system = isGreeting
      ? `${instructions}\n${greeting(product)}`
      : instructions;
    let toolChoice: "auto" | "none" | undefined;
    let steps = 0;
    let closingNext = false;

    for (;;) {
      const isClosing = closingNext;
      const r = await sellerCompletion(
        openai,
        model,
        [{ role: "system", content: system }, ...sellerHistory],
        toolChoice,
      );
      spend(model, r.usage);

      // Strip leaked tool-call text, as the worker's LLM node does.
      const filter = new ToolSyntaxFilter();
      const text = (filter.push(r.text) + filter.flush()).trim();
      if (filter.removed) {
        transcript.push({
          who: "tool",
          text: `(leaked tool text removed: ${filter.leakedTool ?? "unknown"})`,
        });
      }

      if (text || r.toolCalls.length) {
        sellerHistory.push({
          role: "assistant",
          content: text || null,
          ...(r.toolCalls.length
            ? {
                tool_calls: r.toolCalls.map((c) => ({
                  id: c.id,
                  type: "function" as const,
                  function: { name: c.name, arguments: c.arguments },
                })),
              }
            : {}),
        });
      }
      if (text) {
        transcript.push({ who: "seller", text });
        buyerConversation.push({ role: "user", content: text });
      }

      let endCall = false;
      let dealNow = false;
      let overBudget = false;
      for (const call of r.toolCalls) {
        let output: string;
        if (call.name === FINALIZE_DEAL.name) {
          let price: unknown;
          try {
            price = JSON.parse(call.arguments || "{}").price;
          } catch {
            price = undefined;
          }
          if (dealDone) {
            output = FINALIZE_DEAL_RESULT.alreadyDone;
          } else if (typeof price !== "number" || !Number.isFinite(price)) {
            output = "Error: price must be a number.";
          } else if (price > budget) {
            overBudget = true;
            output = OVER_BUDGET_RESULT;
          } else {
            const res = finalizeDeal({
              product,
              callId: id,
              price,
              flagsmith,
              inExperiment: source === "flagsmith",
            });
            if (res.ok) {
              dealDone = true;
              dealNow = true;
              output = FINALIZE_DEAL_RESULT.recorded;
            } else {
              output = FINALIZE_DEAL_RESULT.belowFloor;
            }
          }
          transcript.push({
            who: "tool",
            text: `finalize_deal(price=${String(price)}) -> ${output}`,
          });
        } else if (call.name === END_CALL.name) {
          endCall = true;
          output = "Call ended.";
          transcript.push({ who: "tool", text: "end_call()" });
        } else {
          output = `Error: unknown tool ${call.name}.`;
        }
        sellerHistory.push({
          role: "tool",
          tool_call_id: call.id,
          content: output,
        });
      }

      if (overBudget) {
        buyerTurns++;
        transcript.push({ who: "buyer", text: OVER_BUDGET_LINE });
        ended = "over budget";
        return;
      }
      if (endCall) {
        ended = dealDone ? "deal" : "end_call";
        return;
      }
      if (isClosing) {
        ended = "deal"; // the closing line after finalize_deal has been given
        return;
      }
      if (r.toolCalls.length === 0) {
        if (filter.leakedTool === "end_call")
          ended = dealDone ? "deal" : "leaked end_call";
        return;
      }
      // A tool ran: the framework asks the model for a follow-up reply.
      steps++;
      toolChoice = steps >= MAX_TOOL_STEPS ? "none" : "auto";
      if (dealNow) closingNext = true;
    }
  };

  const buyerTurn = async () => {
    buyerTurns++;
    const r = await buyerCompletion(
      openai,
      buyerModel,
      buyerPrompt,
      buyerConversation,
    );
    spend(buyerModel, r.usage);
    const text = r.text || "...";
    transcript.push({ who: "buyer", text });
    buyerConversation.push({ role: "assistant", content: text });
    sellerHistory.push({ role: "user", content: text });
  };

  try {
    const assigned = await getVariant(flagsmith, id);
    source = assigned.source;
    variant = loggedVariant(assigned);
    model = MODELS[assigned.variant];
    console.log(
      `call ${id}: variant=${assigned.variant} source=${source} model=${model}`,
    );
    startCall({
      callId: id,
      listingId: product.id,
      variant,
      model,
      caller: "bot",
    });
    started = true;

    await sellerTurn(true);
    while (!ended) {
      if (buyerTurns >= MAX_TURNS) {
        ended = "turn limit";
        break;
      }
      await buyerTurn();
      if (sellerTurns >= MAX_TURNS) {
        ended = "turn limit";
        break;
      }
      await sellerTurn(false);
    }
  } catch (err) {
    ended = "error";
    error = err instanceof Error ? err.message : String(err);
  }

  const turns = sellerTurns + buyerTurns;
  // The same record that becomes the calls.jsonl line.
  const summary = started ? callSummary(id, GOOD_DEAL_THRESHOLD) : null;
  if (started) {
    await closeCall(id, {
      persona,
      budget,
      turns,
      ...(error ? { error } : {}),
    });
  }
  try {
    await flagsmith.close(); // flush this session's events
  } catch (err) {
    console.error(
      `${id}: Flagsmith flush failed:`,
      err instanceof Error ? err.message : err,
    );
  }

  const result: SessionResult = {
    id,
    variant,
    source,
    model,
    listing_id: product.id,
    title: product.public.title,
    persona,
    budget,
    outcome: summary?.outcome ?? "no_deal",
    price: summary?.price ?? null,
    pct_of_list: summary?.pct_of_list ?? null,
    events: summary?.events ?? { deal_closed: false, good_deal: false },
    turns,
    end_reason: ended ?? "error",
    cost,
    ...(error ? { error } : {}),
  };
  appendFileSync(
    TRANSCRIPTS_PATH,
    JSON.stringify({ ...result, buyer_model: buyerModel, transcript }) + "\n",
  );
  return result;
}
