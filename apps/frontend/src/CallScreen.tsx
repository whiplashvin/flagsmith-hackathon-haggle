import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  BarVisualizer,
  LiveKitRoom,
  RoomAudioRenderer,
  useDataChannel,
  useRoomContext,
  useTranscriptions,
  useVoiceAssistant,
} from "@livekit/components-react";
import { getToken, type ConnectionDetails, type Listing } from "./api";
import { formatINR } from "./format";
import { capitalize, categoryMeta } from "./category";
import {
  AlertIcon,
  ArrowLeftIcon,
  HandshakeIcon,
  HangUpIcon,
  MicIcon,
  MicOffIcon,
  PhoneCallIcon,
  PinIcon,
  UserIcon,
} from "./icons";
import { btn, btnPrimary, card, iconBox, label } from "./ui";
import { DUR, EASE, fadeUp } from "./motion";

type Phase =
  | { kind: "mic" } // asking for microphone permission
  | { kind: "mic-denied"; reason: "blocked" | "missing" | "other" }
  | { kind: "connecting" } // fetching a token
  | { kind: "in-call"; details: ConnectionDetails }
  | {
      kind: "ended";
      seconds: number;
      outcome: DealOutcome | null;
      transcript: TranscriptLine[];
      /** What Flagsmith did for this call; null if it never arrived. */
      summary: CallSummary | null;
    }
  | { kind: "error"; message: string };

/** One transcript line, kept after the room disconnects. */
type TranscriptLine = {
  id: string;
  who: "you" | "seller";
  text: string;
  /** Seconds from the start of the call, or null if unknown. */
  at: number | null;
};

/** Plain text for copying: "You: …" / "Seller: …", one line each. */
const transcriptToText = (lines: TranscriptLine[]) =>
  lines.map((l) => `${l.who === "you" ? "You" : "Seller"}: ${l.text}`).join("\n");

type Props = {
  listing: Listing;
  onExit: () => void;
  /** The backend created the call (room); its id becomes the page URL. */
  onCallCreated?: (callId: string) => void;
};

/** Sent by the worker on topic "deal_outcome" when finalize_deal succeeds. */
type DealOutcome = { outcome: "deal"; price: number };

function parseDealOutcome(payload: Uint8Array): DealOutcome | null {
  try {
    const msg = JSON.parse(new TextDecoder().decode(payload));
    if (msg?.outcome === "deal" && typeof msg.price === "number" && msg.price > 0) {
      return { outcome: "deal", price: msg.price };
    }
  } catch {
    // ignore malformed messages
  }
  return null;
}

/**
 * Sent by the worker on topic "call_summary" just before it ends the call.
 * Holds the variant, so it is only stored during the call and shown on the
 * "Call ended" screen: never rendered or logged while the call is live.
 */
type CallSummary = {
  call_id: string;
  variant: string;
  model: string;
  outcome: "deal" | "no_deal";
  price: number | null;
  pct_of_list: number | null;
  events: { deal_closed: boolean; good_deal: boolean };
  /** Share of asking needed for good_deal, e.g. 0.89. */
  good_deal_threshold: number | null;
};

function parseCallSummary(payload: Uint8Array, callId: string): CallSummary | null {
  try {
    const m = JSON.parse(new TextDecoder().decode(payload));
    const num = (v: unknown) => (typeof v === "number" ? v : null);
    if (
      m?.type === "call_summary" &&
      m.call_id === callId && // only this call's summary
      typeof m.variant === "string" &&
      typeof m.model === "string" &&
      (m.outcome === "deal" || m.outcome === "no_deal") &&
      typeof m.events?.deal_closed === "boolean" &&
      typeof m.events?.good_deal === "boolean"
    ) {
      return {
        call_id: m.call_id,
        variant: m.variant,
        model: m.model,
        outcome: m.outcome,
        price: num(m.price),
        pct_of_list: num(m.pct_of_list),
        events: { deal_closed: m.events.deal_closed, good_deal: m.events.good_deal },
        good_deal_threshold: num(m.good_deal_threshold),
      };
    }
  } catch {
    // ignore malformed messages
  }
  return null;
}

