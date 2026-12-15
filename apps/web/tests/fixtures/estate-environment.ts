import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const source = {
  name: "Synthetic QA listing provider",
  url: "https://example.com/estate-qa",
  license: "Synthetic test data",
  retrievedAt: "2026-12-03",
  updatedAt: "2026-12-03",
};
export function estateTestEnvironment() {
  const folder = mkdtempSync(join(tmpdir(), "sherpai-estate-e2e-"));
  process.once("exit", () => rmSync(folder, { recursive: true, force: true }));
  const snapshot = join(folder, "city.sqlite");
  const db = new DatabaseSync(snapshot);
  db.exec(`PRAGMA user_version=1; CREATE TABLE sources(id TEXT PRIMARY KEY,retrieved TEXT,updated TEXT,license TEXT);
  CREATE TABLE features(id INTEGER PRIMARY KEY,feed TEXT,object_id INTEGER,attributes TEXT,geometry TEXT,lookup TEXT,parcel_key TEXT);
  CREATE VIRTUAL TABLE bounds USING rtree(id,min_x,max_x,min_y,max_y);`);
  for (const key of [
    "address",
    "buildings",
    "parcels",
    "zoning",
    "flood",
    "historic",
    "landUse",
    "parks",
    "cycling",
  ]) {
    db.prepare("INSERT INTO sources VALUES(?,?,?,?)").run(
      key,
      "2026-12-03",
      "2026-12-03",
      "Synthetic test data",
    );
  }
  let row = 0;
  const add = (
    feed: string,
    id: number,
    attributes: Record<string, unknown>,
    geometry: { type: string; coordinates: unknown },
    bbox: number[],
    lookup = "",
    pin = "",
  ) => {
    row++;
    db.prepare("INSERT INTO features VALUES(?,?,?,?,?,?,?)").run(
      row,
      feed,
      id,
      JSON.stringify({ OBJECTID: id, ...attributes }),
      JSON.stringify(geometry),
      lookup,
      pin,
    );
    db.prepare("INSERT INTO bounds VALUES(?,?,?,?,?)").run(
      row,
      bbox[0],
      bbox[2],
      bbox[1],
      bbox[3],
    );
  };
  const box = ([w, s, e, n]: number[]) => ({
    type: "Polygon",
    coordinates: [
      [
        [w, s],
        [e, s],
        [e, n],
        [w, n],
        [w, s],
      ],
    ],
  });
  const rect = [-83.7455, 42.2806, -83.7445, 42.2814];
  for (const [i, street, x, pin, use, year] of [
    [101, "111 QA ARBOR ST", -83.7451, "090920315003", "Single Family", 1933],
    [102, "122 QA ARBOR ST", -83.7448, "090920315004", "Two Family", 1942],
  ] as const) {
    const lot = [x - 0.00009, 42.28085, x + 0.00009, 42.28114];
    const building = [x - 0.000045, 42.2809, x + 0.000045, 42.28109];
    add(
      "address",
      i,
      {
        SITUS_ADR: street,
        PackedPin: pin,
        LASTUPDATE: 1796256000000,
        OWNERNAME: "QA_PRIVATE_FIELD",
      },
      { type: "Point", coordinates: [x, 42.281] },
      [x, 42.281, x, 42.281],
      street,
      pin,
    );
    add(
      "parcels",
      i,
      {
        PIN: pin,
        LANDUSE: use,
        totalacres: 0.2,
        yearbuilt: year,
        residentialArea: 1500,
        OWNNAME1: "QA_PRIVATE_FIELD",
      },
      box(lot),
      lot,
      "",
      pin,
    );
    add(
      "buildings",
      i + 100,
      {
        ABG_BLD_HG: i === 101 ? 30 : null,
        Bldg_Name: i === 101 ? "QA Cedar House" : null,
        PackedPin: pin,
      },
      box(building),
      building,
      i === 101 ? "QA CEDAR HOUSE" : "",
      pin,
    );
  }
  // Separate from the map-area fixtures. Two public addresses share a
  // building, while a third sits on the same parcel outside its footprint.
  const pin = "090920315105";
  const apartment = [-83.7132, 42.2609, -83.7128, 42.2611];
  const parcel = [-83.7134, 42.2608, -83.7126, 42.2612];
  add(
    "parcels",
    105,
    { PIN: pin, LANDUSE: "Multiple Family" },
    box(parcel),
    parcel,
    "",
    pin,
  );
  add(
    "buildings",
    205,
    { ABG_BLD_HG: 40, PackedPin: pin },
    box(apartment),
    apartment,
    "",
    pin,
  );
  for (const [id, x] of [
    [105, -83.713],
    [106, -83.71305],
    [107, -83.7133],
  ]) {
    const address = id + " HILL TEST CT";
    add(
      "address",
      id,
      { SITUS_ADR: address, PackedPin: pin, OWNERNAME: "QA_PRIVATE_FIELD" },
      { type: "Point", coordinates: [x, 42.261] },
      [x, 42.261, x, 42.261],
      address,
      pin,
    );
  }
  const vacant = [-83.7457, 42.2812, -83.74555, 42.2814];
  add(
    "parcels",
    103,
    { PIN: "090920315005", LANDUSE: "Residential Vacant", totalacres: 0.12 },
    box(vacant),
    vacant,
  );
  add("zoning", 1, { ZONINGCLAS: "QA-R1" }, box(rect), rect);
  add(
    "flood",
    1,
    {},
    box([-83.74518, 42.28084, -83.74515, 42.28115]),
    [-83.74518, 42.28084, -83.74515, 42.28115],
  );
  add(
    "parks",
    1,
    { NAME: "QA Park" },
    box([-83.742, 42.2809, -83.7418, 42.2812]),
    [-83.742, 42.2809, -83.7418, 42.2812],
  );
  db.close();
  const contract = join(folder, "provider.json");
  writeFileSync(
    contract,
    JSON.stringify({
      schemaVersion: 1,
      listings: [
        {
          propertyId: "a-101",
          kind: "sale",
          status: "active",
          price: 420000,
          bedrooms: 3,
          bathrooms: 2,
          area: 1600,
          taxes: 4500,
          hoa: null,
          listedAt: "2026-11-23",
          source,
          authorized: true,
        },
        {
          propertyId: "a-102",
          kind: "sale",
          status: "active",
          price: 329000,
          area: 1400,
          listedAt: "2026-11-28",
          source,
          authorized: false,
        },
      ],
      transactions: [
        {
          id: "qa-sale-one",
          propertyId: "a-101",
          soldAt: "2026-03-15",
          price: 380000,
          source,
          authorized: true,
          kind: "closed-sale",
        },
        {
          id: "qa-sale-two",
          propertyId: "a-101",
          soldAt: "2026-05-10",
          price: 400000,
          source,
          authorized: true,
          kind: "closed-sale",
        },
        {
          id: "qa-sale-two",
          propertyId: "a-101",
          soldAt: "2026-05-10",
          price: 999999,
          source,
          authorized: true,
          kind: "closed-sale",
        },
        {
          id: "qa-sale-three",
          propertyId: "a-102",
          soldAt: "2026-05-11",
          price: 410000,
          source,
          authorized: false,
          kind: "closed-sale",
        },
      ],
      media: [
        {
          propertyId: "a-101",
          source,
          authorized: true,
          allowVisualization: true,
          videos: [
            {
              url: "https://example.com/untrusted.mp4",
              kind: "exterior",
              caption: "Rejected",
            },
          ],
          photos: [
            {
              url: "/real-estate-media/qa-concept.webp",
              caption: "QA staging",
              kind: "concept",
            },
            { url: "javascript:unsafe()", caption: "Rejected", kind: "photo" },
          ],
          floorPlan: "/real-estate-media/qa-plan.webp",
          units: [
            {
              id: "unit-two",
              name: "QA Unit 2",
              floorPlan: "/real-estate-media/qa-unit-plan.webp",
              rooms: [
                {
                  id: "living",
                  name: "QA unit living area",
                  image: "/real-estate-media/qa-unit-living.webp",
                  kind: "photo",
                },
              ],
            },
          ],
          rooms: [
            {
              id: "hall",
              name: "QA hall",
              kind: "photo",
              image: "/real-estate-media/qa-hall.webp",
              panorama: true,
              hotspots: [{ room: "study", yaw: 0, pitch: 0 }],
            },
            {
              id: "study",
              name: "QA study",
              kind: "photo",
              image: "/real-estate-media/qa-study.webp",
              panorama: false,
            },
          ],
        },
      ],
    }),
  );
  const enquiries = join(folder, "enquiries.sqlite");
  writeFileSync(enquiries, "");
  chmodSync(enquiries, 0o600);
  return {
    SHERPAI_REAL_ESTATE_CITY_SNAPSHOT: snapshot,
    SHERPAI_REAL_ESTATE_IMPORT: contract,
    SHERPAI_REAL_ESTATE_ENQUIRIES_DB: enquiries,
  };
}
