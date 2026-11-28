# Haggle

Haggle is a voice marketplace for used items where an AI seller negotiates the price with the buyer on a phone-style voice call. The question: should a marketplace use the cheap model or the expensive one as its negotiator?

Built for the Toggle Wars hackathon (Flagsmith), Track 1: Test Something Real.

## How Haggle uses Flagsmith

- **Multivariate flag:** `negotiator_model` picks the seller's model on every call.
- **Experimentation:** runs the 50/50 test, with `good_deal` as the primary metric and `deal_closed` as the guardrail, and reports the Bayesian results.
- **`trackEvent`:** sends the conversions (`deal_closed`, `good_deal`) at the end of each call.
- **Rollout:** the experiment was completed by rolling out `strong` to everyone with the same flag.
- **Kill switch:** turning the flag off makes every new call use gpt-5.4-mini, with no events sent.
- **Safe fallback:** if Flagsmith fails, the call falls back to gpt-5.4-mini the same way.

## The experiment

**Hypothesis** (as entered in Flagsmith): "Using GPT-5.4 instead of GPT-5.4 mini as the seller agent will increase the share of calls ending in a good deal (a closed deal at or above 89% of the asking price) by at least 15%, measured over 400 calls (200 per model)."

| `negotiator_model` | Role    | Model        |
| ------------------ | ------- | ------------ |
| `cheap`            | control | gpt-5.4-mini |
| `strong`           | variant | gpt-5.4      |

Only the LLM differs; the prompt, tools, listings, STT and TTS are identical.

- **Primary metric:** `good_deal`, a closed deal at or above 89% of the asking price.
- **Guardrail:** `deal_closed`, any closed deal.
- **Split:** 50/50 of all traffic, in the Production environment.

**Fixed before the run:** the 89% threshold, the listings, the seller prompt and the sample size.

**Identifier:** each call has its own id (`call_<uuid>` for voice, `sim_<uuid>` for bots), used for both the assignment and the events, so every deal counts under the model that negotiated it.

## Traffic

- 400 simulated buyers negotiated over text (`apps/sim`), using the same seller code as the voice worker (`apps/worker/shared`) with only speech removed.
- Buyers (gpt-5.4-nano) were a lowballer, polite or walk-away bluffer, each with a secret budget of 78–100% of list price, enforced in code.
- The run took about 15 minutes and cost about $4.

## Results

| Flagsmith, final                | Calls | Good-deal rate |
| ------------------------------- | ----- | -------------- |
| Control (`cheap`, gpt-5.4-mini) | 211   | 20.4%          |
| Variant (`strong`, gpt-5.4)     | 189   | 37.0%          |

- **Lift:** +81.7%.
- **95% credible interval:** +22.5% to +141.0%.
- **Chance to be best:** > 99%.

The whole interval is above zero, and even its low end beats the +15% the hypothesis asked for.

![Flagsmith experiment results](docs/flagsmith-results.png)

![Flagsmith experiment analysis](docs/flagsmith-analysis.png)

The guardrail held: strong closed deals on 50.3% of calls, against 34.6% for cheap. Strong did better against all three buyer types: lowballer, polite and walk-away bluffer.

The raw data behind these results is in `apps/worker/calls.experiment.jsonl` and `apps/sim/transcripts.experiment.jsonl`.

## Is it worth it?

Strong costs about one cent more per call in model usage, and even at a 1% commission it earns the marketplace about ₹64 more per call. Ship strong.

## Shipping

The experiment was completed in Flagsmith and `strong` was rolled out to 100% of traffic with the same `negotiator_model` flag.

![Flagsmith rollout of strong](docs/flagsmith-rollout.png)

Turning the flag off is a kill switch: calls use gpt-5.4-mini, send no events and are logged as `killswitch`. If Flagsmith fails, calls do the same and are logged as `fallback`.

## Architecture

A voice call

```mermaid
flowchart TD
  B["Browser"] -->|"1. get a token"| BE["Backend"]
  B -->|"2. join the call"| R["LiveKit room"]
  R -->|"3. sends in the AI seller"| W["Worker"]
  W -->|"4. which model?"| F["Flagsmith"]
  W -->|"5. listen, negotiate, speak"| AI["AssemblyAI → OpenAI → Fish Audio"]
  W -->|"6. deal events"| F
```

The experiment traffic (text only)