const stage = `${card} grid justify-items-center gap-3 px-6 py-12 text-center`;
const stageTitle = "text-lg/snug font-medium tracking-[-0.01em]";
const panel = `${card} grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1 p-4`;

export function CallScreen({ listing, onExit, onCallCreated }: Props) {
  const [phase, setPhase] = useState<Phase>({ kind: "mic" });
  const [attempt, setAttempt] = useState(0);
  const startedRef = useRef(-1);
  const reduce = useReducedMotion();

  useEffect(() => {
    // One start per attempt, even under StrictMode's double mount: every
    // /token call creates a room and an experiment exposure.
    if (startedRef.current === attempt) return;
    startedRef.current = attempt;

    (async () => {
      setPhase({ kind: "mic" });
      // Ask for the mic before creating the call, so a denied mic never
      // dispatches the agent or counts as a call in the experiment.
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });
        stream.getTracks().forEach((t) => t.stop());
      } catch (err) {
        const name = err instanceof DOMException ? err.name : "";
        setPhase({
          kind: "mic-denied",
          reason:
            name === "NotAllowedError" || name === "SecurityError"
              ? "blocked"
              : name === "NotFoundError"
                ? "missing"
                : "other",
        });
        return;
      }

      setPhase({ kind: "connecting" });
      try {
        const details = await getToken(listing.id);
        onCallCreated?.(details.callId);
        setPhase({ kind: "in-call", details });
      } catch (err) {
        setPhase({
          kind: "error",
          message:
            err instanceof Error ? err.message : "Could not start the call",
        });
      }
    })();
  }, [attempt, listing.id]);

  const retry = () => setAttempt((a) => a + 1);
  const inCall = phase.kind === "in-call";

  return (
    // Once ended, the screen keeps its natural height so the page scrolls
    // (App.tsx); during the call it fills the window and only the transcript scrolls.
    <section
      data-ended={phase.kind === "ended" ? "" : undefined}
      className={`mx-auto flex w-full max-w-5xl flex-col gap-4 ${
        phase.kind === "ended" ? "flex-[1_0_auto]" : "min-h-0 flex-1"
      }`}
    >
      <div className="min-h-8 flex-none">
        {!inCall && (
          <button onClick={onExit} className={`${btn} tag h-8 px-3`}>
            <ArrowLeftIcon size={14} /> Listings
          </button>
        )}
      </div>

      <ItemSummary listing={listing} />

      <AnimatePresence mode="wait">
        {phase.kind === "mic" && (
          <motion.div key="mic" className={stage} {...fadeUp}>
            <span
              className={`${iconBox} mb-1 size-12 text-accent ${
                reduce ? "" : "animate-breathe"
              }`}
            >
              <MicIcon size={22} />
            </span>
            <p className={stageTitle}>Allow microphone access</p>
            <p className="max-w-sm text-text-2">
              Your browser will ask for permission so the seller can hear you.
            </p>
          </motion.div>
        )}

        {phase.kind === "mic-denied" && (
          <motion.div key="denied" {...fadeUp}>
            <MicDenied reason={phase.reason} onRetry={retry} onBack={onExit} />
          </motion.div>
        )}

        {phase.kind === "connecting" && (
          <motion.div key="connecting" className={stage} {...fadeUp}>
            <Ringing listing={listing} />
            <p className={stageTitle}>Calling the seller…</p>
            <p className={`${label} text-text-3`}>Connecting</p>
          </motion.div>
        )}

        {phase.kind === "error" && (
          <motion.div key="error" className={panel} {...fadeUp}>
            <AlertIcon size={20} className="mt-0.5 text-text-2" />
            <div>
              <p className="font-medium">Couldn't start the call</p>
              <p className="mt-0.5 text-text-2">{phase.message}</p>
            </div>
            <div className="col-start-2 mt-3 flex flex-wrap gap-2">
              <button className={btnPrimary} onClick={retry}>
                Try again
              </button>
              <button className={btn} onClick={onExit}>
                Back to listings
              </button>
            </div>
          </motion.div>
        )}

        {phase.kind === "in-call" && (
          <motion.div key="in-call" className="flex min-h-0 flex-1 flex-col" {...fadeUp}>
            <ActiveCall
              listing={listing}
              details={phase.details}
              onEnded={(seconds, outcome, transcript, summary) =>
                setPhase({ kind: "ended", seconds, outcome, transcript, summary })
              }
              onFailed={(message) => setPhase({ kind: "error", message })}
            />
          </motion.div>
        )}

        {phase.kind === "ended" && (
          <motion.div
            key="ended"
            className="flex flex-col gap-4"
            {...fadeUp}
          >
          <div className={`${stage} flex-none py-8!`}>
            <span
              className={`${iconBox} mb-1 size-12 ${
                phase.outcome
                  ? "border-accent bg-accent-soft text-accent"
                  : "text-text-2"
              }`}
            >
              {phase.outcome ? (
                <HandshakeIcon size={22} />
              ) : (
                <HangUpIcon size={22} />
              )}
            </span>
            <p className={label}>Call ended</p>
            <p className={stageTitle}>
              {phase.outcome ? (
                <>
                  Deal closed at{" "}
                  <span className="font-mono font-medium text-accent tabular-nums">
                    {formatINR(phase.outcome.price)}
                  </span>
                </>
              ) : (
                "No deal"
              )}
            </p>
            {phase.seconds > 0 && (
              <p className={`${label} text-text-3`}>
                Duration{" "}
                <span className="text-text-2 tabular-nums">
                  {formatClock(phase.seconds)}
                </span>
              </p>
            )}
            <button className={`${btnPrimary} mt-3`} onClick={onExit}>
              Back to listings
            </button>
          </div>
          <BehindThisCall summary={phase.summary} />
          <EndedTranscript lines={phase.transcript} />
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function ItemSummary({ listing }: { listing: Listing }) {
  const meta = categoryMeta(listing.category);
  return (
    <div className={`${card} flex flex-wrap items-center gap-4 p-4 sm:flex-nowrap`}>
      <span className={`${iconBox} size-10`}>{meta.icon(20)}</span>
      <div className="min-w-0 flex-1">
        <p className={label}>Negotiating for</p>
        <h2 className="mt-0.5 text-[15px]/snug font-medium tracking-[-0.01em]">
          {listing.title}
        </h2>
        <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[13px] text-text-2">
          {capitalize(listing.condition)}
          <span aria-hidden="true" className="text-text-3">
            /
          </span>
          <PinIcon size={12} />
          {listing.location}
        </p>
      </div>
      <div className="w-full border-t border-divider pt-3 sm:w-auto sm:border-0 sm:pt-0 sm:text-right">
        <p className={label}>Asking</p>
        <p className="mt-0.5 font-mono text-lg font-medium tracking-[-0.02em] tabular-nums">
          {formatINR(listing.list_price)}
        </p>
      </div>
    </div>
  );
}

function Ringing({ listing }: { listing: Listing }) {
  const reduce = useReducedMotion();
  return (
    <div className="relative mb-1 grid size-20 place-items-center">
      {!reduce &&
        [0, 1].map((i) => (
          <motion.span
            key={i}
            className="absolute inset-3 rounded-md border border-accent"
            initial={{ scale: 1, opacity: 0.5 }}
            animate={{ scale: 1.6, opacity: 0 }}
            transition={{
              duration: 1.6,
              repeat: Infinity,
              delay: i * 0.8,
              ease: "easeOut",
            }}
          />
        ))}
      <span className={`${iconBox} relative size-14 border-accent text-accent`}>
        <PhoneCallIcon size={22} />
      </span>
      <span className="sr-only">Calling the seller of {listing.title}</span>
    </div>
  );
}

function MicDenied({
  reason,
  onRetry,
  onBack,
}: {
  reason: "blocked" | "missing" | "other";
  onRetry: () => void;
  onBack: () => void;
}) {
  const { title, body } =
    reason === "blocked"
      ? {
          title: "Microphone access is blocked",
          body: "Allow the microphone for this site from the icon in your browser's address bar or in site settings, then try again.",
        }
      : reason === "missing"
        ? {
            title: "No microphone found",
            body: "Connect a microphone or headset and try again.",
          }
        : {
            title: "Microphone couldn't start",
            body: "Check that no other app is using it, then try again.",
          };
  return (
    <div className={panel}>
      <MicOffIcon size={20} className="mt-0.5 text-text-2" />
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-0.5 text-text-2">{body}</p>
      </div>
      <div className="col-start-2 mt-3 flex flex-wrap gap-2">
        <button className={btnPrimary} onClick={onRetry}>
          Try again
        </button>
        <button className={btn} onClick={onBack}>
          Back to listings
        </button>
      </div>
    </div>
  );
}

function ActiveCall({
  listing,
  details,
  onEnded,
  onFailed,
}: {
  listing: Listing;
  details: ConnectionDetails;
  onEnded: (
    seconds: number,
    outcome: DealOutcome | null,
    transcript: TranscriptLine[],
    summary: CallSummary | null,
  ) => void;
  onFailed: (message: string) => void;
}) {
  const [connectedAt, setConnectedAt] = useState<number | null>(null);
  const connectedAtRef = useRef<number | null>(null);
  // Kept in a ref: it only needs to be read when the room disconnects.
  const outcomeRef = useRef<DealOutcome | null>(null);
  // The live transcript, mirrored here so it survives the room disconnecting.
  const transcriptRef = useRef<TranscriptLine[]>([]);
  // The end-of-call summary (variant etc.): stored only, shown after the call.
  const summaryRef = useRef<CallSummary | null>(null);

  return (
    <LiveKitRoom
      className="flex min-h-0 flex-1 flex-col"
      serverUrl={details.serverUrl}
      token={details.participantToken}
      connect
      audio
      video={false}
      onConnected={() => {
        const now = Date.now();
        connectedAtRef.current = now;
        setConnectedAt(now);
      }}
      // Any disconnect after connecting is a normal end of call: the seller
      // deleting the room, Hang up, the time limit, or a dropped connection.
      onDisconnected={() => {
        const start = connectedAtRef.current;
        if (start != null)
          onEnded(
            Math.round((Date.now() - start) / 1000),
            outcomeRef.current,
            transcriptRef.current,
            summaryRef.current,
          );
      }}
      onError={(err) => {
        if (connectedAtRef.current == null) onFailed(err.message);
      }}
      onMediaDeviceFailure={() => {
        if (connectedAtRef.current == null)
          onFailed("The microphone couldn't be started.");
      }}
    >
      <RoomAudioRenderer />
      <DealOutcomeListener
        onOutcome={(o) => {
          outcomeRef.current = o;
        }}
      />
      <CallSummaryListener
        callId={details.callId}
        onSummary={(s) => {
          summaryRef.current = s;
        }}
      />
      <CallBody
        listing={listing}
        connectedAt={connectedAt}
        onTranscript={(lines) => {
          // A transcript only grows during a call; ignore a shrink (e.g. the
          // hook clearing as the room disconnects) so nothing is lost.
          if (lines.length >= transcriptRef.current.length) {
            transcriptRef.current = lines;
          }
        }}
      />
    </LiveKitRoom>
  );
}

function DealOutcomeListener({
  onOutcome,
}: {
  onOutcome: (o: DealOutcome) => void;
}) {
  useDataChannel("deal_outcome", (msg) => {
    const outcome = parseDealOutcome(msg.payload);
    if (outcome) onOutcome(outcome);
  });
  return null;
}

function CallSummaryListener({
  callId,
  onSummary,
}: {
  callId: string;
  onSummary: (s: CallSummary) => void;
}) {
  useDataChannel("call_summary", (msg) => {
    const summary = parseCallSummary(msg.payload, callId);
    if (summary) onSummary(summary);
  });
  return null;
}

const STATE_LABEL: Record<string, string> = {
  disconnected: "Connecting",
  connecting: "Connecting",
  initializing: "Picking up",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
};

function CallBody({
  listing,
  connectedAt,
  onTranscript,
}: {
  listing: Listing;
  connectedAt: number | null;
  /** Receives the transcript so far, every time it changes. */
  onTranscript: (lines: TranscriptLine[]) => void;
}) {
  const room = useRoomContext();
  const { state, audioTrack } = useVoiceAssistant();
  const transcriptions = useTranscriptions();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [hangingUp, setHangingUp] = useState(false);
  const reduce = useReducedMotion();

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [transcriptions, state]);

  const myIdentity = room.localParticipant.identity;
  const stateLabel = STATE_LABEL[state] ?? "Connecting";

  // Mirror the transcript to the parent, so it can be shown after the call.
  useEffect(() => {
    onTranscript(
      transcriptions.map((t) => ({
        id: t.streamInfo.id,
        who: t.participantInfo.identity === myIdentity ? "you" : "seller",
        text: t.text,
        at:
          connectedAt == null
            ? null
            : (t.streamInfo.timestamp - connectedAt) / 1000,
      })),
    );
  }, [transcriptions, connectedAt, myIdentity, onTranscript]);

  return (
    <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] gap-4 md:grid-cols-[minmax(260px,320px)_1fr] md:grid-rows-1">
      <div className={`${card} flex flex-col`}>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-4 md:gap-5 md:py-8">
          <SellerNode listing={listing} state={state} />

          <div
            className={`tag inline-flex h-8 min-w-36 items-center justify-center gap-2.5 rounded-sm border px-3 transition-colors duration-200 ease-out ${
              state === "speaking"
                ? "border-accent text-accent"
                : "border-border text-text-2"
            }`}
          >
            <BarVisualizer
              state={state}
              track={audioTrack}
              barCount={5}
              className="flex h-3.5 items-center gap-0.5 [&_.lk-audio-bar]:max-h-full [&_.lk-audio-bar]:min-h-0.5 [&_.lk-audio-bar]:w-0.5 [&_.lk-audio-bar]:bg-border [&_.lk-audio-bar]:transition-colors [&_.lk-audio-bar[data-lk-highlighted='true']]:bg-accent"
            />
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={stateLabel}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: DUR.fast, ease: EASE }}
              >
                {stateLabel}
              </motion.span>
            </AnimatePresence>
          </div>
        </div>

        <div className="grid gap-3 border-t border-divider p-4">
          <div className="flex items-baseline justify-between">
            <span className={`${label} text-text-3`}>Elapsed</span>
            <CallTimer since={connectedAt} />
          </div>
          <button
            onClick={() => {
              setHangingUp(true);
              room.disconnect();
            }}
            disabled={hangingUp}
            className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-sm bg-text text-sm font-normal text-on-accent transition-colors duration-150 ease-out hover:bg-text/85 disabled:cursor-default disabled:opacity-50"
          >
            <HangUpIcon size={18} />
            Hang up
          </button>
        </div>
      </div>

      {/* Its height comes from the layout, not the content: the card never grows
          with the conversation; only the message list inside it scrolls. */}
      <div
        className={`${card} flex min-h-0 flex-col overflow-hidden`}
      >
        <div className="flex h-11 flex-none items-center justify-between border-b border-border px-4">
          <span className={label}>Live transcript</span>
          <span className={`${label} text-text-3 tabular-nums`}>
            {String(transcriptions.length).padStart(2, "0")} lines
          </span>
        </div>
        <div
          ref={scrollRef}
          aria-live="polite"
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4"
        >
          {transcriptions.length === 0 && state !== "thinking" ? (
            <p className="m-auto max-w-72 text-center text-text-2">
              The seller will pick up in a moment. Say hello and ask about the
              item.
            </p>
          ) : (
            <AnimatePresence initial={false}>
              {transcriptions.map((t) => {
                const mine = t.participantInfo.identity === myIdentity;
                return (
                  <motion.div
                    key={t.streamInfo.id}
                    className={transcriptRowClass}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: DUR.base, ease: EASE }}
                  >
                    <TranscriptRowCells
                      who={mine ? "you" : "seller"}
                      text={t.text}
                      at={
                        connectedAt == null
                          ? null
                          : (t.streamInfo.timestamp - connectedAt) / 1000
                      }
                    />
                  </motion.div>
                );
              })}
              {state === "thinking" && (
                <motion.div
                  key="typing"
                  aria-label="Seller is thinking"
                  className="grid grid-cols-[auto_3.5rem_1fr] gap-3 py-3"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: DUR.fast, ease: EASE }}
                >
                  <span className="tag pt-0.5 text-text-3">··:··</span>
                  <span className="tag pt-0.5 text-accent">Seller</span>
                  <span className="flex items-center gap-1">
                    {[0, 1, 2].map((i) => (
                      <motion.span
                        key={i}
                        className="size-1 rounded-full bg-text-3"
                        animate={reduce ? undefined : { opacity: [0.3, 1, 0.3] }}
                        transition={{
                          duration: 1,
                          repeat: Infinity,
                          delay: i * 0.15,
                        }}
                      />
                    ))}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The seller's avatar. Speaking: thin accent rings ripple outward.
 * Thinking: a slow 1px arc. Listening: still.
 */
function SellerNode({ listing, state }: { listing: Listing; state: string }) {
  const reduce = useReducedMotion();
  const speaking = state === "speaking";
  const thinking = state === "thinking";
  const circle = "absolute inset-0 rounded-full";

  return (
    <div className="grid justify-items-center gap-3">
      <div className="relative size-20 md:size-28">
        <AnimatePresence>
          {speaking &&
            !reduce &&
            [0, 1].map((i) => (
              <motion.span
                key={`ring-${i}`}
                className={`${circle} border border-accent`}
                initial={{ scale: 1, opacity: 0.5 }}
                animate={{ scale: 1.45, opacity: 0 }}
                exit={{ opacity: 0, transition: { duration: DUR.fast } }}
                transition={{
                  duration: 1.4,
                  repeat: Infinity,
                  delay: i * 0.7,
                  ease: "easeOut",
                }}
              />
            ))}
        </AnimatePresence>
        <AnimatePresence>
          {thinking && !reduce && (
            <motion.span
              key="arc"
              className={`${circle} -inset-1.5 border border-transparent border-t-accent`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, rotate: 360 }}
              exit={{ opacity: 0 }}
              transition={{
                rotate: { duration: 2, repeat: Infinity, ease: "linear" },
                opacity: { duration: DUR.fast },
              }}
            />
          )}
        </AnimatePresence>
        <div
          className={`${circle} z-10 grid place-items-center border bg-surface transition-colors duration-200 ease-out ${
            speaking ? "border-accent text-accent" : "border-border text-text-2"
          }`}
        >
          <UserIcon size={36} />
        </div>
      </div>
      <p className="text-sm font-medium">Seller</p>
    </div>
  );
}

