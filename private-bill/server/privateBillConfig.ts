/**
 * ZOERDPay integration contract.
 *
 * This file intentionally contains no credentials and no live provider calls.
 * Wire the supplied backend endpoints/services here when they are available.
 */

export const privateBillIntegration = {
  quote: {
    provider: process.env.PRIVATE_BILL_QUOTE_PROVIDER ?? "PLACEHOLDER_QUOTE_PROVIDER",
    endpoint: process.env.PRIVATE_BILL_QUOTE_ENDPOINT ?? "PLACEHOLDER_QUOTE_ENDPOINT",
  },
  zcash: {
    network: process.env.PRIVATE_BILL_ZCASH_NETWORK ?? "mainnet",
    nodeRpcEndpoint: process.env.PRIVATE_BILL_ZCASH_NODE_RPC_ENDPOINT ?? "PLACEHOLDER_ZCASH_NODE_RPC_ENDPOINT",
    indexerEndpoint: process.env.PRIVATE_BILL_ZCASH_INDEXER_ENDPOINT ?? "PLACEHOLDER_ZCASH_INDEXER_ENDPOINT",
    confirmationsRequired: Number(process.env.PRIVATE_BILL_ZCASH_CONFIRMATIONS ?? 2),
  },
  payout: {
    provider: process.env.PRIVATE_BILL_PAYOUT_PROVIDER ?? "PLACEHOLDER_PAYOUT_PROVIDER",
    endpoint: process.env.PRIVATE_BILL_PAYOUT_ENDPOINT ?? "PLACEHOLDER_PAYOUT_ENDPOINT",
  },
} as const;

export type PrivateBillEndpointConfig = typeof privateBillIntegration;

export const privateBillLifecycle = [
  "CREATED",
  "AWAITING_ZEC",
  "ZEC_DETECTED",
  "CONFIRMING",
  "ZEC_CONFIRMED",
  "PAYOUT_PROCESSING",
  "FIAT_SENT",
  "COMPLETED",
] as const;

export const privateBillExceptionalStates = [
  "UNDERPAID",
  "OVERPAID",
  "EXPIRED",
  "PAYOUT_FAILED",
  "CANCELLED",
] as const;
