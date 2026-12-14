import { Grain } from "@/components/fx/Grain";
import { Closing } from "@/components/landing/Closing";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { Manifesto } from "@/components/landing/Manifesto";
import { MarketsGrid } from "@/components/landing/MarketsGrid";
import { ParlayStory } from "@/components/landing/ParlayStory";
import { Intro } from "@/components/landing/Intro";
import { LongTail } from "@/components/landing/LongTail";
import { SiteNav } from "@/components/landing/SiteNav";
import { SmoothScroll } from "@/components/providers/SmoothScroll";
import { CoinStage } from "@/components/three/CoinStage";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";

const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", "@id": `${SITE_URL}/#website`, url: `${SITE_URL}/`, name: SITE_NAME, description: SITE_DESCRIPTION, inLanguage: "en" },
    { "@type": "Organization", "@id": `${SITE_URL}/#org`, url: `${SITE_URL}/`, name: SITE_NAME, logo: `${SITE_URL}/apple-icon` },
  ],
};

export default function Home() {
  return (
    <SmoothScroll>
      <Intro />
      <CoinStage />
      <SiteNav />
      <main>
        <h1 className="sr-only">Percsmarket: launch and trade leveraged prediction markets on Solana</h1>
        <Hero />
        <HowItWorks />
        <MarketsGrid />
        <LongTail />
        <ParlayStory />
        <Manifesto />
        <Closing />
      </main>
      <Grain />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, "\\u003c") }} />
    </SmoothScroll>
  );
}
