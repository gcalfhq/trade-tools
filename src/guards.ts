// Safety rules enforced locally before anything is sent to OKX.

// Spot pairs look like BTC-EUR. Derivatives carry suffixes (BTC-USDT-SWAP,
// BTC-USD-251226, BTC-USD-251226-90000-C) and are refused.
const SPOT = /^[A-Z0-9]{1,20}-[A-Z0-9]{2,10}$/;

export function assertSpotInstId(instId: string): void {
  if (!SPOT.test(instId)) {
    throw new Error(`"${instId}" is not a spot pair. This tool trades spot only (e.g. BTC-EUR); no futures, swaps, options or margin.`);
  }
}

export type Limits = { maxNotional: number };

/** Max value of one order in the pair's quote currency. GCALF_MAX_ORDER, default 100. */
export function limitsFromEnv(env: NodeJS.ProcessEnv = process.env): Limits {
  const raw = env.GCALF_MAX_ORDER ?? "100";
  const maxNotional = Number(raw);
  if (!Number.isFinite(maxNotional) || maxNotional <= 0) throw new Error(`GCALF_MAX_ORDER must be a positive number, got "${raw}"`);
  return { maxNotional };
}

const positive = (s: string, what: string) => {
  const n = Number(s);
  if (!/^\d+(\.\d+)?$/.test(s) || !(n > 0)) throw new Error(`${what} must be a positive decimal number, got "${s}"`);
  return n;
};

/**
 * Estimated order value in the quote currency (e.g. EUR for BTC-EUR).
 * Market buys are sized in quote currency by default on OKX spot (tgtCcy quote_ccy).
 */
export function estimateNotional(o: { side: "buy" | "sell"; ordType: "market" | "limit"; sz: string; px?: string; tgtCcy?: "base_ccy" | "quote_ccy" }, lastPrice: number): number {
  const sz = positive(o.sz, "Size");
  if (o.ordType === "limit") return sz * positive(o.px ?? "", "Limit price");
  const sizedInQuote = o.tgtCcy ? o.tgtCcy === "quote_ccy" : o.side === "buy";
  return sizedInQuote ? sz : sz * lastPrice;
}

export function assertWithinLimit(notional: number, limits: Limits, quoteCcy: string): void {
  if (notional > limits.maxNotional) {
    throw new Error(`Order value ≈ ${notional.toFixed(2)} ${quoteCcy} exceeds your limit of ${limits.maxNotional} ${quoteCcy} (GCALF_MAX_ORDER).`);
  }
}
