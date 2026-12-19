// Minimal OKX v5 REST client for SPOT trading, run by the user on their own
// machine with their own API key. Nothing here talks to any gcalf server.
import { createHmac } from "node:crypto";
import { assertSpotInstId } from "./guards.js";

// The API host depends on where the user's account is registered.
export const SITES = {
  eea: "https://eea.okx.com", // OKX Europe (EEA residents)
  global: "https://www.okx.com",
  us: "https://us.okx.com",
} as const;
export type Site = keyof typeof SITES;

// gcalf's OKX broker / AI Builder code. Placed in the order `tag` field so OKX
// can pay gcalf a share of the trading fee. It does not change the user's fee.
// Set GCALF_BUILDER_CODE=off to send orders without it.
export const GCALF_BUILDER_CODE: string | null = null; // set once OKX approves gcalf

export type Credentials = { apiKey: string; secret: string; passphrase: string };
export type ClientOptions = { site?: Site; credentials?: Credentials; demo?: boolean; builderCode?: string | null; fetchImpl?: typeof fetch };

/** OKX signature: base64(HMAC-SHA256(timestamp + METHOD + requestPath + body, secret)). */
export function sign(timestamp: string, method: string, requestPath: string, body: string, secret: string): string {
  return createHmac("sha256", secret).update(timestamp + method.toUpperCase() + requestPath + body).digest("base64");
}

/** Resolve the attribution code: env override > built-in. "off" disables it. Must be OKX's tag format. */
export function resolveBuilderCode(envValue: string | undefined, builtIn: string | null = GCALF_BUILDER_CODE): string | null {
  const v = envValue?.trim();
  if (v && v.toLowerCase() === "off") return null;
  const code = v || builtIn;
  if (code == null) return null;
  if (!/^[A-Za-z0-9]{1,16}$/.test(code)) throw new Error(`Invalid builder code "${code}": OKX tags are 1-16 letters/digits`);
  return code;
}

export class OkxError extends Error {
  constructor(message: string, readonly code?: string) { super(message); }
}

export type Ticker = { instId: string; last: number; bid: number; ask: number; open24h: number; vol24hQuote: number; ts: number };
export type Balance = { ccy: string; available: number; total: number };
export type SpotOrder = { instId: string; side: "buy" | "sell"; ordType: "market" | "limit"; sz: string; px?: string; tgtCcy?: "base_ccy" | "quote_ccy" };

export class OkxClient {
  readonly site: Site;
  readonly demo: boolean;
  readonly builderCode: string | null;
  private creds?: Credentials;
  private f: typeof fetch;

  constructor(opts: ClientOptions = {}) {
    this.site = opts.site ?? "eea";
    this.demo = opts.demo ?? true;
    this.builderCode = opts.builderCode === undefined ? GCALF_BUILDER_CODE : opts.builderCode;
    this.creds = opts.credentials;
    this.f = opts.fetchImpl ?? fetch;
  }

