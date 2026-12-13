import type { NextRequest } from "next/server";
import { admitApiRequest } from "@/lib/accounts.mjs";
import { GATE_COOKIE, parseGateSession } from "@/lib/site-gate.mjs";
import { sameMapOrigin } from "@/lib/map/origin";
import { database } from "@/lib/map/city-store";
import { groups, type CityClass } from "@/components/navigation/city-objects";
import { angleDelta, direction } from "@/components/navigation/drive-model";
import { distance, type Coord } from "@/components/navigation/routes";
import { readBoundedBody, requestMediaType } from "@/lib/request-body";

const token = process.env.MAP_MAPILLARY_TOKEN,
  detector = process.env.MAP_DETECT_URL;
const enabled = Boolean(
  token && detector && database && process.env.MAP_ENABLE_CV === "1",
);
const noCache = { "Cache-Control": "no-store" };
type Image = {
  id: string;
  computed_geometry?: { coordinates: Coord };
  computed_compass_angle?: number;
  compass_angle?: number;
  thumb_1024_url?: string;
  camera_parameters?: number[];
  camera_type?: string;
  sequence?: string;
  creator?: { username?: string };
};
type Box = {
  at: Coord;
  class: CityClass;
  subclass: string;
  box: [number, number, number, number];
  confidence: number;
};
const allowedMedia = (source: string) => {
  const url = URL.parse(source);
  return (
    url?.protocol === "https:" &&
    !url.username &&
    !url.password &&
    (!url.port || url.port === "443") &&
    [".fbcdn.net", ".fbsbx.com"].some((suffix) => url.hostname.endsWith(suffix))
  );
};
const finitePair = (value: unknown): value is Coord =>
  Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
export function GET() {
  return Response.json({ enabled }, { headers: noCache });
}

