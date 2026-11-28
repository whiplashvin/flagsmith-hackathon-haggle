// Shared class strings built only from theme tokens (see styles.css).

const btnBase =
  "inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-sm px-4 text-sm font-normal transition-colors duration-150 ease-out disabled:cursor-default disabled:opacity-50";

/** Secondary button: 1px border, darkens on hover. */
export const btn = `${btnBase} border border-border bg-surface text-text hover:border-border-strong hover:bg-subtle`;

/** Primary button: the accent colour. */
export const btnPrimary = `${btnBase} bg-button text-on-button hover:bg-button-hover`;

/** Card: white, 1px border, 6px radius, no shadow. */
export const card = "rounded-md border border-border bg-surface";

/** Mono uppercase label in secondary text colour. */
export const label = "tag text-text-2";

/** Small bordered box for tags such as the condition. */
export const chip =
  "tag inline-flex h-6 items-center rounded-sm border border-border px-2 text-text-2";

/** Bordered square that holds a category or status icon. */
export const iconBox =
  "grid flex-none place-items-center rounded-sm border border-border bg-surface text-text-2";