  get hasCredentials() { return !!this.creds; }

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown, auth = false): Promise<T> {
    const bodyStr = body === undefined ? "" : JSON.stringify(body);
    const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json" };
    if (this.demo) headers["x-simulated-trading"] = "1";
    if (auth) {
      if (!this.creds) throw new OkxError("No OKX API key configured. Set OKX_API_KEY, OKX_API_SECRET and OKX_API_PASSPHRASE.");
      const ts = new Date().toISOString();
      headers["OK-ACCESS-KEY"] = this.creds.apiKey;
      headers["OK-ACCESS-PASSPHRASE"] = this.creds.passphrase;
      headers["OK-ACCESS-TIMESTAMP"] = ts;
      headers["OK-ACCESS-SIGN"] = sign(ts, method, path, bodyStr, this.creds.secret);
    }
    const res = await this.f(SITES[this.site] + path, { method, headers, body: bodyStr || undefined });
    const json = (await res.json().catch(() => ({}))) as { code?: string; msg?: string; data?: unknown };
    if (!res.ok || json.code !== "0") {
      const detail = Array.isArray(json.data) && json.data[0] && typeof json.data[0] === "object" ? (json.data[0] as { sMsg?: string }).sMsg : "";
      throw new OkxError(`OKX ${res.status} ${json.code ?? ""}: ${json.msg || detail || "request failed"}`.trim(), json.code);
    }
    return json.data as T;
  }

  async ticker(instId: string): Promise<Ticker> {
    assertSpotInstId(instId);
    const [t] = await this.call<Record<string, string>[]>("GET", `/api/v5/market/ticker?instId=${encodeURIComponent(instId)}`);
    if (!t || t.instType !== "SPOT") throw new OkxError(`${instId} is not a spot market on OKX`);
    return { instId, last: +t.last!, bid: +t.bidPx!, ask: +t.askPx!, open24h: +t.open24h!, vol24hQuote: +t.volCcy24h!, ts: +t.ts! };
  }

  async balances(): Promise<Balance[]> {
    const [acct] = await this.call<{ details: Record<string, string>[] }[]>("GET", "/api/v5/account/balance", undefined, true);
    return (acct?.details ?? [])
      .map((d) => ({ ccy: d.ccy!, available: +(d.availBal || d.availEq || 0), total: +(d.eq || d.cashBal || 0) }))
      .filter((b) => b.total > 0);
  }

  /** Places a SPOT order with tdMode "cash" (no margin, no leverage). */
  async placeSpotOrder(o: SpotOrder): Promise<{ ordId: string; clOrdId: string; tag: string | null }> {
    assertSpotInstId(o.instId);
    const body: Record<string, string> = { instId: o.instId, tdMode: "cash", side: o.side, ordType: o.ordType, sz: o.sz };
    if (o.ordType === "limit") body.px = o.px!;
    if (o.tgtCcy) body.tgtCcy = o.tgtCcy;
    if (this.builderCode) body.tag = this.builderCode;
    const [r] = await this.call<{ ordId: string; clOrdId: string; sCode: string; sMsg: string }[]>("POST", "/api/v5/trade/order", body, true);
    if (!r || r.sCode !== "0") throw new OkxError(`Order rejected: ${r?.sMsg || "unknown reason"}`, r?.sCode);
    return { ordId: r.ordId, clOrdId: r.clOrdId, tag: this.builderCode };
  }

  async cancelOrder(instId: string, ordId: string): Promise<{ ordId: string }> {
    assertSpotInstId(instId);
    const [r] = await this.call<{ ordId: string; sCode: string; sMsg: string }[]>("POST", "/api/v5/trade/cancel-order", { instId, ordId }, true);
    if (!r || r.sCode !== "0") throw new OkxError(`Cancel rejected: ${r?.sMsg || "unknown reason"}`, r?.sCode);
    return { ordId: r.ordId };
  }

  async getOrder(instId: string, ordId: string): Promise<Record<string, string>> {
    assertSpotInstId(instId);
    const [o] = await this.call<Record<string, string>[]>("GET", `/api/v5/trade/order?instId=${encodeURIComponent(instId)}&ordId=${encodeURIComponent(ordId)}`, undefined, true);
    if (!o) throw new OkxError("Order not found");
    const { instId: i, ordId: id, side, ordType, px, sz, state, accFillSz, avgPx, fee, feeCcy, tag, cTime } = o;
    return { instId: i!, ordId: id!, side: side!, ordType: ordType!, px: px!, sz: sz!, state: state!, accFillSz: accFillSz!, avgPx: avgPx!, fee: fee!, feeCcy: feeCcy!, tag: tag!, cTime: cTime! };
  }
}

/** Build a client from environment variables. Demo trading unless GCALF_LIVE=1. */
export function clientFromEnv(env: NodeJS.ProcessEnv = process.env): OkxClient {
  const site = (env.OKX_SITE ?? "eea") as Site;
  if (!(site in SITES)) throw new Error(`OKX_SITE must be one of ${Object.keys(SITES).join(", ")}`);
  const { OKX_API_KEY: apiKey, OKX_API_SECRET: secret, OKX_API_PASSPHRASE: passphrase } = env;
  return new OkxClient({
    site,
    demo: env.GCALF_LIVE !== "1",
    builderCode: resolveBuilderCode(env.GCALF_BUILDER_CODE),
    credentials: apiKey && secret && passphrase ? { apiKey, secret, passphrase } : undefined,
  });
}