function CallTimer({ since }: { since: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since == null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [since]);
  const seconds = since == null ? 0 : Math.max(0, (now - since) / 1000);
  return (
    <span
      aria-label="Call duration"
      className="font-mono text-lg font-medium tracking-[-0.02em] tabular-nums"
    >
      {formatClock(seconds)}
    </span>
  );
}

/** Seconds -> "mm:ss" (negative values clamp to 00:00). */
function formatClock(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** One transcript line's layout: time, speaker tag, text. Used live and after the call. */
const transcriptRowClass =
  "grid grid-cols-[auto_3.5rem_1fr] gap-3 border-b border-divider py-3 last:border-b-0";

function TranscriptRowCells({
  who,
  text,
  at,
}: {
  who: "you" | "seller";
  text: string;
  at: number | null;
}) {
  return (
    <>
      <span className="tag pt-0.5 text-text-3 tabular-nums">
        {at == null ? "--:--" : formatClock(at)}
      </span>
      <span className={`tag pt-0.5 ${who === "you" ? "text-text" : "text-accent"}`}>
        {who === "you" ? "You" : "Seller"}
      </span>
      <span className="text-sm/6">{text}</span>
    </>
  );
}

/** The finished call's transcript on the "Call ended" screen, with Copy. */
function EndedTranscript({ lines }: { lines: TranscriptLine[] }) {
  const [copied, flash] = useFlag();
  const copy = async () => {
    await copyText(transcriptToText(lines));
    flash();
  };

  return (
    <div className={`${card} flex flex-col overflow-hidden`}>
      <div className="flex h-11 flex-none items-center justify-between gap-3 border-b border-border px-4">
        <span className={label}>Transcript</span>
        <div className="flex items-center gap-3">
          <span className={`${label} hidden text-text-3 tabular-nums sm:inline`}>
            {String(lines.length).padStart(2, "0")} lines
          </span>
          <button
            className={`${btn} h-7! gap-1.5! px-2.5! text-xs!`}
            onClick={copy}
            disabled={lines.length === 0}
            aria-live="polite"
          >
            {copied ? "Copied" : "Copy transcript"}
          </button>
        </div>
      </div>
      <div className="px-4">
        {lines.length === 0 ? (
          <p className="py-6 text-center text-text-2">
            Nothing was said on this call.
          </p>
        ) : (
          lines.map((l) => (
            <div key={l.id} className={transcriptRowClass}>
              <TranscriptRowCells who={l.who} text={l.text} at={l.at} />
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/** "gpt-5.4" -> "GPT-5.4", "gpt-5.4-mini" -> "GPT-5.4 mini". */
const modelName = (model: string) =>
  model.replace(/^gpt/i, "GPT").replace(/-mini$/i, " mini");

/** "call_0ea46141-edb3-…-a86227422aeb" -> "call_0ea46141…2aeb". */
const shortCallId = (id: string) =>
  id.length > 22 ? `${id.slice(0, 13)}…${id.slice(-4)}` : id;

/** Copies text, with a fallback for browsers without async clipboard access. */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

/** Briefly true after `flash()`, e.g. to show "Copied". */
function useFlag(ms = 1500) {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const flash = () => {
    setOn(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOn(false), ms);
  };
  return [on, flash] as const;
}

/** Kill-switch and fallback calls use the cheap model but aren't in the experiment. */
const outsideExperiment = (variant: string) =>
  variant === "killswitch" || variant === "fallback";

/** "killswitch" -> "off (kill switch)", "fallback" -> "unavailable (fallback)". */
const variantLabel = (variant: string) =>
  variant === "killswitch"
    ? "off (kill switch)"
    : variant === "fallback"
      ? "unavailable (fallback)"
      : variant;

/** The "Behind this call" card: revealed only on the "Call ended" screen. */
function BehindThisCall({ summary }: { summary: CallSummary | null }) {
  const [copied, flash] = useFlag();
  const row = "grid grid-cols-[7.5rem_1fr] items-center gap-3 py-2.5 sm:grid-cols-[11rem_1fr]";
  // 0.865 -> "86.5", 0.89 -> "89"
  const pct = (share: number) => String(Number((share * 100).toFixed(1)));

  return (
    <div className={`${card} flex-none overflow-hidden`}>
      <div className="flex h-11 items-center border-b border-border px-4">
        <span className={label}>Behind this call</span>
      </div>
      {summary == null ? (
        <p className="px-4 py-4 text-center text-text-2">
          Details unavailable for this call.
        </p>
      ) : (
        <div className="px-4 pb-3 text-sm">
          <div className={`${row} border-b border-divider`}>
            <span className={`${label} text-text-3`}>Flagsmith variant</span>
            <span>
              <span className="font-medium">{variantLabel(summary.variant)}</span>
              <span className="text-text-3"> · </span>
              {modelName(summary.model)}
            </span>
          </div>
          <div className={`${row} border-b border-divider`}>
            <span className={`${label} text-text-3`}>Call ID</span>
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate font-mono tabular-nums" title={summary.call_id}>
                {shortCallId(summary.call_id)}
              </span>
              <button
                className={`${btn} h-7! px-2.5! text-xs!`}
                onClick={async () => {
                  await copyText(summary.call_id);
                  flash();
                }}
                aria-live="polite"
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </span>
          </div>
          <div className={`${row} items-start!`}>
            <span className={`${label} pt-0.5 text-text-3`}>Flagsmith events</span>
            {summary.events.deal_closed ? (
              <span className="grid gap-1">
                <span className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[13px]">
                  <span>deal_closed</span>
                  {summary.events.good_deal && <span>good_deal</span>}
                </span>
                {summary.pct_of_list != null &&
                  summary.good_deal_threshold != null && (
                    <span className="text-[13px]/5 text-text-3">
                      {summary.events.good_deal
                        ? `good_deal sent: ${pct(summary.pct_of_list)}% of asking, at or above the ${pct(summary.good_deal_threshold)}% threshold`
                        : `good_deal not sent: ${pct(summary.pct_of_list)}% of asking, below the ${pct(summary.good_deal_threshold)}% threshold`}
                    </span>
                  )}
              </span>
            ) : (
              <span className="text-text-2">
                {outsideExperiment(summary.variant)
                  ? "No events sent: this call wasn't part of the experiment."
                  : "No events sent: no deal was closed."}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
