import { appendFileSync, appendFile } from "node:fs";

type CallRecord = {
  call_id: string;
  listing_id: string;
  variant: string;
  model: string;
  caller: string;
  outcome: "deal" | "no_deal" | null;
  price: number | null;
  pct_of_list: number | null;
  started_at: string;
  ended_at: string | null;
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
    started_at: new Date().toISOString(),
    ended_at: null,
  });
}

export function recordDeal(callId: string, price: number, listPrice: number) {
  const rec = active.get(callId);
  if (!rec) return;
  rec.outcome = "deal";
  rec.price = price;
  rec.pct_of_list = Math.round((price / listPrice) * 1000) / 1000;
}

export async function closeCall(callId: string) {
  const rec = active.get(callId);
  if (!rec) return;
  rec.outcome ??= "no_deal";
  rec.ended_at = new Date().toISOString();
  appendFileSync("calls.jsonl", JSON.stringify(rec) + "\n");
  active.delete(callId);
  //   await appendFile("calls.jsonl", JSON.stringify(rec) + "\n");
  //   active.delete(callId);
}
