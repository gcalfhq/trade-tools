#!/usr/bin/env node
// MCP server: lets an AI assistant check prices and balances and place SPOT
// orders on the user's own OKX account. Runs locally over stdio; the API key
// stays in this process's environment. Every order needs the user's explicit
// confirmation and must fit the GCALF_MAX_ORDER limit.
import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { clientFromEnv, type SpotOrder } from "./okx.js";
import { assertSpotInstId, assertWithinLimit, estimateNotional, limitsFromEnv } from "./guards.js";
import { NOTICE, VERSION } from "./index.js";

const okx = clientFromEnv();
const limits = limitsFromEnv();
const PREVIEW_TTL_MS = 120_000;
const previews = new Map<string, { order: SpotOrder; notional: number; summary: string; expires: number }>();

const server = new McpServer({ name: "gcalf-trade-tools", version: VERSION });
const text = (s: string) => ({ content: [{ type: "text" as const, text: s }] });
const fail = (e: unknown) => ({ ...text(`Error: ${e instanceof Error ? e.message : String(e)}`), isError: true });
const mode = () => `${okx.demo ? "DEMO (simulated, no real money)" : "LIVE (real money)"} · OKX site: ${okx.site}`;

const instId = z.string().describe("Spot pair, e.g. BTC-EUR or ETH-USDC");

server.registerTool("get_ticker", {
  title: "Get spot price",
  description: "Current best bid/ask, last price and 24h change for an OKX spot pair. Read-only, needs no API key.",
  inputSchema: { instId },
  annotations: { readOnlyHint: true },
}, async ({ instId }) => {
  try {
    const t = await okx.ticker(instId);
    const ch = ((t.last / t.open24h - 1) * 100).toFixed(2);
    return text(`${t.instId}: last ${t.last}, bid ${t.bid}, ask ${t.ask}, 24h ${ch}%, 24h volume ${Math.round(t.vol24hQuote)} (quote currency)`);
  } catch (e) { return fail(e); }
});

server.registerTool("get_balances", {
  title: "Get account balances",
  description: "Non-zero balances on the user's OKX account. Read-only.",
  annotations: { readOnlyHint: true },
}, async () => {
  try {
    const b = await okx.balances();
    return text(`${mode()}\n` + (b.length ? b.map((x) => `${x.ccy}: ${x.available} available (${x.total} total)`).join("\n") : "No balances."));
  } catch (e) { return fail(e); }
});

server.registerTool("preview_spot_order", {
  title: "Preview a spot order",
  description:
    "Check a spot order and return a summary plus a confirmation_id. Nothing is sent to OKX. " +
    "Show the summary to the user and only call place_spot_order after the user explicitly approves it. " +
    "Market buys are sized in the quote currency (e.g. sz 50 on BTC-EUR = €50) unless tgtCcy says otherwise; sells and limit orders in the base currency.",
  inputSchema: {
    instId,
    side: z.enum(["buy", "sell"]),
    ordType: z.enum(["market", "limit"]),
    sz: z.string().describe("Order size as a decimal string"),
    px: z.string().optional().describe("Limit price (limit orders only)"),
    tgtCcy: z.enum(["base_ccy", "quote_ccy"]).optional().describe("Market orders: which currency sz is in"),
  },
  annotations: { readOnlyHint: true },
}, async (o) => {
  try {
    assertSpotInstId(o.instId);
    if (o.ordType === "limit" && !o.px) throw new Error("Limit orders need px");
    const t = await okx.ticker(o.instId);
    const [base, quote] = o.instId.split("-") as [string, string];
    const notional = estimateNotional(o, t.last);
    assertWithinLimit(notional, limits, quote);
    const sizeLabel = o.ordType === "market" && (o.tgtCcy ? o.tgtCcy === "quote_ccy" : o.side === "buy") ? `${o.sz} ${quote}` : `${o.sz} ${base}`;
    const summary =
      `${o.side.toUpperCase()} ${sizeLabel} of ${o.instId} at ${o.ordType === "limit" ? `limit ${o.px} ${quote}` : `market (last ${t.last} ${quote})`}` +
      ` · value ≈ ${notional.toFixed(2)} ${quote} · ${mode()}` +
      (okx.builderCode ? ` · tagged with gcalf builder code "${okx.builderCode}" (does not change your fee)` : "");
    const id = randomUUID();
    previews.set(id, { order: o as SpotOrder, notional, summary, expires: Date.now() + PREVIEW_TTL_MS });
    return text(`${summary}\nconfirmation_id: ${id} (valid 2 minutes). Ask the user to approve before placing.`);
  } catch (e) { return fail(e); }
});

server.registerTool("place_spot_order", {
  title: "Place a previewed spot order",
  description:
    "Send a previously previewed spot order to OKX. Requires the confirmation_id from preview_spot_order and the user's explicit approval. " +
    "If the assistant app supports confirmation prompts, the user is asked directly.",
  inputSchema: { confirmation_id: z.string() },
  annotations: { destructiveHint: true, openWorldHint: true },
}, async ({ confirmation_id }) => {
  try {
    const p = previews.get(confirmation_id);
    if (!p || p.expires < Date.now()) throw new Error("Unknown or expired confirmation_id. Preview the order again.");
    previews.delete(confirmation_id);
    if (server.server.getClientCapabilities()?.elicitation) {
      const r = await server.server.elicitInput({
        message: `Place this order?\n${p.summary}`,
        requestedSchema: { type: "object", properties: { confirm: { type: "boolean", title: "Yes, place this order" } }, required: ["confirm"] },
      });
      if (r.action !== "accept" || r.content?.confirm !== true) return text("Order cancelled by the user. Nothing was sent.");
    }
    const res = await okx.placeSpotOrder(p.order);
    return text(`Order sent. ordId ${res.ordId} · ${p.summary}`);
  } catch (e) { return fail(e); }
});

server.registerTool("get_order", {
  title: "Get order status",
  description: "Status, fill and fee of an order on the user's OKX account. Read-only.",
  inputSchema: { instId, ordId: z.string() },
  annotations: { readOnlyHint: true },
}, async ({ instId, ordId }) => {
  try { return text(JSON.stringify(await okx.getOrder(instId, ordId), null, 1)); } catch (e) { return fail(e); }
});

server.registerTool("cancel_order", {
  title: "Cancel an open order",
  description: "Cancel an open spot order on the user's OKX account.",
  inputSchema: { instId, ordId: z.string() },
  annotations: { destructiveHint: true },
}, async ({ instId, ordId }) => {
  try { return text(`Cancelled ${(await okx.cancelOrder(instId, ordId)).ordId}`); } catch (e) { return fail(e); }
});

process.stderr.write(`gcalf-trade-tools ${VERSION} · ${mode()} · max order ${limits.maxNotional} (quote ccy)\n${NOTICE}\n`);
await server.connect(new StdioServerTransport());
