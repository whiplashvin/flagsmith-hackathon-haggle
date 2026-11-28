import "dotenv/config";
import {
  type JobContext,
  ServerOptions,
  cli,
  defineAgent,
  inference,
  voice,
} from "@livekit/agents";
import * as openai from "@livekit/agents-plugin-openai";
import * as fishaudio from "@livekit/agents-plugin-fishaudio";
import * as assemblyai from "@livekit/agents-plugin-assemblyai";
import { RoomServiceClient } from "livekit-server-sdk";
import { Flagsmith } from "@flagsmith/nodejs";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { createAgent } from "./agent";
import { hangUpAfterCurrentSpeech, makeTools } from "./tools";
import { GOOD_DEAL_THRESHOLD } from "./shared/deal";
import { MODELS, getVariant, loggedVariant } from "./shared/experiment";
import { callSummary, closeCall, startCall } from "./log";
import type { Product } from "./types";

const listingsData = JSON.parse(await readFile("./listings.json", "utf8"));

const rooms = new RoomServiceClient(
  process.env.LIVEKIT_URL!.replace(/^wss?:/, "https:"),
  process.env.LIVEKIT_API_KEY!,
  process.env.LIVEKIT_API_SECRET!,
);

const SUMMARY_DELIVERY_MS = 300; // time for the summary to reach the buyer

export default defineAgent({
  entry: async (ctx: JobContext) => {
    const {
      listing_id = "lst_002",
      call_id,
      caller = "human",
    } = JSON.parse(ctx.job.metadata || "{}");

    const product: Product | undefined = listingsData.listings.find(
      (p: Product) => p.id === listing_id,
    );
    if (!product) throw new Error(`Unknown listing: ${listing_id}`);

    const roomName = ctx.job.room?.name ?? ctx.room.name!;
    const callId = call_id ?? roomName;

    // Flagsmith decides the variant for this call (and records the exposure).
    const flagsmith = new Flagsmith({
      environmentKey: process.env.FLAGSMITH_ENVIRONMENT_KEY!,
      enableEvents: true,
    });

    const assigned = await getVariant(flagsmith, callId);
    const { variant, source } = assigned;
    const inExperiment = source === "flagsmith";
    console.log(
      `call ${callId}: variant=${variant} source=${source} model=${MODELS[variant]}`,
    );

    startCall({
      callId,
      listingId: product.id,
      variant: loggedVariant(assigned),
      model: MODELS[variant],
      caller,
    });
    ctx.addShutdownCallback(async () => {
      closeCall(callId);
      await flagsmith.close(); // send buffered events before the job process exits
    });

    let ended = false;
    const hangUp = async () => {
      if (ended) return;
      ended = true;
      await publishCallSummary();
      try {
        await rooms.deleteRoom(roomName);
      } catch {
        ctx.shutdown();
      }
    };

    const publishDealOutcome = async (price: number) => {
      try {
        await ctx.room.localParticipant?.publishData(
          new TextEncoder().encode(JSON.stringify({ outcome: "deal", price })),
          { reliable: true, topic: "deal_outcome" },
        );
      } catch (err) {
        console.error("Failed to publish deal outcome:", err);
      }
    };

    // Built from the call's in-memory record (callSummary), the same record
    // closeCall later writes to calls.jsonl.
    const publishCallSummary = async () => {
      const summary = callSummary(callId, GOOD_DEAL_THRESHOLD);
      if (!summary || !ctx.room.isConnected) return;
      try {
        await ctx.room.localParticipant?.publishData(
          new TextEncoder().encode(JSON.stringify(summary)),
          { reliable: true, topic: "call_summary" },
        );
        // Give the message a moment to reach the buyer before the room goes.
        await new Promise((r) => setTimeout(r, SUMMARY_DELIVERY_MS));
      } catch {
        // The room went away meanwhile; nothing to tell.
      }
    };

    const maxCall = setTimeout(() => hangUp(), 5 * 60 * 1000);
    ctx.addShutdownCallback(async () => clearTimeout(maxCall));

    const session = new voice.AgentSession({
      stt: new assemblyai.STT({
        speechModel: "universal-3-6-pro",
        languageCodes: ["en"],
        // Words the buyer is likely to say that a general model may mishear.
        keytermsPrompt: [
          "Pulsar",
          "Bajaj",
          "iPhone",
          "MacBook",
          "Canon",
          "rupees",
          "thousand",
          "lakh",
          "deal",
          "Guwahati",
          "Royal Enfield",
          "Classic 350",
          "Honda Shine",
          "Samsung",
          "Galaxy S23",
          "OnePlus",
          "Dell",
          "XPS",
          "Lenovo",
          "ThinkPad",
          "Sony",
          "Alpha a6100",
          "Nikon",
          "D5600",
          "sheesham",
        ],
      }),
      llm: new openai.LLM({ model: MODELS[variant] }),
      tts: new fishaudio.TTS({
        model: "s2.1-pro-free",
        voiceId: "fa4c9eb3dccc4806b382b40d61c6b10a", // Fish "reference_id"
      }),
      turnHandling: { turnDetection: new inference.TurnDetector() },
    });

    await session.start({
      agent: createAgent({
        product,
        tools: makeTools(
          product,
          callId,
          hangUp,
          flagsmith,
          publishDealOutcome,
          inExperiment,
        ),
        onLeakedEndCall: ({ spoke }) =>
          hangUpAfterCurrentSpeech(session, hangUp, spoke),
      }),
      room: ctx.room,
    });

    await ctx.connect();

    session.generateReply({
      instructions: `Answer the call briefly as the seller of the ${product.public.title} and ask how you can help.`,
    });
  },
});

cli.runApp(
  new ServerOptions({
    agent: fileURLToPath(import.meta.url),
    agentName: "Seller",
  }),
);
