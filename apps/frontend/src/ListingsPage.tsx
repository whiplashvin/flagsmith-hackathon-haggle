import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { getListings, getStats, type CallStats, type Listing } from "./api";
import { formatINR, listedAgo, modelName } from "./format";
import { capitalize, categoryMeta } from "./category";
import { AlertIcon, ChevronDownIcon, PhoneCallIcon, PinIcon } from "./icons";
import { btn, btnPrimary, card, chip, iconBox, label } from "./ui";
import { DUR, EASE } from "./motion";
import { ConfirmCallDialog } from "./ConfirmCallDialog";

/**
 * Listing layout. "list": compact rows that expand to full details on hover
 * (focus, or tap on touch screens). "cards": the card grid. To revert to the
 * cards, change this one word.
 */
const LAYOUT: "list" | "cards" = "list";

type Sort = "featured" | "price-asc" | "price-desc" | "date-desc" | "date-asc";

const SORT_OPTIONS: { value: Sort; label: string }[] = [
  { value: "featured", label: "Featured" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "date-desc", label: "Newest first" },
  { value: "date-asc", label: "Oldest first" },
];

/** Sort comparators. ISO dates (YYYY-MM-DD) sort correctly as strings. */
const SORTERS: Record<Exclude<Sort, "featured">, (a: Listing, b: Listing) => number> = {
  "price-asc": (a, b) => a.list_price - b.list_price,
  "price-desc": (a, b) => b.list_price - a.list_price,
  "date-desc": (a, b) => b.listed_at.localeCompare(a.listed_at),
  "date-asc": (a, b) => a.listed_at.localeCompare(b.listed_at),
};

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; listings: Listing[] };

const gridClass =
  "m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4 p-0";

/** The hero rises in only on the first page load, not when returning from a call. */
let heroHasAnimated = false;

/**
 * Subtle rise from below: fade in and come into focus while moving up 10px.
 * Slow, with an even ease-out (cubic) rather than the app's snappier curve,
 * so it settles gently instead of darting into place.
 */
const HERO_EASE = [0.33, 1, 0.68, 1] as const;

/**
 * On first load, the filters and list start this long after the page mounts:
 * as the hero's last line (starting at 0.36s) is settling, so the list
 * follows the heading closely without waiting for it to fully stop.
 */
const LIST_AFTER_HERO_S = 0.8;
/** Rows start this long after their container, so the container leads. */
const ROWS_AFTER_CONTAINER_S = 0.15;
/** Gap between consecutive rows as they rise in. */
const ROW_STAGGER_S = 0.09;
const heroRise = (delay: number, animate: boolean) => ({
  initial: animate ? { opacity: 0, y: 10, filter: "blur(4px)" } : false,
  animate: { opacity: 1, y: 0, filter: "blur(0px)" },
  transition: { duration: 1.1, delay, ease: HERO_EASE },
}) as const;

