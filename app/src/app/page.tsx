import { Grain } from "@/components/fx/Grain";
import { Closing } from "@/components/landing/Closing";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { Manifesto } from "@/components/landing/Manifesto";
import { MarketsGrid } from "@/components/landing/MarketsGrid";
import { ParlayStory } from "@/components/landing/ParlayStory";
import { Intro } from "@/components/landing/Intro";
import { SiteNav } from "@/components/landing/SiteNav";
import { SmoothScroll } from "@/components/providers/SmoothScroll";
import { CoinStage } from "@/components/three/CoinStage";

export default function Home() {
  return (
    <SmoothScroll>
      <Intro />
      <CoinStage />
      <SiteNav />
      <main>
        <Hero />
        <HowItWorks />
        <MarketsGrid />
        <ParlayStory />
        <Manifesto />
        <Closing />
      </main>
      <Grain />
    </SmoothScroll>
  );
}
