const BACKEND_URL = (
  import.meta.env.VITE_BACKEND_URL || "http://localhost:8787"
).replace(/\/$/, "");

export type Listing = {
  id: string;
  title: string;
  category: string;
  description: string;
  condition: string;
  location: string;
  year?: number;
  owner: string;
  bill_available: boolean;
  warranty: string;
  reason_for_selling: string;
  list_price: number;
  /** ISO date (YYYY-MM-DD) the item was listed. */
  listed_at: string;
};

export type ConnectionDetails = {
  serverUrl: string;
  roomName: string;
  participantName: string;
  participantToken: string;
  callId: string;
};

export type VariantStats = { model: string; calls: number };
export type CallStats = {
  cheap: VariantStats;
  strong: VariantStats;
  updated_at: string;
};

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body?.error === "string") return body.error;
  } catch {
    // fall through
  }
  return `Request failed (${res.status})`;
}

export async function getListings(): Promise<Listing[]> {
  const res = await fetch(`${BACKEND_URL}/listings`);
  if (!res.ok) throw new Error(await errorMessage(res));
  return res.json();
}

export async function getToken(listingId: string): Promise<ConnectionDetails> {
  const res = await fetch(`${BACKEND_URL}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ listing_id: listingId }),
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  return res.json();
}

export async function getStats(): Promise<CallStats> {
  const res = await fetch(`${BACKEND_URL}/stats`);
  if (!res.ok) throw new Error(await errorMessage(res));
  const body = await res.json();
  const ok = (v: unknown): v is VariantStats =>
    typeof (v as VariantStats)?.model === "string" &&
    typeof (v as VariantStats)?.calls === "number";
  if (!ok(body?.cheap) || !ok(body?.strong)) throw new Error("Bad stats");
  return body;
}
