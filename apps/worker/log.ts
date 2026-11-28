import { appendFileSync, appendFile } from "node:fs";
import { fileURLToPath } from "node:url";

// Next to this file (apps/worker/calls.jsonl), whatever the current directory:
// the worker runs from apps/worker, and apps/sim writes to the same file.
const CALLS_PATH = fileURLToPath(new URL("./calls.jsonl", import.meta.url));

type CallRecord = {
  call_id: string;
  listing_id: string;
  variant: string;
  model: string;
  caller: string;
  outcome: "deal" | "no_deal" | null;
  price: number | null;
  pct_of_list: number | null;
  events: DealEvents;
  started_at: string;
  ended_at: string | null;
};

export type DealEvents = { deal_closed: boolean; good_deal: boolean };

/**
 * What the buyer's UI is told after the call: built from the same record that
 * goes to calls.jsonl, so the two can't disagree.
 */
export type CallSummary = {
  type: "call_summary";
  call_id: string;
  variant: string;
  model: string;
  outcome: "deal" | "no_deal";
  price: number | null;
  pct_of_list: number | null;
  events: DealEvents;
  /** The share of asking a deal needs for good_deal, e.g. 0.89. */
  good_deal_threshold: number;
};

const active = new Map<string, CallRecord>();

export function startCall(c: {
  callId: string;
  listingId: string;
  variant: string;
  model: string;
  caller: string;
}) {
  active.set(c.callId, {
    call_id: c.callId,
    listing_id: c.listingId,
    variant: c.variant,
    model: c.model,
    caller: c.caller,
    outcome: null,
    price: null,
    pct_of_list: null,
    events: { deal_closed: false, good_deal: false },
    started_at: new Date().toISOString(),
    ended_at: null,
  });
}

/**
 * Records the deal and decides which Flagsmith events it earns. The caller
 * sends exactly the events returned, so calls.jsonl, Flagsmith and the call
 * summary all come from this one decision. A call outside the experiment
 * (kill switch, fallback) earns none.
 */
export function recordDeal(
  callId: string,
  price: number,
  listPrice: number,
  goodDealThreshold: number,
  inExperiment: boolean,
): DealEvents {
  const events: DealEvents = {
    deal_closed: inExperiment,
    good_deal: inExperiment && price / listPrice >= goodDealThreshold,
  };
  const rec = active.get(callId);
  if (rec) {
    rec.outcome = "deal";
    rec.price = price;
    rec.pct_of_list = Math.round((price / listPrice) * 1000) / 1000;
    rec.events = events;
  }
  return events;
}

/** The end-of-call summary for the buyer's UI, or null for an unknown call. */
export function callSummary(
  callId: string,
  goodDealThreshold: number,
): CallSummary | null {
  const rec = active.get(callId);
  if (!rec) return null;
  return {
    type: "call_summary",
    call_id: rec.call_id,
    variant: rec.variant,
    model: rec.model,
    outcome: rec.outcome ?? "no_deal",
    price: rec.price,
    pct_of_list: rec.pct_of_list,
    events: { ...rec.events },
    good_deal_threshold: goodDealThreshold,
  };
}

/**
 * Writes the call's line to calls.jsonl. `extra` adds fields to the end of the
 * line (apps/sim: persona, budget, turns); the worker passes none.
 */
export async function closeCall(
  callId: string,
  extra?: Record<string, unknown>,
) {
  const rec = active.get(callId);
  if (!rec) return;
  rec.outcome ??= "no_deal";
  rec.ended_at = new Date().toISOString();
  appendFileSync(CALLS_PATH, JSON.stringify({ ...rec, ...extra }) + "\n");
  active.delete(callId);
}
