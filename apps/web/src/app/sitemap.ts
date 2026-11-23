import type { MetadataRoute } from "next";
import { publishedProjects } from "@sherpai/content";
import { insights } from "@/lib/insights";
import { indexable, siteOrigin } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  if (!indexable) return [];
  return [
    "/",
    "/map",
    "/work",
    "/capabilities",
    "/approach",
    "/about",
    "/contact",
    "/privacy",
    "/accessibility",
    "/audiences/development",
    "/audiences/mapping",
    "/audiences/government",
    "/insights",
    ...publishedProjects.map(({ slug }) => `/work/${slug}`),
    ...insights.map(({ slug }) => `/insights/${slug}`),
  ].map((path) => ({ url: `${siteOrigin}${path}` }));
}