export function ListingsPage({ onCall }: { onCall: (l: Listing) => void }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [filter, setFilter] = useState<string>("all");
  const [sort, setSort] = useState<Sort>("featured");
  // "Call seller" first asks for confirmation; the call starts only on confirm.
  const [pendingCall, setPendingCall] = useState<Listing | null>(null);
  // Read during render (stable across StrictMode's double render), and only
  // marked done after mount, so the first real mount animates.
  const animateHero = !heroHasAnimated;
  const firstLoad = useRef(animateHero);
  const mountedAt = useRef(performance.now());
  useEffect(() => {
    heroHasAnimated = true;
  }, []);
  // First load: the list waits for the headline. If the data arrives late, it
  // doesn't wait any extra; on later visits, no wait at all.
  const listDelay = () =>
    firstLoad.current
      ? Math.max(0, LIST_AFTER_HERO_S - (performance.now() - mountedAt.current) / 1000)
      : 0;

  const load = useCallback(() => {
    let cancelled = false;
    setState({ kind: "loading" });
    getListings()
      .then((listings) => !cancelled && setState({ kind: "ready", listings }))
      .catch(
        (err: unknown) =>
          !cancelled &&
          setState({
            kind: "error",
            message:
              err instanceof Error ? err.message : "Could not load listings",
          }),
      );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => load(), [load]);

  // Call counts for the A/B strip. On failure the strip just stays hidden.
  const [stats, setStats] = useState<CallStats | null>(null);
  useEffect(() => {
    let cancelled = false;
    getStats()
      .then((s) => !cancelled && setStats(s))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const categories = useMemo(
    () =>
      state.kind === "ready"
        ? [...new Set(state.listings.map((l) => l.category))]
        : [],
    [state],
  );

  const filtered =
    state.kind === "ready"
      ? state.listings.filter((l) => filter === "all" || l.category === filter)
      : [];
  const visible =
    sort === "featured" ? filtered : [...filtered].sort(SORTERS[sort]);

  return (
    <>
      <section className="max-w-2xl pb-8 sm:pb-10">
        <motion.p
          className={`${label} inline-flex items-center gap-2`}
          {...heroRise(0, animateHero)}
        >
          <span className="size-1.5 animate-online rounded-full bg-button motion-reduce:animate-none" />
          Sellers online
        </motion.p>
        <motion.h1
          className="mt-3 text-2xl/tight font-medium tracking-[-0.02em] sm:text-3xl/tight"
          {...heroRise(0.18, animateHero)}
        >
          Pick an item and call the seller to negotiate.
        </motion.h1>
        <motion.p
          className="mt-3 max-w-xl text-text-2 sm:text-[15px]/6"
          {...heroRise(0.36, animateHero)}
        >
          Each listing has a seller on the line. <br />
          <Highlight delay={0.85} animate={animateHero}>
            Ask
          </Highlight>{" "}
          about the item, make an{" "}
          <Highlight delay={1.0} animate={animateHero}>
            offer
          </Highlight>
          , and{" "}
          <Highlight delay={1.15} animate={animateHero}>
            settle
          </Highlight>{" "}
          on a price by voice.
        </motion.p>
      </section>

      {stats && (
        <motion.div
          className={`${card} mx-auto mb-6 flex w-fit max-w-full flex-wrap items-center justify-center gap-x-3 text-center gap-y-1 px-4 py-2.5 text-[13px]/5 text-text-2`}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: listDelay(), ease: HERO_EASE }}
        >
          <span className={`${label} text-text`}>Live A/B test</span>
          <Dot />
          <span>
            Two AI models, assigned per call by{" "}
            <span className={strong}>Flagsmith Experimentation</span>
          </span>
          <Dot />
          <span className="tabular-nums">
            <span className={strong}>{modelName(stats.cheap.model)}</span>: {callCount(stats.cheap.calls)}
          </span>
          <Dot />
          <span className="tabular-nums">
            <span className={strong}>{modelName(stats.strong.model)}</span>: {callCount(stats.strong.calls)}
          </span>
        </motion.div>
      )}

      {state.kind === "ready" && state.listings.length > 0 && (
        <motion.div
          className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-3"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: listDelay(), ease: HERO_EASE }}
        >
          <div className="flex flex-wrap items-end gap-3">
            {categories.length > 1 && (
              <SelectField
                label="Category"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all", label: "All" },
                  ...categories.map((c) => ({ value: c, label: categoryMeta(c).label })),
                ]}
              />
            )}
            <SelectField
              label="Sort by"
              value={sort}
              onChange={(v) => setSort(v as Sort)}
              options={SORT_OPTIONS}
            />
          </div>
          <span className="tag hidden flex-none pb-2 text-text-3 sm:inline">
            {String(visible.length).padStart(2, "0")} results
          </span>
        </motion.div>
      )}

      {state.kind === "loading" &&
        (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6, delay: listDelay(), ease: HERO_EASE }}
          >
            {LAYOUT === "list" ? <ListSkeleton /> : <SkeletonGrid />}
          </motion.div>
        )}

      {state.kind === "error" && (
        <motion.div
          className={`${card} grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1 p-4`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: DUR.base, ease: EASE }}
        >
          <AlertIcon size={20} className="mt-0.5 text-text-2" />
          <div>
            <p className="font-medium">Couldn't load listings</p>
            <p className="mt-0.5 text-text-2">{state.message}</p>
          </div>
          <div className="col-start-2 mt-3">
            <button className={btn} onClick={load}>
              Retry
            </button>
          </div>
        </motion.div>
      )}

      {state.kind === "ready" && state.listings.length === 0 && (
        <p className="text-center text-text-2">
          No listings right now. Check back soon.
        </p>
      )}

      {state.kind === "ready" && LAYOUT === "cards" && (
        <ul className={gridClass}>
          <AnimatePresence mode="popLayout">
            {visible.map((l, i) => (
              <ListingCard key={`${l.id}-${sort}`} listing={l} index={i} onCall={setPendingCall} />
            ))}
          </AnimatePresence>
        </ul>
      )}

      {state.kind === "ready" && LAYOUT === "list" && visible.length > 0 && (
        <ListingList
          listings={visible}
          onCall={setPendingCall}
          baseDelay={listDelay()}
          orderKey={sort}
        />
      )}

      <ConfirmCallDialog
        listing={pendingCall}
        onCancel={() => setPendingCall(null)}
        onConfirm={() => {
          const l = pendingCall;
          setPendingCall(null);
          if (l) onCall(l);
        }}
      />
    </>
  );
}