export async function POST(request: NextRequest) {
  if (!enabled || !database || !token || !detector)
    return Response.json(
      { error: "Imagery CV is unavailable." },
      { status: 503 },
    );
  if (!sameMapOrigin(request)) return new Response(null, { status: 403 });
  if (requestMediaType(request) !== "application/json")
    return new Response(null, { status: 415 });
  try {
    const body = await readBoundedBody(request, 1000);
    if (!body) return new Response(null, { status: 413 });
    const { at, heading } = JSON.parse(new TextDecoder().decode(body)) as {
      at: unknown;
      heading: unknown;
    };
    if (
      !finitePair(at) ||
      at[0] < -83.95 ||
      at[0] > -83.5 ||
      at[1] < 42.1 ||
      at[1] > 42.45 ||
      typeof heading !== "number" ||
      !Number.isFinite(heading)
    )
      return new Response(null, { status: 400 });
    const session = await parseGateSession(
      request.cookies.get(GATE_COOKIE)?.value,
    );
    if (!session)
      return Response.json(
        { error: "Sign in to verify imagery." },
        { status: 401, headers: noCache },
      );
    if (!(await admitApiRequest("city-cv", session.username)))
      return Response.json(
        { error: "Imagery verification will resume in a minute." },
        { status: 429, headers: { ...noCache, "Retry-After": "60" } },
      );
    const signal = AbortSignal.any([
      request.signal,
      AbortSignal.timeout(18000),
    ]);
    const box = [
      at[0] - 0.00065,
      at[1] - 0.00045,
      at[0] + 0.00065,
      at[1] + 0.00045,
    ].join(",");
    const params = new URLSearchParams({
      bbox: box,
      limit: "40",
      fields:
        "id,computed_geometry,computed_compass_angle,compass_angle,thumb_1024_url,camera_parameters,camera_type,sequence,creator",
    });
    const photos = await fetch("https://graph.mapillary.com/images?" + params, {
      headers: { Authorization: "OAuth " + token },
      signal,
      redirect: "error",
    });
    if (!photos.ok) throw Error("Mapillary imagery lookup failed.");
    const candidates = ((await photos.json()).data as Image[])
      .flatMap((image) => {
        const coords = image.computed_geometry?.coordinates,
          azimuth = image.computed_compass_angle ?? image.compass_angle;
        if (
          !/^[0-9]+$/.test(image.id) ||
          !finitePair(coords) ||
          !image.thumb_1024_url ||
          !allowedMedia(image.thumb_1024_url) ||
          typeof azimuth !== "number" ||
          Math.abs(angleDelta(heading, azimuth)) > 55
        )
          return [];
        return [{ ...image, coords, azimuth, gap: distance(at, coords) }];
      })
      .sort((a, b) => a.gap - b.gap);
    const image = candidates[0];
    if (!image)
      return Response.json(
        { status: "No forward-facing imagery near this sample." },
        { headers: noCache },
      );
    // The detector performs pixel inference and georegistration using its calibrated imagery pipeline.
    const detection = await fetch(detector, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.MAP_DETECT_TOKEN
          ? { Authorization: "Bearer " + process.env.MAP_DETECT_TOKEN }
          : {}),
      },
      body: JSON.stringify({
        imageId: image.id,
        imageUrl: image.thumb_1024_url,
        at: image.coords,
        heading: image.azimuth,
        cameraType: image.camera_type,
        cameraParameters: image.camera_parameters,
        sequence: image.sequence,
      }),
      signal,
      redirect: "error",
    });
    if (!detection.ok) throw Error("The CV detector failed.");
    const { detections, coverage, horizontalFov } =
      (await detection.json()) as {
        detections: Box[];
        coverage?: string[];
        horizontalFov?: number;
      };
    if (!Array.isArray(detections) || detections.length > 100)
      throw Error("Unexpected CV output.");
    const valid = detections.flatMap((item, index) => {
      if (
        !groups.includes(item.class) ||
        typeof item.subclass !== "string" ||
        !/^[a-z0-9_-]{1,64}$/i.test(item.subclass) ||
        !Array.isArray(item.box) ||
        item.box.length !== 4 ||
        item.box.some((v) => !Number.isFinite(v) || v < 0 || v > 1) ||
        item.box[2] <= item.box[0] ||
        item.box[3] <= item.box[1] ||
        !Number.isFinite(item.confidence) ||
        item.confidence < 0 ||
        item.confidence > 1
      )
        return [];
      return [{ ...item, index }];
    });
    const resolved = await database.begin(async (sql) => {
      const results = [];
      const seen = new Set<string>();
      for (const item of valid) {
        if (!finitePair(item.at) || distance(item.at, image.coords) > 100) {
          results.push({
            ...item,
            id: "box/" + image.id + "/" + item.index,
            result: "image_only",
          });
          continue;
        }
        const point = `POINT(${item.at[0]} ${item.at[1]})`;
        const [match] = await sql<{ id: string; source: string }[]>`
          SELECT id,source FROM map_objects WHERE class=${item.class} AND subclass=${item.subclass}
            AND ST_DWithin(geom::geography,ST_GeogFromText(${point}),5)
          ORDER BY geom <-> ST_GeomFromText(${point},4326) LIMIT 1`;
        const id = match?.id ?? `cv/${image.id}/${item.index}`;
        const result =
          match && match.source !== "cv"
            ? "confirmed_in_imagery"
            : "needs_review";
        seen.add(id);
        if (!match) {
          const sourceId = `${image.id}/${item.index}`;
          const refs = [{ source: "cv", source_id: sourceId }];
          const props = {
            id,
            source: "cv",
            source_id: sourceId,
            class: item.class,
            subclass: item.subclass,
            source_refs: JSON.stringify(refs),
            confidence: item.confidence,
            verified: false,
          };
          await sql`INSERT INTO map_objects (id,source,source_id,class,subclass,source_refs,geom,properties,confidence,verified)
            VALUES(${id},'cv',${sourceId},${item.class},${item.subclass},${sql.json(refs)},ST_GeomFromText(${point},4326),${sql.json(props)},${item.confidence},false)
            ON CONFLICT (id) DO NOTHING`;
        }
        await sql`INSERT INTO cv_observations(image_id,detector_index,object_id,result,confidence)
          VALUES(${image.id},${item.index},${id},${result},${item.confidence}) ON CONFLICT DO NOTHING`;
        results.push({ ...item, id, result });
      }
      const checks = [];
      if (
        Array.isArray(coverage) &&
        coverage.length > 0 &&
        coverage.length <= 50 &&
        typeof horizontalFov === "number" &&
        horizontalFov > 0 &&
        horizontalFov < 180
      ) {
        const supported = coverage.filter(
          (v) => typeof v === "string" && v.length <= 64,
        );
        const nearby = await sql<
          { id: string; subclass: string; lon: number; lat: number }[]
        >`
          SELECT id,subclass,ST_X(geom) AS lon,ST_Y(geom) AS lat FROM map_objects
          WHERE GeometryType(geom)='POINT' AND source<>'cv' AND subclass=ANY(${supported})
            AND ST_DWithin(geom::geography,ST_SetSRID(ST_MakePoint(${image.coords[0]},${image.coords[1]}),4326)::geography,40)`;
        for (const obj of nearby) {
          if (
            Math.abs(
              angleDelta(
                image.azimuth,
                direction(image.coords, [obj.lon, obj.lat]),
              ),
            ) >
            horizontalFov / 2
          )
            continue;
          if (
            !seen.has(obj.id) &&
            results.some(
              (r) => r.subclass === obj.subclass && r.result === "image_only",
            )
          )
            continue;
          const result = seen.has(obj.id) ? "confirmed" : "not_seen";
          await sql`INSERT INTO cv_image_checks(image_id,object_id,result) VALUES(${image.id},${obj.id},${result})
            ON CONFLICT(image_id,object_id) DO UPDATE SET result=CASE WHEN cv_image_checks.result='confirmed' THEN 'confirmed' ELSE excluded.result END`;
          checks.push({ id: obj.id, subclass: obj.subclass, result });
        }
      }
      return { detections: results, checks };
    });
    return Response.json(
      {
        status: "Image checked",
        imageId: image.id,
        imageUrl: image.thumb_1024_url,
        creator: image.creator?.username,
        ...resolved,
      },
      { headers: noCache },
    );
  } catch {
    return Response.json(
      {
        error:
          "Imagery verification failed. Check coverage and detector configuration.",
      },
      { status: 502, headers: noCache },
    );
  }
}
