const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

/** 38000 -> "₹38,000", 125000 -> "₹1,25,000" */
export const formatINR = (n: number) => inr.format(n);

/** Whole days since an ISO date (YYYY-MM-DD), counted in local calendar days. */
export function daysSince(isoDate: string, now = new Date()): number {
  const listed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(listed.getTime())) return 0;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((startOfToday.getTime() - listed.getTime()) / 86_400_000));
}

/** "Listed today", "Listed yesterday", "Listed 14 days ago". */
export function listedAgo(isoDate: string): string {
  const d = daysSince(isoDate);
  return d === 0 ? "Listed today" : d === 1 ? "Listed yesterday" : `Listed ${d} days ago`;
}

/** "gpt-5.4" -> "GPT-5.4", "gpt-5.4-mini" -> "GPT-5.4 mini". */
export const modelName = (model: string) =>
  model.replace(/^gpt/i, "GPT").replace(/-mini$/i, " mini");
