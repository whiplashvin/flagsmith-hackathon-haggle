import type { Flagsmith } from "@flagsmith/nodejs";

export const MODELS = {
  cheap: "gpt-5.4-mini",
  strong: "gpt-5.4",
} as const;
export type Variant = keyof typeof MODELS;

/**
 * Where the variant came from. Only "flagsmith" calls are in the experiment;
 * "killswitch" and "fallback" calls use the cheap model, send no Flagsmith
 * events and are logged under their source instead of a variant.
 */
export type VariantSource = "flagsmith" | "killswitch" | "fallback";

export type VariantResult = { variant: Variant; source: VariantSource };

/** What calls.jsonl and the call summary record as the call's variant. */
export type LoggedVariant = Variant | "killswitch" | "fallback";

export const loggedVariant = ({ variant, source }: VariantResult): LoggedVariant =>
  source === "flagsmith" ? variant : source;

/**
 * Flagsmith decides the variant for this identifier. The SDK records the
 * exposure only when the flag is enabled and the identity is enrolled.
 * A disabled flag is the kill switch. An error, a missing flag (Flagsmith's
 * default flag) or any other value is a fallback.
 */
export async function getVariant(
  flagsmith: Flagsmith,
  identifier: string,
): Promise<VariantResult> {
  try {
    const flag = await flagsmith.getExperimentFlag(
      "negotiator_model",
      identifier,
    );
    if (!flag.isDefault && flag.enabled === false) {
      console.log("kill switch: negotiator_model disabled, using cheap");
      return { variant: "cheap", source: "killswitch" };
    }
    if (flag.enabled && (flag.value === "cheap" || flag.value === "strong")) {
      return { variant: flag.value, source: "flagsmith" };
    }
    console.error("Flagsmith returned an unexpected negotiator_model, using cheap");
  } catch (err) {
    console.error("Flagsmith failed, using cheap:", err);
  }
  return { variant: "cheap", source: "fallback" };
}
