import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_URL}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/onboarding`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/markets`, changeFrequency: "hourly", priority: 0.9 },
    { url: `${SITE_URL}/parlay`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/vault`, changeFrequency: "weekly", priority: 0.5 },
    { url: `${SITE_URL}/create`, changeFrequency: "monthly", priority: 0.5 },
  ];
}
