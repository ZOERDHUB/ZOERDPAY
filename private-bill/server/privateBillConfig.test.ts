import { describe, expect, it } from "vitest";
import {
  privateBillExceptionalStates,
  privateBillIntegration,
  privateBillLifecycle,
} from "./privateBillConfig";

describe("ZOERDPay backend contract", () => {
  it("defines the complete happy-path lifecycle in order", () => {
    expect(privateBillLifecycle).toEqual([
      "CREATED",
      "AWAITING_ZEC",
      "ZEC_DETECTED",
      "CONFIRMING",
      "ZEC_CONFIRMED",
      "PAYOUT_PROCESSING",
      "FIAT_SENT",
      "COMPLETED",
    ]);
  });

  it("keeps exception states explicit", () => {
    expect(privateBillExceptionalStates).toEqual([
      "UNDERPAID",
      "OVERPAID",
      "EXPIRED",
      "PAYOUT_FAILED",
      "CANCELLED",
    ]);
  });

  it("does not require provider secrets to load in placeholder mode", () => {
    expect(privateBillIntegration.zcash.network).toBe("mainnet");
    expect(privateBillIntegration.quote.endpoint).toContain("PLACEHOLDER");
    expect(privateBillIntegration.payout.endpoint).toContain("PLACEHOLDER");
  });
});
