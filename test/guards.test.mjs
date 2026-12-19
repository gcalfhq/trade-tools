import { test } from "node:test";
import assert from "node:assert/strict";
import { assertSpotInstId, estimateNotional, assertWithinLimit, limitsFromEnv } from "../dist/guards.js";

test("spot pairs pass, derivatives and junk are refused", () => {
  for (const ok of ["BTC-EUR", "ETH-USDC", "PEPE-EUR", "1INCH-USDT"]) assert.doesNotThrow(() => assertSpotInstId(ok));
  for (const bad of ["BTC-USDT-SWAP", "BTC-USD-251226", "BTC-USD-251226-90000-C", "btc-eur", "BTC", "BTC-EUR/../x", ""])
    assert.throws(() => assertSpotInstId(bad), /spot/);
});

test("order value estimate", () => {
  assert.equal(estimateNotional({ side: "buy", ordType: "market", sz: "50" }, 40000), 50); // market buy sized in quote
  assert.equal(estimateNotional({ side: "sell", ordType: "market", sz: "0.001" }, 40000), 40); // market sell sized in base
  assert.equal(estimateNotional({ side: "buy", ordType: "market", sz: "0.001", tgtCcy: "base_ccy" }, 40000), 40);
  assert.equal(estimateNotional({ side: "buy", ordType: "limit", sz: "0.002", px: "30000" }, 40000), 60);
  assert.throws(() => estimateNotional({ side: "buy", ordType: "limit", sz: "0.002" }, 1), /Limit price/);
  assert.throws(() => estimateNotional({ side: "buy", ordType: "market", sz: "-5" }, 1), /positive/);
  assert.throws(() => estimateNotional({ side: "buy", ordType: "market", sz: "1e9" }, 1), /positive/);
});

test("size limit", () => {
  assert.deepEqual(limitsFromEnv({}), { maxNotional: 100 });
  assert.deepEqual(limitsFromEnv({ GCALF_MAX_ORDER: "250" }), { maxNotional: 250 });
  assert.throws(() => limitsFromEnv({ GCALF_MAX_ORDER: "-1" }));
  assert.doesNotThrow(() => assertWithinLimit(100, { maxNotional: 100 }, "EUR"));
  assert.throws(() => assertWithinLimit(100.01, { maxNotional: 100 }, "EUR"), /exceeds your limit/);
});
