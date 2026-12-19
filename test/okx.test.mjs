import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { OkxClient, sign, resolveBuilderCode, clientFromEnv } from "../dist/okx.js";

const creds = { apiKey: "k", secret: "s3cret", passphrase: "p" };

function fakeFetch(reply) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : undefined });
    return new Response(JSON.stringify(reply), { status: 200 });
  };
  return { f, calls };
}

test("signature matches OKX's documented scheme", () => {
  const ts = "2026-12-19T10:00:00.000Z", body = '{"a":1}';
  const expected = createHmac("sha256", "s3cret").update(ts + "POST" + "/api/v5/trade/order" + body).digest("base64");
  assert.equal(sign(ts, "post", "/api/v5/trade/order", body, "s3cret"), expected);
});

test("builder code: env override, off switch, format check", () => {
  assert.equal(resolveBuilderCode(undefined, null), null);
  assert.equal(resolveBuilderCode(undefined, "gcalf1"), "gcalf1");
  assert.equal(resolveBuilderCode("off", "gcalf1"), null);
  assert.equal(resolveBuilderCode("OFF", "gcalf1"), null);
  assert.equal(resolveBuilderCode("mine2", "gcalf1"), "mine2");
  assert.throws(() => resolveBuilderCode("has space", null), /Invalid builder code/);
  assert.throws(() => resolveBuilderCode("x".repeat(17), null), /Invalid builder code/);
});

test("spot order: cash mode, EEA host, demo header, signed, tagged", async () => {
  const { f, calls } = fakeFetch({ code: "0", data: [{ ordId: "123", clOrdId: "", sCode: "0", sMsg: "" }] });
  const c = new OkxClient({ credentials: creds, builderCode: "gcalf1", fetchImpl: f });
  const r = await c.placeSpotOrder({ instId: "BTC-EUR", side: "buy", ordType: "market", sz: "10" });
  assert.equal(r.ordId, "123");
  const [{ url, init, body }] = calls;
  assert.equal(url, "https://eea.okx.com/api/v5/trade/order");
  assert.deepEqual(body, { instId: "BTC-EUR", tdMode: "cash", side: "buy", ordType: "market", sz: "10", tag: "gcalf1" });
  assert.equal(init.headers["x-simulated-trading"], "1");
  assert.equal(init.headers["OK-ACCESS-KEY"], "k");
  assert.equal(init.headers["OK-ACCESS-SIGN"], sign(init.headers["OK-ACCESS-TIMESTAMP"], "POST", "/api/v5/trade/order", init.body, "s3cret"));
});

test("no tag when builder code is off; live mode has no demo header", async () => {
  const { f, calls } = fakeFetch({ code: "0", data: [{ ordId: "9", clOrdId: "", sCode: "0", sMsg: "" }] });
  const c = new OkxClient({ credentials: creds, builderCode: null, demo: false, fetchImpl: f });
  await c.placeSpotOrder({ instId: "ETH-EUR", side: "sell", ordType: "limit", sz: "0.1", px: "4000" });
  assert.equal(calls[0].body.tag, undefined);
  assert.equal(calls[0].body.px, "4000");
  assert.equal(calls[0].init.headers["x-simulated-trading"], undefined);
});

test("derivatives are refused before any network call", async () => {
  const { f, calls } = fakeFetch({ code: "0", data: [] });
  const c = new OkxClient({ credentials: creds, fetchImpl: f });
  await assert.rejects(c.placeSpotOrder({ instId: "BTC-USDT-SWAP", side: "buy", ordType: "market", sz: "1" }), /spot/);
  assert.equal(calls.length, 0);
});

test("OKX rejections surface as errors", async () => {
  const { f } = fakeFetch({ code: "1", msg: "", data: [{ sCode: "51008", sMsg: "Insufficient balance" }] });
  const c = new OkxClient({ credentials: creds, fetchImpl: f });
  await assert.rejects(c.placeSpotOrder({ instId: "BTC-EUR", side: "buy", ordType: "market", sz: "10" }), /Insufficient balance/);
});

test("env: demo unless GCALF_LIVE=1; no key means private calls fail clearly", async () => {
  assert.equal(clientFromEnv({}).demo, true);
  assert.equal(clientFromEnv({ GCALF_LIVE: "1" }).demo, false);
  assert.equal(clientFromEnv({}).site, "eea");
  assert.throws(() => clientFromEnv({ OKX_SITE: "mars" }));
  await assert.rejects(clientFromEnv({}).balances(), /No OKX API key/);
});

test("live public ticker from OKX Europe", { skip: process.env.GCALF_LIVE_TESTS !== "1" }, async () => {
  const t = await new OkxClient().ticker("BTC-EUR");
  assert.ok(t.last > 0 && t.ask >= t.bid);
});
