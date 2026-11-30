import { afterEach, describe, expect, it, vi } from "vitest";
import {
  calculateQuoteFromRate,
  createOrder,
  getQuote,
  resolvePrivateBillApiBaseUrl,
} from "./privateBillApi";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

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

describe("production API boundary", () => {
  it("requires HTTPS for production API URLs", () => {
    expect(resolvePrivateBillApiBaseUrl("https://api.example.test", true)).toBe("https://api.example.test");
    expect(() => resolvePrivateBillApiBaseUrl("http://api.example.test", true)).toThrow(/HTTPS/);
    expect(() => resolvePrivateBillApiBaseUrl("http://localhost:3000", true)).toThrow(/HTTPS/);
  });

  it("fails closed instead of creating a demo quote when production has no backend", async () => {
    vi.stubEnv("PROD", true);
    vi.stubEnv("DEV", false);
    vi.stubEnv("VITE_PRIVATE_BILL_API_BASE_URL", "");

    await expect(getQuote("NGN", 100)).rejects.toThrow(/API is not configured/);
    await expect(createOrder({
      quote: {
        currency: "NGN",
        fiatAmount: 100,
        zecAmount: 0.001,
        rate: 100_000,
        fee: 75,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        source: "live",
      },
      recipient: {
        country: "NG",
        bank: "Test Bank",
        accountNumber: "12345678",
        accountName: "Test User",
      },
    })).rejects.toThrow(/API is not configured/);
  });

  it("validates server quote currency and expiry before returning it", async () => {
    vi.stubEnv("PROD", true);
    vi.stubEnv("DEV", false);
    vi.stubEnv("VITE_PRIVATE_BILL_API_BASE_URL", "https://api.example.test");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      currency: "GHS",
      fiatAmount: "100.00",
      zecAmount: "0.00100000",
      rate: "100000.00000000",
      fee: "75.00",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      source: "backend",
      quoteToken: "signed-server-quote-token",
    }), { status: 200, headers: { "Content-Type": "application/json" } })));

    await expect(getQuote("NGN", 100)).rejects.toThrow(/invalid or expired quote/i);
  });
});
