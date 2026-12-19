#!/usr/bin/env node
// Small command-line companion: prices and balances. Orders go through the MCP
// server's preview/confirm flow, or your own code using the library.
import { clientFromEnv } from "./okx.js";
import { NOTICE, VERSION } from "./index.js";

const [cmd, arg] = process.argv.slice(2);
const okx = clientFromEnv();

try {
  if (cmd === "ticker" && arg) {
    const t = await okx.ticker(arg.toUpperCase());
    console.log(`${t.instId} last ${t.last} bid ${t.bid} ask ${t.ask} 24h ${((t.last / t.open24h - 1) * 100).toFixed(2)}%`);
  } else if (cmd === "balances") {
    for (const b of await okx.balances()) console.log(`${b.ccy}\t${b.available}\t(${b.total})`);
  } else {
    console.log(`gcalf-trade ${VERSION}\n\nUsage:\n  gcalf-trade ticker BTC-EUR\n  gcalf-trade balances\n\nFor AI assistants, run the MCP server: gcalf-trade-mcp\n\n${NOTICE}`);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
