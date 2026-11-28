import type { Flagsmith } from "@flagsmith/nodejs";

export const MODELS = {
  cheap: "gpt-5.4-mini",
  strong: "gpt-5.4",
} as const;
export type Variant = keyof typeof MODELS;

/**
 * Flagsmith decides the variant for this identifier (and records the
 * exposure). Falls back to "cheap" if Flagsmith fails or returns anything else.
 */
export async function getVariant(
  flagsmith: Flagsmith,
  identifier: string,
): Promise<Variant> {
  let variant: Variant = "cheap";
  try {
    const flag = await flagsmith.getExperimentFlag(
      "negotiator_model",
      identifier,
    );
    if (flag?.value === "cheap" || flag?.value === "strong")
      variant = flag.value;
  } catch (err) {
    console.error("Flagsmith failed, using cheap:", err);
  }
  return variant;
}
