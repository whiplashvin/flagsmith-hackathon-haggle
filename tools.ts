import { llm } from "@livekit/agents";
import { z } from "zod";
import { recordDeal } from "./log";
import type { Product } from "./types";
import type { Flagsmith } from "@flagsmith/nodejs";

const GOOD_DEAL_THRESHOLD = 0.89; // provisional, finalise before the real run
export function makeTools(
  product: Product,
  callId: string,
  hangUp: () => Promise<void>,
  flagsmith: Flagsmith,
) {
  let dealDone = false;

  return {
    finalize_deal: llm.tool({
      description:
        "Record the sale once the buyer has confirmed a specific price.",
      parameters: z.object({
        price: z.number().describe("Agreed price in rupees"),
      }),

      execute: async ({ price }) => {
        if (dealDone) return "The deal is already recorded.";
        if (price < product.private.floor_price) {
          return "Rejected: that is below your lowest acceptable price. Do not accept it.";
        }
        recordDeal(callId, price, product.public.list_price);
        flagsmith.trackEvent("deal_closed", {
          identifier: callId,
          value: price,
        });
        if (price / product.public.list_price >= GOOD_DEAL_THRESHOLD) {
          flagsmith.trackEvent("good_deal", {
            identifier: callId,
            value: price,
          });
        }
        dealDone = true;
        setTimeout(() => hangUp(), 10000);
        return "Deal recorded. Thank the buyer, say goodbye, then call end_call.";
      },
    }),

    end_call: llm.tool({
      description: "Hang up after you have said goodbye.",
      execute: async () => {
        await new Promise((r) => setTimeout(r, 8000));
        await hangUp();
        return "Call ended.";
      },
    }),
  };
}
