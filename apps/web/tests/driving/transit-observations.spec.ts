import { expect, test } from "@playwright/test";
import { createMagicBusReader, parseMagicBus } from "../../src/lib/map/magic-bus";
import {
  observedBusPose,
  subscribeTransit,
  transitExpiryMs,
  transitPollMs,
} from "../../src/features/realworld/transit-observations";

const fetchedAt = Date.parse("2026-11-29T21:10:15Z");
const fix = {
  vid: "42",
  rt: "test",
  hdg: "350",
  spd: "10",
  tmstmp: "20261129 16:10:00",
  lon: "-83.73825",
  lat: "42.27695",
};
const payload = (vehicle: unknown[]) => ({ "bustime-response": { vehicle } });
const sample = () =>
  parseMagicBus(payload([fix]), ["test"], fetchedAt).vehicles[0];

test("BusTime fixes require authorized routes, Ann Arbor positions and fresh Detroit source times", () => {
  const result = parseMagicBus(
    payload([
      fix,
      { ...fix, tmstmp: "20261129 16:09:45" },
      { ...fix, tmstmp: "20261129 16:06:00" },
      { ...fix, vid: "44", rt: "other" },
      { ...fix, vid: "45", lon: "" },
      { ...fix, vid: "46", lat: "-5" },
      { ...fix, vid: "47", tmstmp: "20261129 16:12:00" },
      { ...fix, vid: "48", hdg: "", spd: null },
    ]),
    ["test"],
    fetchedAt,
  );
  expect(result.vehicles).toHaveLength(2);
  expect(result.staleCount).toBe(1);
  expect(result.vehicles[0]).toEqual({
    id: "um-bus-42",
    route: "test",
    position: [-83.73825, 42.27695],
    observedAt: fetchedAt - 15_000,
    heading: 350,
    speedMps: 4.4704,
  });
  expect(result.vehicles[1]).toMatchObject({ heading: null, speedMps: null });
  const seasonal = (stamp: string, utc: string) =>
    parseMagicBus(
      payload([{ ...fix, tmstmp: stamp }]),
      ["test"],
      Date.parse(utc),
    );
  expect(
    seasonal("20260629 16:10:00", "2026-06-29T20:10:01Z").vehicles,
  ).toHaveLength(1);
  expect(
    seasonal("20261101 01:10:00", "2026-11-01T06:10:01Z").vehicles,
  ).toHaveLength(0);
  expect(
    seasonal("20260308 02:10:00", "2026-03-08T07:10:01Z").vehicles,
  ).toHaveLength(0);
});

test("fleet reader stays offline when unconfigured, coalesces viewer requests and drops expired fixes from its cache", async () => {
  let count = 0,
    clock = fetchedAt + 70_000;
  const read = createMagicBusReader(
    "fixture",
    "test",
    async (input, options) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("https://mbus.ltp.umich.edu");
      expect(url.searchParams.get("rt")).toBe("test");
      expect(options?.redirect).toBe("error");
      count++;
      return Response.json(payload([fix]));
    },
    () => clock,
  );
  expect((await createMagicBusReader(undefined, "test")()).status).toBe(
    "unconfigured",
  );
  expect(
    (await createMagicBusReader("fixture", "a,b,c,d,e,f,g,h,i,j,k")()).status,
  ).toBe("unconfigured");
  expect(count).toBe(0);
  const [first, second] = await Promise.all([read(), read()]);
  expect(first).toEqual(second);
  expect(first.vehicles).toHaveLength(1);
  expect(JSON.stringify(first)).not.toContain("fixture");
  expect(count).toBe(1);
  clock += 6000;
  const aged = await read();
  expect(aged.vehicles).toEqual([]);
  expect(aged.staleCount).toBe(1);
  expect(count).toBe(1);
  clock += transitPollMs;
  await read();
  expect(count).toBe(2);
});

test("empty service, transport/auth failures and malformed responses stay distinguishable", async () => {
  expect(
    parseMagicBus(
      {
        "bustime-response": {
          error: [{ msg: "No data found for parameter(s)" }],
        },
      },
      ["test"],
      fetchedAt,
    ).vehicles,
  ).toEqual([]);
  for (const body of [
    {},
    { "bustime-response": {} },
    { "bustime-response": { error: [{ msg: "No API access key supplied" }] } },
  ]) {
    expect(() => parseMagicBus(body, ["test"], fetchedAt)).toThrow();
  }
  let count = 0;
  const read = createMagicBusReader(
    "fixture",
    "test",
    async () => {
      count++;
      return Response.json({}, { status: 429 });
    },
    () => fetchedAt,
  );
  await read();
  expect(await read()).toMatchObject({
    status: "unavailable",
    vehicles: [],
    fetchedAt: null,
  });
  expect(count).toBe(1);
});

test("poses interpolate short consecutive fixes with north wrap, hold final positions and expire", () => {
  const previous = sample();
  const current = {
    ...previous,
    heading: 10,
    position: [previous.position[0] + 0.0002, previous.position[1]] as [
      number,
      number,
    ],
    observedAt: previous.observedAt + transitPollMs,
  };
  const mid = observedBusPose(
    previous,
    current,
    current.observedAt + transitPollMs / 2,
  )!;
  expect(mid.position[0]).toBeCloseTo(previous.position[0] + 0.0001, 8);
  expect(mid.heading).toBe(0);
  expect(
    observedBusPose(previous, current, current.observedAt + 45_000)
      ?.position[0],
  ).toBeCloseTo(current.position[0], 8);
  expect(
    observedBusPose(
      previous,
      current,
      current.observedAt + transitExpiryMs + 1,
    ),
  ).toBeNull();
  expect(
    observedBusPose(
      { ...previous, route: "other" },
      current,
      current.observedAt,
    )?.position,
  ).toEqual(current.position);
  expect(
    observedBusPose(
      { ...previous, position: [-83.8, 42.27] },
      current,
      current.observedAt,
    )?.position,
  ).toEqual(current.position);
});

test("unsubscribing cancels an in-flight observation request without mutating the departed scene", async () => {
  const fetchOriginal = globalThis.fetch;
  const observedSignals: AbortSignal[] = [];
  let release!: (value: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    release = resolve;
  });
  globalThis.fetch = async (_url, init) => {
    observedSignals.push(init!.signal!);
    return pending;
  };
  try {
    let updates = 0;
    const stop = subscribeTransit(() => {
      updates++;
    });
    stop();
    expect(observedSignals[0].aborted).toBe(true);
    release(Response.json({ status: "available", vehicles: [] }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(updates).toBe(0);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("same-origin transit endpoint returns the provider state and no-cache fleet schema", async ({
  request,
}) => {
  const response = await request.get("/api/realworld/transit");
  expect([200, 503]).toContain(response.status());
  expect(response.headers()["cache-control"]).toContain("no-store");
  const body = await response.json();
  expect(Object.keys(body).sort()).toEqual(
    ["source", "status", "fetchedAt", "vehicles", "staleCount"].sort(),
  );
  expect(body.source).toBe("U-M Magic Bus");
  expect(["available", "unconfigured", "unavailable"]).toContain(body.status);
  if (body.status !== "available") {
    expect(body.vehicles).toEqual([]);
    expect(body.fetchedAt).toBeNull();
  }
});