```mermaid
flowchart TD
  S["Sim: 400 bot buyers"] -->|"which model? + deal events"| F["Flagsmith"]
  S -->|"seller and buyer replies"| O["OpenAI"]
```

- **apps/frontend**: React + Vite site. Shows the listings and runs the voice call in the browser. After the call ends, the "Behind this call" card shows the variant, model and events.
- **apps/backend**: Express server.
  - `GET /listings` returns public listing fields only.
  - `POST /token` creates a call id and a LiveKit token that dispatches the Seller agent.
  - `GET /stats` returns the call counts per model.
- **apps/worker**: LiveKit Agents (Node.js) seller. Gets the variant from Flagsmith, negotiates by voice, records deals, sends events, and writes one line per call to `calls.jsonl`.
- **apps/sim**: text-only buyer bots that run the same seller code against OpenAI and Flagsmith, with no LiveKit and no audio.

## Running it

**Prerequisites**

- Node.js 24 (developed on 24.10).
- A LiveKit Cloud project.
- API keys for OpenAI, AssemblyAI and Fish Audio.
- A Flagsmith project with the multivariate flag `negotiator_model` (values `cheap` and `strong`) and an experiment on it.

**Environment variables.** Copy each `.env.example` to `.env` in the same folder and fill in the values.

| App             | Variables                                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/worker`   | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `FLAGSMITH_ENVIRONMENT_KEY`, `OPENAI_API_KEY`, `FISH_API_KEY`, `ASSEMBLYAI_API_KEY` |
| `apps/backend`  | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `PORT` (optional, default 8787)                                                     |
| `apps/frontend` | `VITE_BACKEND_URL` (optional, default `http://localhost:8787`)                                                                              |
| `apps/sim`      | `OPENAI_API_KEY`, `FLAGSMITH_ENVIRONMENT_KEY`                                                                                               |

The worker and backend must point to the same LiveKit project.

**Install and run**

```bash
npm install                               # from the repo root (npm workspaces)
npm run download-files -w apps/worker     # once: local model files for the turn detector
npm run dev                               # worker, backend and frontend together
```

Each app can also be run on its own with `npm run dev:worker`, `npm run dev:backend` or `npm run dev:frontend`. The frontend runs on http://localhost:3000. The backend only accepts requests from that origin.

`@livekit/agents` is pinned to 1.9.5, with its LiveKit dependencies held by `overrides` in the root `package.json`. Don't upgrade them separately.

**What you should see**

1. The listings page at http://localhost:3000, with call counts per model under the heading.
2. **Call seller**, then confirm, then allow the microphone. The seller answers and you can negotiate by voice. The model is not shown during the call.
3. When the call ends (a deal, a goodbye, Hang up, or the 5-minute limit), the "Call ended" screen shows the transcript and a "Behind this call" card. The card shows the Flagsmith variant and model, the call id, and which events were sent.
4. A new line in `apps/worker/calls.jsonl`, for example:

```json
{
  "call_id": "call_…",
  "listing_id": "lst_001",
  "variant": "strong",
  "model": "gpt-5.4",
  "caller": "human",
  "outcome": "deal",
  "price": 68000,
  "pct_of_list": 0.944,
  "events": { "deal_closed": true, "good_deal": true },
  "started_at": "…",
  "ended_at": "…"
}
```

**Running the sim**

Point `apps/sim/.env` at the Flagsmith environment you want the sessions to count in; use Development for testing. Then:

```bash
npm run sim -- --count 10 --concurrency 5 --budget 2
```

| Option          | Default      | Meaning                                                              |
| --------------- | ------------ | -------------------------------------------------------------------- |
| `--count`       | 10           | sessions to run                                                      |
| `--concurrency` | 5            | sessions at once                                                     |
| `--budget`      | 2            | stop starting new sessions once this many US dollars have been spent |
| `--buyer-model` | gpt-5.4-nano | the buyer's model                                                    |

Each session:

- prints one line;
- appends a `caller: "bot"` line (with persona, budget and turns) to `apps/worker/calls.jsonl`;
- appends the full transcript and cost to `apps/sim/transcripts.jsonl`.

At the end the sim prints the total cost, the variant split and the number of "over budget" endings.

## Limitations

- The buyers are text bots, not real people on voice calls.
- All buyers used one model, gpt-5.4-nano.
- About 37% of budgets in each group were below the seller's floor, where no deal was possible.
- The result comes from a single run of 400 calls.
- Calls made during development aren't part of the result.
