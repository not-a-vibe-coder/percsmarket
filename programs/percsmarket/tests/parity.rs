//! SDK parity (BACKEND.md §15): 10k deterministic random inputs through every
//! mirrored math function. `PARITY_WRITE=1 cargo test --test parity` refreshes
//! packages/sdk/test/vectors.json; otherwise the test fails if the committed
//! file no longer matches what the Rust math produces. The TS side replays the
//! same file in packages/sdk/test/parity.test.ts.

use percsmarket::math::{amm, decay, haircut, margin, parlay};
use std::fmt::Write;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        self.0 >> 11
    }
    fn range(&mut self, lo: u64, hi: u64) -> u64 {
        lo + self.next() % (hi - lo + 1)
    }
}

const N: usize = 1_250; // × 8 functions = 10k cases

fn row(out: &mut String, cells: &[String]) {
    out.push('[');
    for (i, c) in cells.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        write!(out, "\"{c}\"").unwrap();
    }
    out.push_str("],");
}

fn section(out: &mut String, name: &str, body: String) {
    write!(out, "\"{name}\":[{}],", body.trim_end_matches(',')).unwrap();
}

fn generate() -> String {
    let mut r = Rng(0x9e3779b97f4a7c15);
    let mut out = String::from("{");
    let s = |x: u64| x.to_string();

    let mut b = String::new();
    for _ in 0..N {
        let (ry, rn) = (r.range(1_000, 1_000_000_000_000), r.range(1_000, 1_000_000_000_000));
        let yes = r.next() % 2;
        let x = r.range(2, 10_000_000_000);
        let fee = r.range(0, 300) as u16;
        let f = amm::buy(&amm::Pool { r_yes: ry, r_no: rn }, yes == 1, x, fee).unwrap();
        row(&mut b, &[s(ry), s(rn), s(yes), s(x), fee.to_string(), s(f.out), s(f.fee), s(f.pool.r_yes), s(f.pool.r_no)]);
    }
    section(&mut out, "amm_buy", b);

    let mut b = String::new();
    for _ in 0..N {
        let (ry, rn) = (r.range(1_000, 1_000_000_000_000), r.range(1_000, 1_000_000_000_000));
        let yes = r.next() % 2;
        let sh = r.range(1, 10_000_000_000);
        let fee = r.range(0, 300) as u16;
        let f = amm::sell(&amm::Pool { r_yes: ry, r_no: rn }, yes == 1, sh, fee).unwrap();
        row(&mut b, &[s(ry), s(rn), s(yes), s(sh), fee.to_string(), s(f.out), s(f.fee), s(f.pool.r_yes), s(f.pool.r_no)]);
    }
    section(&mut out, "amm_sell", b);

    let mut b = String::new();
    for _ in 0..N {
        let p = decay::DecayParams {
            l_max_bps: (r.range(1, 20) * 10_000) as u32,
            mm_base_bps: r.range(0, 500) as u16,
            tau_ramp: r.range(1, 400_000) as i64,
            tau_cut: r.range(0, 50_000) as i64,
        };
        let tau = r.range(0, 600_000) as i64 - 10_000;
        row(&mut b, &[
            (p.l_max_bps / 10_000).to_string(), p.mm_base_bps.to_string(), p.tau_ramp.to_string(), p.tau_cut.to_string(), tau.to_string(),
            s(decay::im_frac(tau, &p).unwrap()), s(decay::mm_frac(tau, &p).unwrap()), s(decay::leverage_cap(tau, &p).unwrap()),
        ]);
    }
    section(&mut out, "decay", b);

    let mut b = String::new();
    for _ in 0..N {
        let h = haircut::HaircutParams { h_base_bps: r.range(0, 3_000) as u16, h_vol_bps: r.range(0, 3_000) as u16, h_time_bps: r.range(0, 8_000) as u16, h_parlay_base_bps: 3_000 };
        let d = decay::DecayParams { l_max_bps: 100_000, mm_base_bps: 500, tau_ramp: r.range(1, 400_000) as i64, tau_cut: r.range(0, 50_000) as i64 };
        let p = r.range(0, 1_000_000);
        let tau = r.range(0, 600_000) as i64 - 10_000;
        row(&mut b, &[
            h.h_base_bps.to_string(), h.h_vol_bps.to_string(), h.h_time_bps.to_string(), d.tau_ramp.to_string(), d.tau_cut.to_string(), s(p), tau.to_string(),
            s(haircut::h_token(p, tau, &h, &d).unwrap()),
        ]);
    }
    section(&mut out, "h_token", b);

    let mut b = String::new();
    for _ in 0..N {
        let stake = r.range(1, 10_000_000_000);
        let edge = r.range(0, 1_000) as u16;
        let n = r.range(1, 5) as usize;
        let entries: Vec<u64> = (0..n).map(|_| r.range(50_000, 950_000)).collect();
        let cap = r.range(1, 10_000_000_000_000);
        let v = parlay::potential_payout(stake, &entries, edge, cap).unwrap();
        let e: Vec<String> = entries.iter().map(|x| x.to_string()).collect();
        row(&mut b, &[s(stake), edge.to_string(), s(cap), e.join(" "), s(v)]);
    }
    section(&mut out, "potential_payout", b);

    let mut b = String::new();
    for _ in 0..N {
        let stake = r.range(1, 10_000_000_000);
        let n = r.range(2, 5) as usize;
        let mut legs = vec![];
        let mut desc = vec![];
        for _ in 0..n {
            let entry = r.range(50_000, 950_000);
            let (v, d) = match r.next() % 8 {
                0 => (parlay::LegValue::Won, "won:0".to_string()),
                1 => (parlay::LegValue::Lost, "lost:0".to_string()),
                2 => (parlay::LegValue::Void, "void:0".to_string()),
                _ => { let p = r.range(0, 1_000_000); (parlay::LegValue::Open(p), format!("open:{p}")) }
            };
            legs.push((entry, v));
            desc.push(format!("{entry}:{d}"));
        }
        let v = parlay::cash_out_value(stake, &legs, 500, 200, 5_000_000_000).unwrap();
        row(&mut b, &[s(stake), desc.join(" "), s(v)]);
    }
    section(&mut out, "cash_out", b);

    let mut b = String::new();
    for _ in 0..N {
        let shares = r.range(1, 100_000_000_000);
        let mark = r.range(0, 1_000_000);
        let entry = r.range(1, 1_000_000);
        row(&mut b, &[
            s(shares), s(mark), s(entry),
            s(margin::notional(shares, mark).unwrap()), margin::pnl(shares, mark, entry).unwrap().to_string(), s(margin::shares_for(shares, entry).unwrap()),
        ]);
    }
    section(&mut out, "position", b);

    let mut b = String::new();
    for _ in 0..N {
        let rate = r.range(0, 50) as u16;
        let dt = r.range(0, 1_000_000) as i64;
        let (oy, on) = (r.range(0, 1_000_000_000_000), r.range(0, 1_000_000_000_000));
        let d = margin::borrow_index_delta(rate, dt, oy, on).unwrap();
        let n = r.range(0, 10_000_000_000);
        row(&mut b, &[rate.to_string(), dt.to_string(), s(oy), s(on), d.to_string(), s(n), s(margin::borrow_fee(n, d, 0).unwrap())]);
    }
    section(&mut out, "borrow", b);

    out.pop();
    out.push('}');
    out
}

#[test]
fn sdk_parity_vectors() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../packages/sdk/test/vectors.json");
    let fresh = generate();
    if std::env::var("PARITY_WRITE").is_ok() {
        std::fs::write(path, &fresh).unwrap();
        return;
    }
    let committed = std::fs::read_to_string(path).expect("run PARITY_WRITE=1 cargo test --test parity first");
    assert!(committed == fresh, "Rust math changed: regenerate vectors and make the TS SDK match");
}
