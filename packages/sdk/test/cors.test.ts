import { describe, expect, test } from "bun:test";
import { originMatcher, parseOrigins } from "../src/cors";

describe("cors origins", () => {
  const allow = originMatcher(parseOrigins("http://localhost:3000, https://percsmarket.vercel.app/, https://percsmarket-*.vercel.app"));
  test("exact and wildcard matches", () => {
    expect(allow("http://localhost:3000")).toBe("http://localhost:3000");
    expect(allow("https://percsmarket.vercel.app")).toBe("https://percsmarket.vercel.app");
    expect(allow("https://percsmarket-git-main-team.vercel.app")).toBe("https://percsmarket-git-main-team.vercel.app");
  });
  test("rejects lookalikes", () => {
    expect(allow("https://evil.vercel.app")).toBeNull();
    expect(allow("https://percsmarket-x.evil.vercel.app")).toBeNull();
    expect(allow("https://percsmarket.vercel.app.evil.com")).toBeNull();
    expect(allow("http://percsmarket.vercel.app")).toBeNull();
    expect(allow("")).toBeNull();
  });
  test("defaults to localhost", () => expect(parseOrigins(undefined)).toEqual(["http://localhost:3000"]));
});
