/**
 * SDK parity (BACKEND.md §15): replays the 10k cases the Rust math wrote to
 * vectors.json (programs/percsmarket/tests/parity.rs) through the TS mirror.
 */
import { describe, expect, test } from "bun:test";
import vectors from "./vectors.json";
import { buy, sell } from "../src/math/amm";
import { imFrac, leverageCap, mmFrac } from "../src/math/decay";
import { hToken } from "../src/math/haircut";
import { borrowFee, borrowIndexDelta, notional, pnl, sharesFor } from "../src/math/margin";
import { cashOutValue, potentialPayout, type LegInput, type LegState } from "../src/math/parlay";
import { DEFAULT_PARAMS } from "../src/math/params";

const V = vectors as Record<string, string[][]>;
const B = (x: string) => BigInt(x);
const side = (s: string) => (s === "1" ? "yes" : "no") as const;

describe("SDK ↔ Rust parity", () => {
  test("has 10k cases", () => {
    expect(Object.values(V).reduce((n, rows) => n + rows.length, 0)).toBe(10_000);
  });

  test("amm buy", () => {
    for (const [ry, rn, y, x, fee, out, f, ay, an] of V.amm_buy!) {
      const r = buy({ rYes: B(ry!), rNo: B(rn!) }, side(y!), B(x!), B(fee!));
      expect([r.out, r.fee, r.pool.rYes, r.pool.rNo]).toEqual([B(out!), B(f!), B(ay!), B(an!)]);
    }
  });

  test("amm sell", () => {
    for (const [ry, rn, y, sh, fee, out, f, ay, an] of V.amm_sell!) {
      const r = sell({ rYes: B(ry!), rNo: B(rn!) }, side(y!), B(sh!), B(fee!));
      expect([r.out, r.fee, r.pool.rYes, r.pool.rNo]).toEqual([B(out!), B(f!), B(ay!), B(an!)]);
    }
  });

  test("decay", () => {
    for (const [lMax, mm, ramp, cut, tau, im, mmf, cap] of V.decay!) {
      const p = { lMax: B(lMax!), mmBaseBps: B(mm!), tauRamp: B(ramp!), tauCut: B(cut!) };
      expect([imFrac(B(tau!), p), mmFrac(B(tau!), p), leverageCap(B(tau!), p)]).toEqual([B(im!), B(mmf!), B(cap!)]);
    }
  });

  test("token haircut", () => {
    for (const [base, vol, time, ramp, cut, p, tau, h] of V.h_token!) {
      const hp = { hBaseBps: B(base!), hVolBps: B(vol!), hTimeBps: B(time!), hParlayBaseBps: 3_000n };
      expect(hToken(B(p!), B(tau!), hp, { tauRamp: B(ramp!), tauCut: B(cut!) })).toBe(B(h!));
    }
  });

  test("potential payout", () => {
    for (const [stake, edge, cap, entries, v] of V.potential_payout!) {
      const e = entries!.split(" ").map(B);
      expect(potentialPayout(B(stake!), e, { parlayEdgeBps: B(edge!), maxPayoutPerTicket: B(cap!) })).toBe(B(v!));
    }
  });

  test("cash-out value", () => {
    const p = { ...DEFAULT_PARAMS, parlayEdgeBps: 500n, cashoutSpreadBps: 200n, maxPayoutPerTicket: 5_000_000_000n };
    for (const [stake, desc, v] of V.cash_out!) {
      const legs: LegInput[] = desc!.split(" ").map((d, i) => {
        const [entry, state, mark] = d.split(":");
        return { market: String(i), side: "yes", entry: B(entry!), state: state as LegState, mark: B(mark!) };
      });
      expect(cashOutValue(B(stake!), legs, p)).toBe(B(v!));
    }
  });

  test("position math", () => {
    for (const [shares, mark, entry, n, p, sf] of V.position!) {
      expect([notional(B(shares!), B(mark!)), pnl(B(shares!), B(mark!), B(entry!)), sharesFor(B(shares!), B(entry!))]).toEqual([B(n!), B(p!), B(sf!)]);
    }
  });

  test("borrow index and fee", () => {
    for (const [rate, dt, oy, on, d, n, fee] of V.borrow!) {
      expect(borrowIndexDelta(B(rate!), B(dt!), B(oy!), B(on!))).toBe(B(d!));
      expect(borrowFee(B(n!), B(d!), 0n)).toBe(B(fee!));
    }
  });
});