function ListingCard({
  listing: l,
  index,
  onCall,
}: {
  listing: Listing;
  index: number;
  onCall: (l: Listing) => void;
}) {
  const meta = categoryMeta(l.category);

  return (
    // Outer layer: staggered load-in only.
    <motion.li
      layout="position"
      className="flex"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{
        duration: DUR.slow,
        delay: Math.min(index * 0.04, 0.2),
        ease: EASE,
      }}
    >
      {/* Inner layer: the card itself. Hover in and out share one soft spring,
          with no delay, and the border fades over the same time. */}
      <motion.div
        className={`${card} flex w-full flex-col transition-colors duration-300 ease-out will-change-transform hover:border-border-strong`}
        whileHover={{ y: -2 }}
        transition={{ type: "spring", stiffness: 260, damping: 30, mass: 0.8 }}
      >
        <div className="flex items-center gap-3 border-b border-divider p-4">
          <span className={`${iconBox} size-9`}>{meta.icon(20)}</span>
          <span className={label}>{meta.label}</span>
          <span className={`${chip} ml-auto`}>{capitalize(l.condition)}</span>
        </div>

        <div className="flex flex-1 flex-col p-4">
          <h2 className="text-sm/snug font-medium tracking-[-0.01em]">
            {l.title}
          </h2>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-text-2">
            <PinIcon size={12} className="flex-none" />
            {l.location}
            {l.year != null && (
              <>
                <span aria-hidden="true" className="text-text-3">
                  /
                </span>
                <span className="font-mono text-[11px]">{l.year}</span>
              </>
            )}
          </p>

          <div className="mt-4">
            <p className={label}>Asking</p>
            <p className="mt-0.5 font-mono text-lg font-medium tracking-[-0.02em] tabular-nums">
              {formatINR(l.list_price)}
            </p>
          </div>

          <dl className="mt-4 divide-y divide-divider border-y border-divider text-xs">
            <Spec name="Owner" value={capitalize(l.owner)} />
            <Spec
              name="Bill"
              value={l.bill_available ? "Available" : "Not available"}
            />
            <Spec name="Warranty" value={capitalize(l.warranty)} />
          </dl>

          <div className="mt-4 flex-1">
            <p className={label}>Why selling</p>
            <p className="mt-1 text-xs/5">{capitalize(l.reason_for_selling)}</p>
          </div>

          <button
            className={`${btnPrimary} mt-5 w-full text-[13px]!`}
            onClick={() => onCall(l)}
          >
            <PhoneCallIcon size={15} />
            Call seller
          </button>
        </div>
      </motion.div>
    </motion.li>
  );
}

function Spec({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="text-text-2">{name}</dt>
      <dd className="m-0 text-right">{value}</dd>
    </div>
  );
}

