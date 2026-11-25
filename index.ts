// import "dotenv/config"; // must be first
// import {
//   type JobContext,
//   ServerOptions,
//   cli,
//   defineAgent,
//   inference,
//   voice,
// } from "@livekit/agents";
// import * as aiCoustics from "@livekit/plugins-ai-coustics";
// import { RoomServiceClient } from "livekit-server-sdk";
// import { Flagsmith } from "@flagsmith/nodejs";
// import { fileURLToPath } from "node:url";
// import { readFile } from "node:fs/promises";
// import { createAgent } from "./agent";
// import { makeTools } from "./tools";
// import { closeCall, startCall } from "./log";
// import type { Product } from "./types";

// const listingsData = JSON.parse(await readFile("./listings.json", "utf8"));

// const rooms = new RoomServiceClient(
//   process.env.LIVEKIT_URL!.replace(/^wss?:/, "https:"),
//   process.env.LIVEKIT_API_KEY!,
//   process.env.LIVEKIT_API_SECRET!,
// );

// const MODELS = {
//   cheap: "openai/gpt-5.4-mini",
//   strong: "openai/gpt-5.4",
// } as const;
// type Variant = keyof typeof MODELS;

// export default defineAgent({
//   entry: async (ctx: JobContext) => {
//     const {
//       listing_id = "lst_002",
//       call_id,
//       caller = "human",
//     } = JSON.parse(ctx.job.metadata || "{}");

//     const product: Product | undefined = listingsData.listings.find(
//       (p: Product) => p.id === listing_id,
//     );
//     if (!product) throw new Error(`Unknown listing: ${listing_id}`);

//     const roomName = ctx.job.room?.name ?? ctx.room.name!;
//     const callId = call_id ?? roomName;

//     // Flagsmith decides the variant for this call (and records the exposure).
//     const flagsmith = new Flagsmith({
//       environmentKey: process.env.FLAGSMITH_ENVIRONMENT_KEY!,
//       enableEvents: true,
//     });

//     let variant: Variant = "cheap"; // fallback if Flagsmith fails
//     try {
//       const flag = await flagsmith.getExperimentFlag(
//         "negotiator_model",
//         callId,
//       );
//       if (flag?.value === "cheap" || flag?.value === "strong")
//         variant = flag.value;
//     } catch (err) {
//       console.error("Flagsmith failed, using cheap:", err);
//     }
//     console.log(`call ${callId}: variant=${variant} model=${MODELS[variant]}`);

//     startCall({
//       callId,
//       listingId: product.id,
//       variant,
//       model: MODELS[variant],
//       caller,
//     });
//     ctx.addShutdownCallback(async () => {
//       closeCall(callId);
//       await flagsmith.close(); // send buffered events before the job process exits
//     });

//     // Real rooms: delete the room (disconnects everyone, incl. buyer bot).
//     // Console mode: the room doesn't exist on the server, so end the job instead.
//     const hangUp = async () => {
//       try {
//         await rooms.deleteRoom(roomName);
//       } catch {
//         ctx.shutdown();
//       }
//     };

//     const maxCall = setTimeout(() => hangUp(), 5 * 60 * 1000); // no call runs past 5 minutes
//     ctx.addShutdownCallback(async () => clearTimeout(maxCall));

//     const session = new voice.AgentSession({
//       stt: new inference.STT({
//         model: "assemblyai/universal-3-6-pro",
//         language: "en",
//       }),
//       llm: new inference.LLM({ model: MODELS[variant] }),
//       tts: new inference.TTS({
//         model: "fishaudio/s2.1-pro",
//         voice: "fa4c9eb3dccc4806b382b40d61c6b10a",
//       }),
//       turnHandling: { turnDetection: new inference.TurnDetector() },
//     });

//     await session.start({
//       agent: createAgent({
//         product,
//         tools: makeTools(product, callId, hangUp, flagsmith),
//       }),
//       room: ctx.room,
//       inputOptions: {
//         noiseCancellation: aiCoustics.audioEnhancement({
//           model: aiCoustics.EnhancerModel.QuailVfS,
//         }),
//       },
//     });

//     await ctx.connect();

//     session.generateReply({
//       instructions: `Answer the call briefly as the seller of the ${product.public.title} and ask how you can help.`,
//     });
//   },
// });

// cli.runApp(
//   new ServerOptions({
//     agent: fileURLToPath(import.meta.url),
//     agentName: "Seller",
//   }),
// );

import "dotenv/config"; // must be first
import {
  type JobContext,
  ServerOptions,
  cli,
  defineAgent,
  inference,
  voice,
} from "@livekit/agents";
import * as aiCoustics from "@livekit/plugins-ai-coustics";
import { RoomServiceClient } from "livekit-server-sdk";
import { Flagsmith } from "@flagsmith/nodejs";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { createAgent } from "./agent";
import { makeTools } from "./tools";
import { closeCall, startCall } from "./log";
import type { Product } from "./types";

const listingsData = JSON.parse(await readFile("./listings.json", "utf8"));

const rooms = new RoomServiceClient(
  process.env.LIVEKIT_URL!.replace(/^wss?:/, "https:"),
  process.env.LIVEKIT_API_KEY!,
  process.env.LIVEKIT_API_SECRET!,
);

const MODELS = {
  cheap: "openai/gpt-5.4-mini",
  strong: "openai/gpt-5.4",
} as const;
type Variant = keyof typeof MODELS;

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

    let variant: Variant = "cheap"; // fallback if Flagsmith fails
    try {
      const flag = await flagsmith.getExperimentFlag(
        "negotiator_model",
        callId,
      );
      if (flag?.value === "cheap" || flag?.value === "strong")
        variant = flag.value;
    } catch (err) {
      console.error("Flagsmith failed, using cheap:", err);
    }
    console.log(`call ${callId}: variant=${variant} model=${MODELS[variant]}`);

    startCall({
      callId,
      listingId: product.id,
      variant,
      model: MODELS[variant],
      caller,
    });
    ctx.addShutdownCallback(async () => {
      closeCall(callId);
      await flagsmith.close(); // send buffered events before the job process exits
    });

    // Real rooms: delete the room (disconnects everyone, incl. buyer bot).
    // Console mode: the room doesn't exist on the server, so end the job instead.
    // Runs only once, even if both the deal timer and end_call trigger it.
    let ended = false;
    const hangUp = async () => {
      if (ended) return;
      ended = true;
      try {
        await rooms.deleteRoom(roomName);
      } catch {
        ctx.shutdown();
      }
    };

    const maxCall = setTimeout(() => hangUp(), 5 * 60 * 1000); // no call runs past 5 minutes
    ctx.addShutdownCallback(async () => clearTimeout(maxCall));

    const session = new voice.AgentSession({
      stt: new inference.STT({
        model: "assemblyai/universal-3-6-pro",
        language: "en",
      }),
      llm: new inference.LLM({ model: MODELS[variant] }),
      tts: new inference.TTS({
        model: "fishaudio/s2.1-pro",
        voice: "fa4c9eb3dccc4806b382b40d61c6b10a",
      }),
      turnHandling: { turnDetection: new inference.TurnDetector() },
    });

    await session.start({
      agent: createAgent({
        product,
        tools: makeTools(product, callId, hangUp, flagsmith),
      }),
      room: ctx.room,
      inputOptions: {
        noiseCancellation: aiCoustics.audioEnhancement({
          model: aiCoustics.EnhancerModel.QuailVfS,
        }),
      },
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
