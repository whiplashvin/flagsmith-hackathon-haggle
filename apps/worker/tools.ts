import { llm, voice } from "@livekit/agents";
import { z } from "zod";
import type { Product } from "./types";
import type { Flagsmith } from "@flagsmith/nodejs";
import {
  END_CALL,
  FINALIZE_DEAL,
  FINALIZE_DEAL_RESULT,
  finalizeDeal,
} from "./shared/deal";

export { GOOD_DEAL_THRESHOLD } from "./shared/deal";

const GOODBYE_FALLBACK_MS = 20_000;
const GOODBYE_TAIL_MS = 750;

/**
 * Hang up once a goodbye has actually STARTED and then FINISHED playing,
 * judged from the session's agent state:
 *   1. start:  the state changes to "speaking" (after the trigger), then
 *   2. finish: the state changes from "speaking" to anything else, then
 *   3. the 750ms tail, then hangUp().
 * A "not speaking" state before the goodbye has started does not count, so a
 * pause, or an earlier reply ending, can't end the call early.
 * Fallback: if no goodbye has finished within 20s, hang up anyway.
 *
 * `startedAlready`: the goodbye is already playing when this is called (only
 * possible for a leaked end_call, whose goodbye is the reply being spoken).
 */
function hangUpAfterGoodbyePlays(
  session: voice.AgentSession,
  hangUp: () => Promise<void>,
  trigger: string,
  startedAlready: boolean,
) {
  let started = startedAlready;
  let settled = false;

  const finish = (reason: string, tail: boolean) => {
    if (settled) return;
    settled = true;
    clearTimeout(fallback);
    session.off(voice.AgentSessionEventTypes.AgentStateChanged, onStateChanged);
    console.log(`hang-up after ${trigger}: ${reason}`);
    if (tail) setTimeout(() => void hangUp(), GOODBYE_TAIL_MS);
    else void hangUp(); // idempotent
  };

  const fallback = setTimeout(
    () => finish("no goodbye finished within 20s (fallback)", false),
    GOODBYE_FALLBACK_MS,
  );

  const onStateChanged = (ev: voice.AgentStateChangedEvent) => {
    if (ev.newState === "speaking") {
      started = true;
      return;
    }
    if (started && ev.oldState === "speaking") {
      finish("goodbye finished playing", true);
    }
  };
  session.on(voice.AgentSessionEventTypes.AgentStateChanged, onStateChanged);
}

function hangUpAfterGoodbye(
  session: voice.AgentSession,
  hangUp: () => Promise<void>,
) {
  hangUpAfterGoodbyePlays(session, hangUp, "finalize_deal", false);
}

/**
 * After a leaked end_call: the goodbye is the reply that contained the leak.
 * If that reply had spoken text and the agent is already speaking it, the
 * goodbye has started; otherwise wait for it (or a later reply) to start.
 */
export function hangUpAfterCurrentSpeech(
  session: voice.AgentSession,
  hangUp: () => Promise<void>,
  spoke: boolean,
) {
  hangUpAfterGoodbyePlays(
    session,
    hangUp,
    "leaked end_call",
    spoke && session.agentState === "speaking",
  );
}

export function makeTools(
  product: Product,
  callId: string,
  hangUp: () => Promise<void>,
  flagsmith: Flagsmith,
  publishDealOutcome: (price: number) => Promise<void>,
  inExperiment: boolean,
) {
  let dealDone = false;

  return {
    [FINALIZE_DEAL.name]: llm.tool({
      description: FINALIZE_DEAL.description,
      parameters: z.object({
        price: z.number().describe(FINALIZE_DEAL.priceDescription),
      }),

      execute: async ({ price }, { ctx }) => {
        if (dealDone) return FINALIZE_DEAL_RESULT.alreadyDone;
        const result = finalizeDeal({
          product,
          callId,
          price,
          flagsmith,
          inExperiment,
        });
        if (!result.ok) return FINALIZE_DEAL_RESULT.belowFloor;
        dealDone = true;
        await publishDealOutcome(price);
        hangUpAfterGoodbye(ctx.session, hangUp);
        return FINALIZE_DEAL_RESULT.recorded;
      },
    }),

    [END_CALL.name]: llm.tool({
      description: END_CALL.description,
      execute: async () => {
        await new Promise((r) => setTimeout(r, 8000));
        await hangUp();
        return "Call ended.";
      },
    }),
  };
}