function SkeletonGrid() {
  const block =
    "animate-breathe rounded-sm bg-subtle motion-reduce:animate-none";
  return (
    <ul className={gridClass} aria-label="Loading listings">
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className={`${card} pointer-events-none flex flex-col`}>
          <div className="flex items-center gap-3 border-b border-divider p-4">
            <div className={`${block} size-9`} />
            <div className={`${block} h-3 w-16`} />
          </div>
          <div className="flex flex-col gap-3 p-4">
            <div className={`${block} h-4 w-3/4`} />
            <div className={`${block} h-3 w-2/5`} />
            <div className={`${block} mt-2 h-6 w-1/3`} />
            <div className={`${block} mt-2 h-3`} />
            <div className={`${block} h-3`} />
            <div className={`${block} h-3 w-4/5`} />
            <div className={`${block} mt-3 h-10`} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Opens a row after the pointer rests on it this long. */
const HOVER_INTENT_MS = 140;

/**
 * Height easing for the details: a gentle ease-in-out, so the rows below
 * glide instead of jumping most of the way at once and then crawling.
 */
const HEIGHT_EASE = [0.4, 0, 0.2, 1] as const;
/** Closes the open row this long after the pointer leaves the list. */
const LEAVE_GRACE_MS = 150;

/** True on touch-only screens, where there is no hover. */
const noHover = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(hover: none)").matches === true;

/**
 * The listing rows. One row is open at a time, tracked here, so moving from
 * one row to the next is a single swap (the old one closes as the new one
 * opens) instead of a close-then-open that shifts the list under the pointer.
 */
function ListingList({
  listings,
  onCall,
  baseDelay,
  orderKey,
}: {
  listings: Listing[];
  onCall: (l: Listing) => void;
  /** Seconds to wait before the first row rises in. */
  baseDelay: number;
  /** Changes when the order changes, so rows rise in again in the new order. */
  orderKey: string;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const schedule = (next: string | null, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpenId(next), ms);
  };

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // Touch screens: a tap outside the list closes the open row.
  useEffect(() => {
    if (openId == null || !noHover()) return;
    const close = (e: PointerEvent) => {
      if (!listRef.current?.contains(e.target as Node)) setOpenId(null);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [openId]);

  return (
    // The container rises in with the list (after the hero on first load),
    // instead of sitting there empty while the rows animate inside it.
    <motion.ul
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.8, delay: baseDelay, ease: HERO_EASE }}
      ref={listRef}
      className={`${card} m-0 list-none divide-y divide-divider overflow-hidden p-0`}
      onPointerLeave={() => {
        if (!noHover()) schedule(null, LEAVE_GRACE_MS);
      }}
    >
      {listings.map((l, i) => (
        <ListingRow
          key={`${l.id}-${orderKey}`}
          listing={l}
          index={i}
          baseDelay={baseDelay}
          open={openId === l.id}
          onHover={() => {
            if (!noHover()) schedule(l.id, HOVER_INTENT_MS);
          }}
          onFocusRow={() => {
            if (timer.current) clearTimeout(timer.current);
            setOpenId(l.id);
          }}
          onTap={() => setOpenId((id) => (id === l.id ? null : l.id))}
          onCall={(listing) => {
            // Close the row before the confirm dialog opens, so it isn't left open
            // after Cancel or a click outside the dialog.
            if (timer.current) clearTimeout(timer.current);
            setOpenId(null);
            onCall(listing);
          }}
        />
      ))}
    </motion.ul>
  );
}

/**
 * One listing row. Collapsed: the important info (icon, title, category and
 * condition, location and year, price, Call seller). Open: the full details
 * grow in beneath it, pushing the rows below down smoothly.
 */
function ListingRow({
  listing: l,
  index,
  baseDelay,
  open,
  onHover,
  onFocusRow,
  onTap,
  onCall,
}: {
  listing: Listing;
  index: number;
  baseDelay: number;
  open: boolean;
  onHover: () => void;
  onFocusRow: () => void;
  onTap: () => void;
  onCall: (l: Listing) => void;
}) {
  const meta = categoryMeta(l.category);

  return (
    <motion.li
      className={`transition-colors duration-200 ease-out ${open ? "bg-subtle" : ""}`}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.8,
        delay:
          baseDelay + ROWS_AFTER_CONTAINER_S + Math.min(index * ROW_STAGGER_S, 0.45),
        ease: HERO_EASE,
      }}
      onPointerEnter={onHover}
      // Open on keyboard focus only. Focus handed back after a mouse click
      // (e.g. by the confirm dialog when it closes) must not reopen the row.
      onFocus={(e) => {
        if ((e.target as HTMLElement).matches(":focus-visible")) onFocusRow();
      }}
      onClick={(e) => {
        // Tap anywhere but the button toggles details on touch screens.
        if (noHover() && !(e.target as HTMLElement).closest("button")) onTap();
      }}
    >
      {/* Important info: always visible. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 sm:flex-nowrap">
        <span className={`${iconBox} size-9`}>{meta.icon(20)}</span>

        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm/snug font-medium tracking-[-0.01em]">
            {l.title}
          </h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-text-2">
            <span className="tag text-text-2">
              {meta.label} · {capitalize(l.condition)}
            </span>
            <span aria-hidden="true" className="text-text-3">
              /
            </span>
            <PinIcon size={12} className="flex-none" />
            {l.location}
            {l.year != null && (
              <>
                <span aria-hidden="true" className="text-text-3">
                  /
                </span>
                <span className="font-mono text-[11px]">{l.year}</span>
              </>
            )}
            {l.listed_at && (
              <>
                <span aria-hidden="true" className="text-text-3">
                  /
                </span>
                <span>{listedAgo(l.listed_at)}</span>
              </>
            )}
          </p>
        </div>

        <div className="ml-13 sm:ml-0 sm:text-right">
          <p className={label}>Asking</p>
          <p className="font-mono text-base font-medium tracking-[-0.02em] tabular-nums">
            {formatINR(l.list_price)}
          </p>
        </div>

        <button
          // Compact: the ! makes these win over the shared button size (h-10, px-4, gap-2, text-sm).
          className={`${btnPrimary} ml-auto h-8! gap-1.5! px-2.5! text-xs! sm:ml-0`}
          onClick={() => onCall(l)}
        >
          <PhoneCallIcon size={13} />
          Call seller
        </button>
      </div>

      {/* Full details: grow in place, pushing the rows below down smoothly. */}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="details"
            initial={{ height: 0, opacity: 0 }}
            animate={{
              height: "auto",
              opacity: 1,
              transition: {
                height: { duration: 0.3, ease: HEIGHT_EASE },
                opacity: { duration: 0.22, delay: 0.08, ease: "easeOut" },
              },
            }}
            exit={{
              height: 0,
              opacity: 0,
              transition: {
                height: { duration: 0.3, ease: HEIGHT_EASE },
                opacity: { duration: 0.12, ease: "easeOut" },
              },
            }}
            className="overflow-hidden"
          >
            <div className="grid gap-x-8 gap-y-3 px-4 pt-1 pb-4 sm:grid-cols-[1fr_minmax(220px,280px)] sm:pl-17">
              <div>
                <p className={label}>Details</p>
                <p className="mt-1 text-xs/5">{l.description}</p>
                <p className={`${label} mt-3`}>Why selling</p>
                <p className="mt-1 text-xs/5">{capitalize(l.reason_for_selling)}</p>
              </div>
              <dl className="m-0 self-start divide-y divide-divider border-y border-divider text-xs">
                <Spec name="Condition" value={capitalize(l.condition)} />
                <Spec name="Owner" value={capitalize(l.owner)} />
                <Spec
                  name="Bill"
                  value={l.bill_available ? "Available" : "Not available"}
                />
                <Spec name="Warranty" value={capitalize(l.warranty)} />
              </dl>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}

function ListSkeleton() {
  const block =
    "animate-breathe rounded-sm bg-subtle motion-reduce:animate-none";
  return (
    <ul
      className={`${card} m-0 list-none divide-y divide-divider p-0`}
      aria-label="Loading listings"
    >
      {Array.from({ length: 5 }, (_, i) => (
        <li key={i} className="flex items-center gap-4 px-4 py-3">
          <div className={`${block} size-9`} />
          <div className="flex flex-1 flex-col gap-2">
            <div className={`${block} h-3.5 w-1/2`} />
            <div className={`${block} h-3 w-1/3`} />
          </div>
          <div className={`${block} hidden h-5 w-20 sm:block`} />
          <div className={`${block} h-9 w-28`} />
        </li>
      ))}
    </ul>
  );
}

/**
 * A dropdown in the app's own style (the open menu is ours, not the
 * browser's native one). Behaves like a listbox: click or Enter/Space/arrows
 * open it; arrows, Home and End move; Enter or Space picks; Esc closes;
 * a click outside or Tab closes it without changing the value.
 */
function SelectField({
  label: text,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const buttonId = `${id}-button`;
  const listId = `${id}-list`;
  const optionId = (i: number) => `${id}-opt-${i}`;

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selected = Math.max(0, options.findIndex((o) => o.value === value));

  const openMenu = () => {
    setActive(selected);
    setOpen(true);
  };
  const closeMenu = (refocus = true) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };
  const choose = (i: number) => {
    const option = options[i];
    if (option) onChange(option.value);
    closeMenu();
  };

  // While open: focus the list (keys go there) and close on outside clicks.
  useEffect(() => {
    if (!open) return;
    listRef.current?.focus();
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const onButtonKey = (e: React.KeyboardEvent) => {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      openMenu();
    }
  };

  const onListKey = (e: React.KeyboardEvent) => {
    const last = options.length - 1;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive((i) => Math.min(last, i + 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((i) => Math.max(0, i - 1));
        break;
      case "Home":
        e.preventDefault();
        setActive(0);
        break;
      case "End":
        e.preventDefault();
        setActive(last);
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        choose(active);
        break;
      case "Escape":
        e.preventDefault();
        closeMenu();
        break;
      case "Tab":
        setOpen(false);
        break;
    }
  };

  return (
    <div ref={rootRef} className="grid gap-1">
      <span id={labelId} className={`${label} text-text-3`}>
        {text}
      </span>
      <div className="relative">
        <button
          ref={buttonRef}
          id={buttonId}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-labelledby={`${labelId} ${buttonId}`}
          onClick={() => (open ? closeMenu(false) : openMenu())}
          onKeyDown={onButtonKey}
          className={`tag flex h-8 w-full min-w-36 cursor-pointer items-center rounded-sm border bg-surface pr-8 pl-3 text-left text-text transition-colors duration-150 ease-out hover:border-border-strong focus-visible:border-accent focus-visible:outline-none ${
            open ? "border-border-strong" : "border-border"
          }`}
        >
          {options[selected]?.label}
        </button>
        <ChevronDownIcon
          size={14}
          className={`pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-text-2 transition-transform duration-150 ease-out ${
            open ? "rotate-180" : ""
          }`}
        />

        <AnimatePresence>
          {open && (
            <motion.ul
              ref={listRef}
              id={listId}
              role="listbox"
              tabIndex={-1}
              aria-labelledby={labelId}
              aria-activedescendant={optionId(active)}
              onKeyDown={onListKey}
              className="absolute top-full left-0 z-20 mt-1 grid min-w-full gap-px rounded-md border border-border bg-surface p-1 outline-none"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: DUR.fast, ease: EASE }}
            >
              {options.map((o, i) => {
                const isSelected = i === selected;
                return (
                  <li
                    key={o.value}
                    id={optionId(i)}
                    role="option"
                    aria-selected={isSelected}
                    onPointerEnter={() => setActive(i)}
                    onClick={() => choose(i)}
                    className={`tag flex h-8 cursor-pointer items-center gap-2 rounded-sm px-2.5 whitespace-nowrap transition-colors duration-100 ease-out ${
                      i === active ? "bg-subtle" : ""
                    } ${isSelected ? "text-accent" : "text-text"}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`size-1.5 flex-none rounded-full ${
                        isSelected ? "bg-accent" : "bg-transparent"
                      }`}
                    />
                    {o.label}
                  </li>
                );
              })}
            </motion.ul>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

/**
 * A key word in the hero on a parallelogram in the brand colour (the primary
 * button's): a full-height band slanted about 12 degrees behind the whole
 * word, with white semibold text, as on the buttons. On first load
 * the band sweeps in left to right (after the subheading has risen); with
 * reduced motion, or on later visits, it is simply there.
 */
function Highlight({
  children,
  delay,
  animate,
}: {
  children: React.ReactNode;
  delay: number;
  animate: boolean;
}) {
  return (
    <strong className="relative isolate mx-0.5 inline-block px-1 font-semibold text-on-button">
      <motion.span
        aria-hidden="true"
        className="absolute inset-y-0 -inset-x-0.5 -z-10 origin-left rounded-[2px] bg-button"
        style={{ skewX: -12 }}
        initial={animate ? { scaleX: 0 } : false}
        animate={{ scaleX: 1 }}
        transition={{ duration: 0.6, delay, ease: HERO_EASE }}
      />
      {children}
    </strong>
  );
}

/** Subtle emphasis inside the A/B strip: text in a lighter shade of the button colour. */
const strong = "font-medium text-[color-mix(in_srgb,var(--color-button)_90%,white)]";

const callCount = (n: number) => `${n} ${n === 1 ? "call" : "calls"}`;

function Dot() {
  return (
    <span aria-hidden="true" className="text-text-3">
      ·
    </span>
  );
}
