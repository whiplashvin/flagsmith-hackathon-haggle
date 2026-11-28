import dotenv from "dotenv";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import {
  AccessToken,
  RoomAgentDispatch,
  RoomConfiguration,
} from "livekit-server-sdk";

const ENV_PATH = fileURLToPath(new URL("../.env", import.meta.url));
const LISTINGS_PATH = fileURLToPath(
  new URL("../../worker/listings.json", import.meta.url),
);
const CALLS_PATH = fileURLToPath(
  new URL("../../worker/calls.jsonl", import.meta.url),
);
const DEFAULT_MODELS = { cheap: "gpt-5.4-mini", strong: "gpt-5.4" } as const;
type Variant = keyof typeof DEFAULT_MODELS;

dotenv.config({ path: ENV_PATH, quiet: true });

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required environment variable: ${name}`);
    process.exit(1);
  }
  return value;
}

const LIVEKIT_URL = requireEnv("LIVEKIT_URL");
const LIVEKIT_API_KEY = requireEnv("LIVEKIT_API_KEY");
const LIVEKIT_API_SECRET = requireEnv("LIVEKIT_API_SECRET");
const PORT = Number(process.env.PORT ?? 8787);

const FRONTEND_ORIGIN = "http://localhost:3000";
const AGENT_NAME = "Seller";

type Listing = {
  id: string;
  public: Record<string, unknown>;
  private: Record<string, unknown>;
};

async function loadListings(): Promise<Listing[]> {
  const data = JSON.parse(await readFile(LISTINGS_PATH, "utf8"));
  return data.listings;
}

const app = express();
app.use(cors({ origin: FRONTEND_ORIGIN, methods: ["GET", "POST"] }));
app.use(express.json());

app.get("/listings", async (_req, res) => {
  const listings = await loadListings();
  res.json(listings.map((l) => ({ id: l.id, ...l.public })));
});

app.get("/stats", async (_req, res) => {
  const stats: Record<Variant, { model: string; calls: number }> = {
    cheap: { model: DEFAULT_MODELS.cheap, calls: 0 },
    strong: { model: DEFAULT_MODELS.strong, calls: 0 },
  };

  let text = "";
  try {
    text = await readFile(CALLS_PATH, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      res.status(500).json({ error: "Could not read call stats" });
      return;
    }
  }

  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let rec: { variant?: unknown; model?: unknown; ended_at?: unknown };
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    if (rec.variant !== "cheap" && rec.variant !== "strong") continue;
    if (typeof rec.ended_at !== "string") continue;
    stats[rec.variant].calls += 1;
    if (typeof rec.model === "string") stats[rec.variant].model = rec.model;
  }

  res.set("Cache-Control", "no-store").json({
    ...stats,
    updated_at: new Date().toISOString(),
  });
});

app.post("/token", async (req, res) => {
  const listing_id: unknown = req.body?.listing_id;
  if (typeof listing_id !== "string" || listing_id === "") {
    res.status(400).json({ error: "listing_id is required" });
    return;
  }

  const listings = await loadListings();
  if (!listings.some((l) => l.id === listing_id)) {
    res.status(404).json({ error: `Unknown listing: ${listing_id}` });
    return;
  }

  const call_id = `call_${randomUUID()}`;
  const roomName = call_id;
  const participantIdentity = `buyer_${randomUUID()}`;
  const participantName = "Buyer";

  const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity: participantIdentity,
    name: participantName,
    ttl: "15m",
  });
  at.addGrant({
    room: roomName,
    roomJoin: true,
    canPublish: true,
    canPublishData: true,
    canSubscribe: true,
  });

  at.roomConfig = new RoomConfiguration({
    agents: [
      new RoomAgentDispatch({
        agentName: AGENT_NAME,
        metadata: JSON.stringify({ listing_id, call_id, caller: "human" }),
      }),
    ],
  });

  const participantToken = await at.toJwt();

  res.set("Cache-Control", "no-store").json({
    serverUrl: LIVEKIT_URL,
    roomName,
    participantName,
    participantToken,
    callId: call_id,
  });
});

app.listen(PORT, () => {
  console.log(`backend listening on http://localhost:${PORT}`);
});
