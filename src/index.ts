export { OkxClient, OkxError, SITES, GCALF_BUILDER_CODE, clientFromEnv, resolveBuilderCode, sign } from "./okx.js";
export type { Site, Credentials, ClientOptions, Ticker, Balance, SpotOrder } from "./okx.js";
export { assertSpotInstId, estimateNotional, assertWithinLimit, limitsFromEnv } from "./guards.js";

export const VERSION = "0.1.0";
export const NOTICE =
  "Not investment advice. Crypto-assets are volatile and you can lose all the money you put in. " +
  "Orders may carry gcalf's OKX builder code, which lets OKX pay gcalf part of the fee; it does not change what you pay. " +
  "Set GCALF_BUILDER_CODE=off to remove it.";
