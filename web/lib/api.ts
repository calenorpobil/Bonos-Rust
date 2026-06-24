// Cliente HTTP de las API routes de Next.js (uso desde componentes).
import type {
  TokenDoc,
  PurchaseDoc,
  HolderDoc,
  CouponPaymentDoc,
  CouponBreakdown,
} from "./types";

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Error ${res.status}`);
  }
  return res.json();
}

// --- Faucet ---
export function requestFaucet(address: string, paymentMint?: string) {
  return jsonFetch<{ solSignature: string; tokenSignature?: string }>(
    "/api/faucet",
    { method: "POST", body: JSON.stringify({ address, paymentMint }) }
  );
}

// --- Tokens ---
export function listTokens() {
  return jsonFetch<TokenDoc[]>("/api/tokens");
}
export function saveToken(token: TokenDoc) {
  return jsonFetch<TokenDoc>("/api/tokens", {
    method: "POST",
    body: JSON.stringify(token),
  });
}
/** Borra el token y, en cascada, sus compras, holders y pagos de cupón. */
export function deleteToken(mint: string) {
  return jsonFetch<{
    mint: string;
    deleted: { tokens: number; purchases: number; holders: number; couponPayments: number };
  }>(`/api/tokens?mint=${encodeURIComponent(mint)}`, { method: "DELETE" });
}

// --- Compras ---
export function listPurchases(buyer?: string) {
  const q = buyer ? `?buyer=${buyer}` : "";
  return jsonFetch<PurchaseDoc[]>(`/api/purchases${q}`);
}
export function savePurchase(p: PurchaseDoc) {
  return jsonFetch<PurchaseDoc>("/api/purchases", {
    method: "POST",
    body: JSON.stringify(p),
  });
}

// --- Holders ---
export function listHolders(bondMint?: string) {
  const q = bondMint ? `?bondMint=${bondMint}` : "";
  return jsonFetch<HolderDoc[]>(`/api/holders${q}`);
}

// --- Cupones ---
export function listCoupons(bondMint?: string) {
  const q = bondMint ? `?bondMint=${bondMint}` : "";
  return jsonFetch<CouponPaymentDoc[]>(`/api/coupons${q}`);
}
export function saveCoupon(c: CouponPaymentDoc) {
  return jsonFetch<CouponPaymentDoc>("/api/coupons", {
    method: "POST",
    body: JSON.stringify(c),
  });
}

export interface RunCouponsResult {
  asOf: string;
  paid: {
    bondMint: string;
    bondName: string;
    couponIndex: number;
    recipients: number;
    totalPaid: number;
  }[];
  skipped: { bondMint: string; reason: string }[];
}

/** Ejecuta (tesorería del servidor) los cupones vencidos a fecha `asOf`. */
export function runDueCoupons(asOf: string) {
  return jsonFetch<RunCouponsResult>("/api/coupons/run", {
    method: "POST",
    body: JSON.stringify({ asOf }),
  });
}

export type { CouponBreakdown };
