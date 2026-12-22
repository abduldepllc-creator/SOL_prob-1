import { describe, expect, it } from "vitest";

import { hashPassword, verifyPassword } from "@/lib/security/password";
import { createSessionToken, verifySessionToken } from "@/lib/security/session-token";

import { TEST_SECRET } from "../../support/test-repositories";

describe("session tokens", () => {
  it("round-trips a valid token", () => {
    const token = createSessionToken("user-1", TEST_SECRET, 1000, 60);
    expect(verifySessionToken(token, TEST_SECRET, 1030)?.sub).toBe("user-1");
  });

  it("rejects expired, forged and malformed tokens", () => {
    const token = createSessionToken("user-1", TEST_SECRET, 1000, 60);
    expect(verifySessionToken(token, TEST_SECRET, 1061)).toBeNull();
    expect(verifySessionToken(token, "another-secret-with-at-least-32-chars!", 1030)).toBeNull();
    const [, sig] = token.split(".");
    const forged = `${Buffer.from(JSON.stringify({ sub: "admin", iat: 1000, exp: 9999 })).toString("base64url")}.${sig}`;
    expect(verifySessionToken(forged, TEST_SECRET, 1030)).toBeNull();
    expect(verifySessionToken("garbage", TEST_SECRET)).toBeNull();
    expect(verifySessionToken(undefined, TEST_SECRET)).toBeNull();
  });
});

describe("demo password hashing", () => {
  it("verifies the right password only", () => {
    const hash = hashPassword("bijliwise-demo");
    expect(verifyPassword("bijliwise-demo", hash)).toBe(true);
    expect(verifyPassword("wrong", hash)).toBe(false);
    expect(verifyPassword("bijliwise-demo", "not-a-hash")).toBe(false);
  });
});
