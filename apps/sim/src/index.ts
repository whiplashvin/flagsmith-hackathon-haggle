import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import OpenAI from "openai";
import { requireEnv } from "./env";
import { runSession, type SessionResult } from "./session";
import type { Product } from "../../worker/types";
import { PRICES } from "./pricing";

const { values } = parseArgs({
  options: {
    count: { type: "string", default: "10" },
    concurrency: { type: "string", default: "5" },
    budget: { type: "string", default: "2" },
    "buyer-model": { type: "string", default: "gpt-5.4-nano" },
  },
});
const count = Number(values.count);
const concurrency = Math.max(1, Number(values.concurrency));
const budgetUsd = Number(values.budget);
const buyerModel = values["buyer-model"]!;
if (![count, concurrency, budgetUsd].every(Number.isFinite) || count < 1) {
  console.error("Usage: npm run sim -- --count 10 --concurrency 5 --budget 2");
  process.exit(1);
}
if (!PRICES[buyerModel]) {
  console.error(`No price for buyer model ${buyerModel}; add it to src/pricing.ts`);
  process.exit(1);
}

const openai = new OpenAI({ apiKey: requireEnv("OPENAI_API_KEY") });
const flagsmithKey = requireEnv("FLAGSMITH_ENVIRONMENT_KEY");

const listingsPath = fileURLToPath(new URL("../../worker/listings.json", import.meta.url));
const listings: Product[] = JSON.parse(readFileSync(listingsPath, "utf8")).listings;

let spent = 0;
let startedCount = 0;
let stoppedForBudget = false;
const results: SessionResult[] = [];

const usd = (n: number) => `$${n.toFixed(4)}`;
const pct = (p: number | null) => (p == null ? "-" : `${(p * 100).toFixed(1)}%`);

console.log(
  `sim: ${count} sessions, concurrency ${concurrency}, budget $${budgetUsd}, buyer ${buyerModel}`,
);

async function worker() {
  for (;;) {
    if (startedCount >= count) return;
    if (spent >= budgetUsd) {
      stoppedForBudget = true;
      return;
    }
    startedCount++;
    const r = await runSession({
      openai,
      flagsmithKey,
      buyerModel,
      listings,
      onCost: (c) => {
        spent += c;
      },
    });
    results.push(r);
    console.log(
      `[${results.length}/${count}] ${r.id.slice(0, 12)}… ${r.variant.padEnd(6)} ${r.listing_id} ${r.persona.padEnd(17)} ${r.outcome.padEnd(7)} ${pct(r.pct_of_list).padStart(6)} ${String(r.turns).padStart(2)} turns  ${usd(r.cost)}  (total ${usd(spent)})${r.error ? `  ERROR: ${r.error}` : ""}`,
    );
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));

const by = (v: string) => results.filter((r) => r.variant === v);
console.log("");
console.log(
  `done: ${results.length} sessions, total ${usd(spent)}, per session ${usd(results.length ? spent / results.length : 0)}`,
);
console.log(`variant split: cheap ${by("cheap").length}, strong ${by("strong").length}`);
const overBudget = results.filter((r) => r.end_reason === "over budget").length;
console.log(`over budget: ${overBudget} (seller called finalize_deal above the buyer's budget)`);
if (stoppedForBudget) console.log(`stopped starting new sessions: budget $${budgetUsd} reached`);
const errors = results.filter((r) => r.error).length;
if (errors) console.log(`errors: ${errors} (see apps/sim/transcripts.jsonl)`);
