import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { Listing } from "./api";
import { ListingsPage } from "./ListingsPage";
import { CallScreen } from "./CallScreen";
import { GitHubIcon, WaveIcon, XIcon } from "./icons";
import { fadeUp } from "./motion";
import { GridLights } from "./GridLights";

/** The first path segment ("/call_123" -> "call_123"), or null on "/". */
function pathSegment(): string | null {
  const seg = decodeURIComponent(window.location.pathname.replace(/^\/+|\/+$/g, ""));
  return seg || null;
}

export function App() {
  const [calling, setCalling] = useState<Listing | null>(null);
  // The current call's id (from the backend), which is also its URL path.
  const callIdRef = useRef<string | null>(null);

  // A call can't be rejoined from a link or a reload, so any path other than
  // "/" on load goes back to the listings.
  useEffect(() => {
    if (pathSegment() !== null) window.history.replaceState(null, "", "/");
  }, []);

  /** Show the call page. The URL changes once the call has an id. */
  const startCall = (l: Listing) => {
    callIdRef.current = null;
    setCalling(l);
  };

  /** The backend created the call: its id becomes the URL, e.g. /call_0ea4…. */
  const onCallCreated = (callId: string) => {
    callIdRef.current = callId;
    window.history.pushState(null, "", `/${encodeURIComponent(callId)}`);
  };

  /** Leave the call page: the URL goes back to "/". */
  const exitCall = () => {
    callIdRef.current = null;
    setCalling(null);
    // Replace (not push) so Back doesn't lead to a finished call's URL.
    if (pathSegment() !== null) window.history.replaceState(null, "", "/");
  };

  // Back/forward: "/" leaves the call; any other call's URL can't be rejoined,
  // so it shows the listings at "/".
  useEffect(() => {
    const onPop = () => {
      const seg = pathSegment();
      if (seg !== null && seg === callIdRef.current) return;
      callIdRef.current = null;
      setCalling(null);
      if (seg !== null) window.history.replaceState(null, "", "/");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  return (
    // On the call page the app is exactly one window tall: the header and
    // footer stay put and <main> scrolls between them. During a call the call
    // screen fits the window (only its transcript scrolls); the ended screen
    // can be taller and scrolls. The listings page scrolls as usual.
    <div
      className={
        calling ? "flex h-dvh flex-col overflow-hidden" : "flex min-h-screen flex-col"
      }
    >
      {/* Engineering-paper grid behind everything. */}
      <div aria-hidden="true" className="grid-paper pointer-events-none fixed inset-0 -z-10" />
      {/* Small lights falling down the grid lines, after a delay. */}
      <GridLights />

      <header className="sticky top-0 z-30 border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-8">
          <button
            onClick={exitCall}
            disabled={!calling}
            aria-label="Haggle home"
            className="inline-flex cursor-pointer items-center gap-2.5 disabled:cursor-default"
          >
            <span className="grid size-7 place-items-center rounded-sm border border-border text-accent">
              <WaveIcon size={16} />
            </span>
            <span className="font-mono text-sm font-medium tracking-[0.08em]">
              HAGGLE
            </span>
          </button>
          <div className="flex items-center gap-4">
            <span className="tag hidden text-text-3 sm:inline">
              Voice marketplace
            </span>
            <span aria-hidden="true" className="hidden h-4 border-l border-border sm:block" />
            <a
              href="https://www.flagsmith.com"
              target="_blank"
              rel="noopener noreferrer"
              className="tag inline-flex items-center gap-2 text-text-3 transition-colors duration-150 ease-out hover:text-text-2"
            >
              Built with
              <img src="/flagsmith-logo.svg" alt="" width={16} height={16} className="size-4 rounded-[3px]" />
              <span className="text-text-2">Flagsmith</span>
            </a>
          </div>
        </div>
      </header>

      <main
        className={
          calling
            ? "flex min-h-0 w-full flex-1 flex-col overflow-y-auto overscroll-contain"
            : "mx-auto w-full max-w-6xl flex-1 px-4 pt-8 pb-20 sm:px-8 sm:pt-12"
        }
      >
        <AnimatePresence mode="wait">
          {calling ? (
            <motion.div
              key={`call-${calling.id}`}
              // Grows to the call screen's natural height once it has ended.
              className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col px-4 py-4 sm:px-8 sm:py-6 has-[[data-ended]]:flex-[1_0_auto]"
              {...fadeUp}
            >
              <CallScreen
                listing={calling}
                onExit={exitCall}
                onCallCreated={onCallCreated}
              />
            </motion.div>
          ) : (
            <motion.div key="listings" {...fadeUp}>
              <ListingsPage onCall={startCall} />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <Footer />
    </div>
  );
}

const SOCIALS = [
  { name: "GitHub", href: "https://github.com/whiplashvin", Icon: GitHubIcon },
  { name: "X", href: "https://x.com/whiplashvin", Icon: XIcon },
];

/** Matches the navbar: white bar, 1px border, same width, mono type. */
function Footer() {
  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-8">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Profile photo (from github.com/whiplashvin), saved in public/. */}
          <img
            src="/whiplashvin.jpg"
            alt="whiplashvin"
            width={28}
            height={28}
            className="size-7 flex-none rounded-full border border-border object-cover"
          />
          <span className="tag truncate text-text-3">
            Built by <span className="text-text-2">whiplashvin</span>
          </span>
        </div>
        <nav aria-label="Social links" className="flex flex-none items-center gap-2">
          {SOCIALS.map(({ name, href, Icon }) => (
            <a
              key={name}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`whiplashvin on ${name}`}
              title={`whiplashvin on ${name}`}
              className="grid size-8 place-items-center rounded-sm border border-border text-text-2 transition-colors duration-150 ease-out hover:border-border-strong hover:text-text"
            >
              <Icon size={15} />
            </a>
          ))}
        </nav>
      </div>
    </footer>
  );
}
