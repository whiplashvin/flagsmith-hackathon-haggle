// Prints whether this key can use each candidate model. Never prints the key.
import OpenAI from "openai";
import { requireEnv } from "./env";

const openai = new OpenAI({ apiKey: requireEnv("OPENAI_API_KEY") });
for (const m of ["gpt-5.4-nano", "gpt-5.4-mini", "gpt-5.4"]) {
  try {
    await openai.models.retrieve(m);
    console.log(`${m}: available`);
  } catch (err) {
    const status = (err as { status?: number }).status;
    console.log(`${m}: not available${status ? ` (HTTP ${status})` : ""}`);
  }
}
