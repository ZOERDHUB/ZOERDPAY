import { describe, expect, it } from "vitest";
import { calculateQuoteFromRate } from "./privateBillApi";

describe("live ZEC quote calculation", () => {
  it("keeps the initial zero amount at zero ZEC with no fee", () => {
    const quote = calculateQuoteFromRate("NGN", 0, 1_900_000);
    expect(quote.fee).toBe(0);
    expect(quote.zecAmount).toBe(0);
  });

  it("converts a fiat amount using the supplied live market rate", () => {
    const quote = calculateQuoteFromRate("GHS", 100, 16_800);
    expect(quote.rate).toBe(16_800);
    expect(quote.zecAmount).toBeCloseTo(0.00603, 5);
    expect(quote.source).toBe("live");
  });
});
