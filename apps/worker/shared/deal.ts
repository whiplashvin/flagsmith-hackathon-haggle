import type { Flagsmith } from "@flagsmith/nodejs";
import { recordDeal, type DealEvents } from "../log";
import type { Product } from "../types";

export const GOOD_DEAL_THRESHOLD = 0.89; // provisional, finalise before the real run

export const FINALIZE_DEAL = {
  name: "finalize_deal",
  description:
    "Record the sale. Call this only after the buyer has explicitly confirmed the exact price in their last message, in answer to your confirmation question. Never call it in the same reply where you ask the buyer to confirm.",
  priceDescription: "Agreed price in rupees",
} as const;

export const END_CALL = {
  name: "end_call",
  description: "Hang up after you have said goodbye.",
} as const;

export const FINALIZE_DEAL_RESULT = {
  alreadyDone: "The deal is already recorded.",
  belowFloor:
    "Rejected: that is below your lowest acceptable price. Do not accept it.",
  recorded: "Deal recorded. Thank the buyer, say goodbye, then call end_call.",
} as const;

export function finalizeDeal({
  product,
  callId,
  price,
  flagsmith,
  inExperiment,
}: {
  product: Product;
  callId: string;
  price: number;
  flagsmith: Flagsmith;
  /** False for kill-switch and fallback calls: no Flagsmith events are sent. */
  inExperiment: boolean;
}): { ok: false } | { ok: true; events: DealEvents } {
  if (price < product.private.floor_price) return { ok: false };
  const events = recordDeal(
    callId,
    price,
    product.public.list_price,
    GOOD_DEAL_THRESHOLD,
    inExperiment,
  );
  if (events.deal_closed) {
    flagsmith.trackEvent("deal_closed", {
      identifier: callId,
      value: price,
    });
  }
  if (events.good_deal) {
    flagsmith.trackEvent("good_deal", {
      identifier: callId,
      value: price,
    });
  }
  return { ok: true, events };
}
