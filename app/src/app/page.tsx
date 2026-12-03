import { Grain } from "@/components/fx/Grain";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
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
        <div className="h-[100vh]" />
      </main>
      <Grain />
    </SmoothScroll>
  );
}
