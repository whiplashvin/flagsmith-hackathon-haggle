# lk-voice-ai

A voice agent built with LiveKit Agents (Node.js).

## Setup

```bash
npm install
npm run download-files   # one time: fetches local model files
```

Set `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` in `.env`. The URL must point to a LiveKit Cloud project.

## Run

```bash
npm run dev
```

Connect to the agent from the Agents Playground (agents-playground.livekit.io) using the same LiveKit Cloud project.
