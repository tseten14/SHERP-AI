import { describeRouteRecommendation } from "./route-explanation";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { fetchPointAlternatives, PROFILE_WEIGHTS } from "@/lib/av";
import type { Json } from "@/integrations/supabase/types";

const point = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]);
const profileId = z.enum(["balanced", "conservative", "data-rich", "low-complexity", "custom"]);
const weightKeys = [
  "time",
  "distance",
  "geometry",
  "confidence",
  "freshness",
  "conditions",
  "predictability",
] as const;
const weightsSchema = z.object(
  Object.fromEntries(weightKeys.map((key) => [key, z.number().min(0).max(100)])) as Record<
    (typeof weightKeys)[number],
    z.ZodNumber
  >,
);
const scenarioSchema = z.object({
  minConfidence: z.number().min(0).max(1),
  freshnessPenaltyHrs: z.number().min(0).max(720),
  hazardSeverity: z.number().min(0).max(3),
  closedSegmentIds: z.array(z.string().max(20)).max(30),
});

const cache = new Map<string, { at: number; value: unknown }>();
const TTL = 10 * 60 * 1000;
async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value as T;
  const value = await load();
  if (cache.size > 200) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: Date.now(), value });
  return value;
}
async function withRetry<T>(load: () => Promise<T>, attempts = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await load();
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 600 * (i + 1)));
    }
  }
  throw last;
}

export const searchPlaces = createServerFn({ method: "POST" })
  .inputValidator(z.object({ query: z.string().trim().min(3).max(200) }))
  .handler(async ({ data }) =>
    cached(`q:${data.query.toLowerCase()}`, async () => {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=6&q=${encodeURIComponent(data.query)}`,
        {
          headers: { "User-Agent": "Autonomy-Roadmate/1.0", "Accept-Language": "en" },
          signal: AbortSignal.timeout(12000),
        },
      );
      if (!response.ok) {
        console.error("Address search provider status", response.status);
        throw new Error("Address search is temporarily unavailable.");
      }
      const places = (await response.json()) as {
        display_name: string;
        lat: string;
        lon: string;
      }[];
      return places.map((place) => ({
        label: place.display_name,
        point: [Number(place.lat), Number(place.lon)] as [number, number],
      }));
    }),
  );

export const assessRoute = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      from: point,
      to: point,
      profile: profileId,
      weights: weightsSchema,
      scenario: scenarioSchema,
    }),
  )
  .handler(async ({ data }) => {
    try {
      return await cached(`r:${JSON.stringify(data)}`, () =>
        withRetry(() =>
          fetchPointAlternatives(
            data.from,
            data.to,
            JSON.stringify([data.from, data.to]),
            data.profile,
            data.weights,
            data.scenario,
          ),
        ),
      );
    } catch (error) {
      console.error("Routing assessment failed", error);
      throw new Error("Road routing is temporarily unavailable. Try again shortly.");
    }
  });

export const listWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [assessments, reports, profiles] = await Promise.all([
      context.supabase
        .from("assessments")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
      context.supabase
        .from("road_reports")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
      context.supabase
        .from("routing_profiles")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50),
    ]);
    const error = assessments.error ?? reports.error ?? profiles.error;
    if (error) throw new Error(error.message);
    return {
      assessments: assessments.data ?? [],
      reports: reports.data ?? [],
      profiles: profiles.data ?? [],
    };
  });

export const saveAssessment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({ title: z.string().min(1).max(200), snapshot: z.string().max(1500000) }),
  )
  .handler(async ({ data, context }) => {
    const snapshot = JSON.parse(data.snapshot) as Json;
    const { error } = await context.supabase
      .from("assessments")
      .insert({ user_id: context.userId, title: data.title, snapshot });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveRoutingProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ name: z.string().trim().min(1).max(80), weights: weightsSchema }))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("routing_profiles")
      .insert({ user_id: context.userId, name: data.name, weights: data.weights });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const submitReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      kind: z.enum([
        "Missing road data",
        "Construction",
        "Road closure",
        "Lane markings",
        "Other hazard",
      ]),
      detail: z.string().trim().min(5).max(1000),
      point,
    }),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("road_reports").insert({
      user_id: context.userId,
      kind: data.kind,
      detail: data.detail,
      latitude: data.point[0],
      longitude: data.point[1],
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteWorkspaceItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      table: z.enum(["assessments", "road_reports", "routing_profiles"]),
      id: z.string().uuid(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from(data.table)
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const getDefaultWeights = createServerFn({ method: "GET" }).handler(() => PROFILE_WEIGHTS);

const explanationSchema = z.object({
  profile: z.string().max(40),
  route: z.object({
    id: z.string().max(4),
    label: z.string().max(60),
    distanceKm: z.number(),
    etaMin: z.number(),
    modeledEtaMin: z.number().optional(),
    turns: z.number(),
    suitability: z.number(),
    breakdown: z.record(z.string(), z.number()),
    rationale: z.array(z.string().max(300)).max(6),
    tradeoffs: z.array(z.string().max(300)).max(6),
    flaggedSegments: z.number().int().min(0),
    hazards: z.number().int().min(0),
  }),
  stability: z.object({ stable: z.number(), trials: z.number() }),
  experimentation: z
    .object({
      winnerId: z.string().max(4),
      runnerUpId: z.string().max(4).nullable(),
      wins: z.number().int().min(0),
      trials: z.number().int().min(1),
      winRateCi: z.object({ lower: z.number(), upper: z.number() }),
      pValueVsEqual: z.number(),
      gapCi: z.object({
        point: z.number(),
        lower: z.number().nullable(),
        upper: z.number().nullable(),
      }),
    })
    .optional(),
});

/** Reproducible explanation derived only from the supplied computed scores. */
export const explainRoute = createServerFn({ method: "POST" })
  .inputValidator(explanationSchema)
  .handler(({ data }) => ({
    text: describeRouteRecommendation({
      profile: data.profile,
      route: data.route,
      stability: data.stability,
      ...(data.experimentation ? { experimentation: data.experimentation } : {}),
    }),
  }));
