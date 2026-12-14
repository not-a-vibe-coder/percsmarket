/**
 * CoinGecko attribution, per brand.coingecko.com/resources/attribution-guide:
 * "Powered by CoinGecko API", linked, close to the data. Covers both market data
 * and on-chain (GeckoTerminal) data served through the CoinGecko API.
 */
export const CG_CREDIT_URL = "https://www.coingecko.com/en/api/?utm_source=percsmarket&utm_medium=referral";

export function CgCredit({ className = "" }: { className?: string }) {
  return (
    <p className={`text-[11px] text-white/45 ${className}`}>
      Powered by{" "}
      <a href={CG_CREDIT_URL} target="_blank" rel="noreferrer" className="font-semibold text-white/70 underline-offset-2 hover:text-white hover:underline">
        CoinGecko API
      </a>
    </p>
  );
}
