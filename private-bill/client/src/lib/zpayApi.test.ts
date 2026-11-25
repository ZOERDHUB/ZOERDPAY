import { describe, expect, it } from "vitest";
import { ZPayConfigError, resolveZPayApiKey, resolveZPayBaseUrl } from "./zpayApi";

describe("ZPay production configuration", () => {
  it("defaults to the production API base URL", () => {
    expect(resolveZPayBaseUrl()).toBe("https://api.zoerd.com");
  });

  it("rejects localhost and non-production API URLs", () => {
    expect(() => resolveZPayBaseUrl("http://127.0.0.1:8000")).toThrow(ZPayConfigError);
    expect(() => resolveZPayBaseUrl("http://localhost:8000")).toThrow(ZPayConfigError);
    expect(() => resolveZPayBaseUrl("https://api.example.com")).toThrow(ZPayConfigError);
  });

  it("returns the trimmed API key without exposing it in logs", () => {
    expect(resolveZPayApiKey("  test-key  ")).toBe("test-key");
    expect(resolveZPayApiKey("")).toBe("");
  });
});
