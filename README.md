# gcalf trade tools

Let your AI assistant (or your own scripts) check prices and trade **spot** crypto on **your own OKX account**, from **your own computer**.

- **Local only.** Your API key stays in your environment on your machine. There is no gcalf server: nothing you do passes through us.
- **Spot only.** No futures, perpetuals, options, margin or leverage. Derivative pairs are refused before anything is sent.
- **You confirm every order.** The assistant previews an order first. The order is placed only with that preview's one-time confirmation, and the app asks you directly when it supports confirmation prompts.
- **Size limit.** Each order is capped (default 100 in the pair's quote currency, e.g. €100 on BTC-EUR).
- **Demo by default.** Orders go to OKX's simulated trading until you set `GCALF_LIVE=1`.

> **Risk warning.** Crypto-assets are highly volatile and largely unprotected. You can lose all the money you put in. This software is a tool, not investment advice; it never decides what to trade.

## How gcalf is paid (disclosure)

Orders placed with this software may carry **gcalf's OKX builder code** in the order's `tag` field. If OKX approves gcalf as a broker or builder, OKX pays gcalf part of the trading fee on tagged orders.

**This does not change the fee you pay.** To send orders without the code, set:

```
GCALF_BUILDER_CODE=off
```

The code is set in [`src/okx.ts`](src/okx.ts) (`GCALF_BUILDER_CODE`), so you can read exactly what is sent.

## Install

Requires Node.js 20 or newer.

```
npm install -g @gcalf/trade-tools
```

## Use with an AI assistant (MCP)

Add the server to your MCP-capable app (Claude Desktop, Claude Code, and others). Example config:

```json
{
  "mcpServers": {
    "gcalf-trade": {
      "command": "gcalf-trade-mcp",
      "env": {
        "OKX_SITE": "eea",
        "OKX_API_KEY": "…",
        "OKX_API_SECRET": "…",
        "OKX_API_PASSPHRASE": "…",
        "GCALF_MAX_ORDER": "100"
      }
    }
  }
}
```

**Tools:**
| Tool | What it does |
|---|---|
| `get_ticker` | best bid/ask, last price and 24h change for a spot pair (no key needed) |
| `get_balances` | your non-zero balances |
| `preview_spot_order` | checks an order against the rules and returns a summary and a one-time `confirmation_id` (nothing is sent) |
| `place_spot_order` | sends a previewed order after your approval |
| `get_order` / `cancel_order` | order status and cancellation |

## Command line

```
gcalf-trade ticker BTC-EUR
gcalf-trade balances
```

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `OKX_SITE` | `eea` | where your OKX account is registered: `eea` (OKX Europe), `global`, `us` |
| `OKX_API_KEY`, `OKX_API_SECRET`, `OKX_API_PASSPHRASE` | none | your OKX API key. Give it **read and trade** permission only, **never withdraw**. |
| `GCALF_LIVE` | off | `1` sends real orders; otherwise OKX demo trading |
| `GCALF_MAX_ORDER` | `100` | maximum value of one order, in the pair's quote currency |
| `GCALF_BUILDER_CODE` | gcalf's code | `off` removes it; any other value replaces it |

## Create an OKX API key safely

1. On OKX, go to **Profile → API keys → Create API key**.
2. Permissions: **Read** and **Trade** only. Do **not** enable Withdraw.
3. Restrict it to your own IP address if you can.
4. For demo trading, create the key under **Demo trading** instead.

## Library

```js
import { OkxClient } from "@gcalf/trade-tools";
const okx = new OkxClient({ site: "eea" });
console.log(await okx.ticker("BTC-EUR"));
```

## License

MIT. Not affiliated with OKX.
