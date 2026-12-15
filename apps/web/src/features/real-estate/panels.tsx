"use client";
import Image from "next/image";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  currency,
  estatePath,
  number,
  propertyTitle,
  type Detail,
  type MarketHistory,
  type Nearby,
  type Property,
  type Source,
} from "./model";
import { inputs } from "./visualization";
import { displayArea } from "./filters";
const Studio = dynamic(() => import("./studio"), {
  ssr: false,
  loading: () => <p role="status">Opening studio…</p>,
});
const Panorama = dynamic(() => import("./panorama"), {
  ssr: false,
  loading: () => <p role="status">Opening panorama…</p>,
});
export const show = (value: number | null | undefined, unit = "") =>
  value == null ? "Unavailable" : number(value) + unit;
const cost = (value: number | null | undefined) =>
  value == null ? "Unavailable" : currency(value);
const date = (value: string | null | undefined) =>
  value ? value.slice(0, 10) : "Date unavailable";
export function SourceLink({ item }: { item: Source }) {
  return (
    <a className="re-source" href={item.url} target="_blank" rel="noreferrer">
      {item.name}
      <small>
        {item.verification} · Updated {date(item.updatedAt)} · Retrieved{" "}
        {date(item.retrievedAt)}
      </small>
    </a>
  );
}
export function PropertyCard({
  item,
  selected,
  saved,
  compared,
  onPick,
  onSave,
  onCompare,
}: {
  item: Property;
  selected: boolean;
  saved: boolean;
  compared: boolean;
  onPick: () => void;
  onSave: () => void;
  onCompare: () => void;
}) {
  return (
    <article className={`re-record${selected ? " is-selected" : ""}`}>
      <button
        type="button"
        className="re-open-record"
        aria-current={selected ? "true" : undefined}
        onClick={onPick}
      >
        <span>
          {item.listing
            ? `${item.listing.kind === "rent" ? "Rental" : "Sale"} · ${item.listing.status}`
            : item.tourAddressCount
              ? "3D walkthrough"
              : "Public property record"}
        </span>
        <strong>{propertyTitle(item)}</strong>
        {item.name && item.address && <em>{item.name}</em>}
        <small>
          {[
            item.category,
            item.year,
            item.tourAddressCount && item.tourAddressCount > 1
              ? `${item.tourAddressCount} mapped addresses`
              : displayArea(item) && `${number(displayArea(item)!)} sq ft`,
          ]
            .filter(Boolean)
            .join(" · ") || "City GIS record"}
        </small>
        {item.listing?.price != null && (
          <b>
            {currency(item.listing.price)}
            {item.listing.kind === "rent" ? " / mo" : ""}
          </b>
        )}
      </button>
      <div className="re-record-tools">
        <button
          type="button"
          aria-label={`${saved ? "Remove saved" : "Save"} ${propertyTitle(item)}`}
          aria-pressed={saved}
          onClick={onSave}
        >
          {saved ? "★" : "☆"}
        </button>
        <button
          type="button"
          aria-label={`${compared ? "Remove from comparison" : "Compare"} ${propertyTitle(item)}`}
          aria-pressed={compared}
          onClick={onCompare}
        >
          {compared ? "−" : "+"}
        </button>
      </div>
    </article>
  );
}
function FootprintPreview({ detail }: { detail: Detail }) {
  const [failed, setFailed] = useState(false);
  const shapes = [detail.parcel, ...detail.buildings].flatMap((shape, i) => {
    if (!shape) return [];
    return (
      shape.geometry.type === "Polygon"
        ? [shape.geometry.coordinates]
        : shape.geometry.coordinates
    ).map((rings) => ({ rings, parcel: i === 0 }));
  });
  if (!shapes.length) return null;
  const [, lat] = detail.property.coordinate;
  const aspect = Math.cos((lat * Math.PI) / 180);
  let west = Infinity,
    east = -Infinity,
    south = Infinity,
    north = -Infinity;
  for (const { rings, parcel } of shapes) {
    // A campus or condo parcel can span several blocks. Keep the actual
    // building visible even when its parcel is much larger than the site.
    if (parcel && detail.buildings.length) continue;
    for (const [x, y] of rings[0]) {
      west = Math.min(west, x);
      east = Math.max(east, x);
      south = Math.min(south, y);
      north = Math.max(north, y);
    }
  }
  const scale = Math.min(
    294 / Math.max((east - west) * aspect, 0.00029),
    118 / Math.max(north - south, 0.00021),
  );
  const x = (v: number) => 220 + (v - (east + west) / 2) * aspect * scale;
  const y = (v: number) => 100 - (v - (south + north) / 2) * scale;
  const photo = failed
    ? null
    : [
        {
          url: "/realworld/capture/naip-2024.webp",
          w: -83.753,
          s: 42.272,
          e: -83.733,
          n: 42.285,
        },
        {
          url: "/realworld/ann-arbor-naip-2024.webp",
          w: -83.767,
          s: 42.26,
          e: -83.721,
          n: 42.294,
        },
      ].find(
        ({ w, s, e, n }) =>
          x(w) <= 0 && x(e) >= 440 && y(n) <= 0 && y(s) >= 200,
      );
  return (
    <figure className="re-footprint-preview">
      <svg
        viewBox="0 0 440 200"
        role="img"
        aria-label="Mapped building and parcel outlines"
      >
        {photo && (
          <image
            href={photo.url}
            x={x(photo.w)}
            y={y(photo.n)}
            width={x(photo.e) - x(photo.w)}
            height={y(photo.s) - y(photo.n)}
            preserveAspectRatio="none"
            onError={() => setFailed(true)}
          />
        )}
        {shapes.map(({ rings, parcel }, i) => (
          <path
            key={i}
            d={rings
              .map(
                (r) =>
                  "M" + r.map(([a, b]) => x(a) + " " + y(b)).join("L") + "Z",
              )
              .join(" ")}
            fillRule="evenodd"
            fill={photo ? "none" : parcel ? "#f3ddaa" : "#95b5a1"}
            stroke={
              photo
                ? parcel
                  ? "#ffdf81"
                  : "#a8fff4"
                : parcel
                  ? "#a65d20"
                  : "#31594d"
            }
            strokeWidth="2"
            strokeDasharray={parcel ? "6 4" : undefined}
          />
        ))}
      </svg>
      <figcaption>
        {photo ? "USDA NAIP 2024 with city outlines" : "Mapped outlines"}
      </figcaption>
    </figure>
  );
}

function MediaPanel({
  detail,
  onEnter,
}: {
  detail: Detail;
  onEnter: () => void;
}) {
  const gallery = useRef<HTMLDialogElement>(null);
  const media = detail.media;
  const [roomId, setRoom] = useState<string | null>(null),
    [unitId, setUnit] = useState(""),
    [photo, setPhoto] = useState(0),
    [plan, setPlan] = useState(false);
  if (!media)
    return (
      <section className="re-empty">
        {detail.buildings.length > 0 &&
          detail.property.category !== "Vacant land" && (
            <>
              <h3>Simulated walkthrough</h3>
              <p>
                The city outline sets the exterior walls. Room divisions,
                finishes and furniture are estimates.
              </p>
              <button type="button" className="re-primary" onClick={onEnter}>
                Walk inside
              </button>
            </>
          )}
        <FootprintPreview detail={detail} />
        <p>
          Authorized property photos, floor plans and interior tours are
          unavailable for this record.
        </p>
      </section>
    );
  const tour =
    media.units.find((unit) => unit.id === unitId) ??
    (media.rooms.length || media.floorPlan ? media : (media.units[0] ?? media));
  const room = tour.rooms.find((r) => r.id === roomId) ?? tour.rooms[0];
  const current = media.photos[Math.min(photo, media.photos.length - 1)];
  const advance = (delta: number) =>
    setPhoto(
      (index) => (index + media.photos.length + delta) % media.photos.length,
    );
  const caption =
    current &&
    (current.kind === "concept"
      ? "AI-generated concept · "
      : "Authorized photograph · ") + current.caption;
  const controls = media.photos.length > 1 && (
    <div className="re-chip-row">
      <button
        type="button"
        aria-label="Previous photograph"
        onClick={() => advance(-1)}
      >
        ←
      </button>
      <span aria-live="polite">
        {photo + 1} / {media.photos.length}
      </span>
      <button
        type="button"
        aria-label="Next photograph"
        onClick={() => advance(1)}
      >
        →
      </button>
    </div>
  );
  return (
    <div className="re-media">
      {detail.buildings.length > 0 &&
        detail.property.category !== "Vacant land" && (
          <button className="re-primary" type="button" onClick={onEnter}>
            Walk inside the 3D simulation
          </button>
        )}
      {media.units.length > 0 && (
        <label>
          Available tours
          <select
            value={"id" in tour ? tour.id : ""}
            onChange={(event) => {
              setUnit(event.target.value);
              setRoom(null);
              setPlan(false);
            }}
          >
            {(media.rooms.length > 0 || media.floorPlan) && (
              <option value="">Property tour</option>
            )}
            {media.units.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.name}
                {unit.floor ? " · Floor " + unit.floor : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {room && (
        <section>
          <h3>Interior tour</h3>
          <div className="re-chip-row">
            {tour.rooms.map((r) => (
              <button
                type="button"
                key={r.id}
                aria-pressed={r.id === room.id}
                onClick={() => setRoom(r.id)}
              >
                {r.name}
              </button>
            ))}
          </div>
          {room.panorama ? (
            <Panorama
              key={JSON.stringify([unitId, room.id])}
              room={room}
              names={Object.fromEntries(tour.rooms.map((r) => [r.id, r.name]))}
              onRoom={setRoom}
            />
          ) : (
            <Image
              unoptimized
              width="500"
              height="300"
              loading="lazy"
              src={room.image}
              alt={room.name}
            />
          )}
          <p>{room.description}</p>
        </section>
      )}
      {media.videos?.map((video) => (
        <figure key={video.url}>
          <video
            controls
            playsInline
            preload="none"
            aria-label={video.caption}
            src={video.url}
          />
          <figcaption>
            Authorized {video.kind} video · {video.caption}
          </figcaption>
        </figure>
      ))}
      {current && (
        <section>
          <h3>Photo gallery</h3>
          <figure>
            <button
              type="button"
              className="re-cover"
              onClick={() => gallery.current?.showModal()}
            >
              <Image
                unoptimized
                width="500"
                height="300"
                loading="lazy"
                src={current.url}
                alt={current.caption}
              />
              <span>Expand photo</span>
            </button>
            <figcaption>{caption}</figcaption>
          </figure>
          {controls}
          <dialog
            aria-label="Expanded gallery"
            ref={gallery}
            className="re-lightbox"
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft") advance(-1);
              if (event.key === "ArrowRight") advance(1);
            }}
          >
            <button type="button" onClick={() => gallery.current?.close()}>
              Close gallery
            </button>
            <Image
              unoptimized
              width={1440}
              height={900}
              src={current.url}
              alt={current.caption}
            />
            <p>{caption}</p>
            {controls}
            <SourceLink item={media.source} />
          </dialog>
        </section>
      )}
      {tour.floorPlan && (
        <section>
          <button
            type="button"
            aria-expanded={plan}
            onClick={() => setPlan(!plan)}
          >
            View floor plan
          </button>
          {plan && (
            <Image
              unoptimized
              width="500"
              height="310"
              loading="lazy"
              src={tour.floorPlan}
              alt="Authorized floor plan"
            />
          )}
        </section>
      )}
      <SourceLink item={media.source} />
    </div>
  );
}
function EnquiryForm({ id, enabled }: { id: string; enabled: boolean }) {
  const [pending, setPending] = useState(false),
    [message, setMessage] = useState(""),
    [success, setSuccess] = useState(false);
  if (!enabled)
    return (
      <section className="re-empty">
        <h3>Property enquiry</h3>
        <p>Enquiries are unavailable on this installation.</p>
      </section>
    );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/real-estate/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...Object.fromEntries(data),
          propertyId: id,
          consent: data.get("consent") === "on",
        }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      setSuccess(true);
      setMessage(`Enquiry saved. Reference ${result.id}.`);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not save your enquiry.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <section>
      <h3>Property enquiry</h3>
      {!success && (
        <form onSubmit={submit} className="re-enquiry">
          <label>
            Name
            <input name="name" autoComplete="name" required maxLength={100} />
          </label>
          <label>
            Email
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
            />
          </label>
          <label>
            Phone (optional)
            <input name="phone" type="tel" autoComplete="tel" maxLength={40} />
          </label>
          <label>
            Message
            <textarea name="message" required minLength={10} maxLength={1800} />
          </label>
          <label hidden>
            Website
            <input tabIndex={-1} name="website" autoComplete="off" />
          </label>
          <label className="re-consent">
            <input type="checkbox" name="consent" required /> Store my contact
            details and message on this SHERP-AI installation for this enquiry.
          </label>
          <button className="re-primary" disabled={pending} type="submit">
            {pending ? "Saving…" : "Submit enquiry"}
          </button>
        </form>
      )}
      {message && <p role={success ? "status" : "alert"}>{message}</p>}
    </section>
  );
}
export function PropertyDetails({
  detail,
  onAddress,
  enquiry,
  escape,
  onExterior,
  onEnter,
  onRoute,
  routeText,
  onSave,
  saved,
  onCompare,
  compared,
  onShare,
}: {
  detail: Detail;
  onAddress: (id: string) => void;
  enquiry: boolean;
  escape: () => void;
  onExterior: () => void;
  onEnter: () => void;
  onRoute: (near: Nearby, mode: string) => void;
  routeText: string;
  onSave: () => void;
  saved: boolean;
  onCompare: () => void;
  compared: boolean;
  onShare: () => void;
}) {
  const [section, setSection] = useState("Property"),
    [travel, setTravel] = useState("pedestrian");
  const [openedStudio, setOpenedStudio] = useState(false);
  const studio = detail.media && inputs(detail.media).length > 0;
  const cover = detail.media?.photos.find((p) => p.kind === "photo");
  const heights = detail.buildings.flatMap((b) =>
    b.properties.height === null ? [] : [b.properties.height],
  );
  const minHeight = heights.length ? Math.min(...heights) : null;
  const maxHeight = heights.length ? Math.max(...heights) : null;
  const p = detail.property,
    l = p.listing;
  return (
    <section
      className="re-detail"
      data-section={section}
      aria-label="Selected property"
    >
      <header>
        <div className="re-eyebrow">
          {l
            ? `${l.kind === "rent" ? "Rental" : "Sale"} · ${l.status}`
            : "Public property record"}
        </div>
        <button
          type="button"
          className="re-close"
          aria-label="Close property details"
          onClick={escape}
        >
          ×
        </button>
        <h2>{propertyTitle(p)}</h2>
        {p.name && p.address && <p>{p.name}</p>}
        {l?.price != null && (
          <strong className="re-asking">
            {currency(l.price)}
            {l.kind === "rent" ? " / month" : ""}
          </strong>
        )}
        <div className="re-chip-row">
          <button type="button" className="re-primary" onClick={onExterior}>
            Explore exterior
          </button>
          <button type="button" aria-pressed={saved} onClick={onSave}>
            {saved ? "Saved" : "Save"}
          </button>
          <button type="button" aria-pressed={compared} onClick={onCompare}>
            Compare
          </button>
          <button type="button" onClick={onShare}>
            Copy link
          </button>
        </div>
      </header>
      <nav className="re-tabs" aria-label="Property sections">
        {[
          "Property",
          "Interior",
          ...(studio ? ["Studio"] : []),
          "Nearby",
          "Enquire",
        ].map((v) => (
          <button
            type="button"
            key={v}
            aria-current={section === v ? "page" : undefined}
            onClick={() => {
              setSection(v);
              if (v === "Studio") setOpenedStudio(true);
            }}
          >
            {v}
          </button>
        ))}
      </nav>
      <div className="re-detail-content">
        {openedStudio && studio && detail.media && (
          <div hidden={section !== "Studio"}>
            <Studio property={p.id} media={detail.media} />
          </div>
        )}
        {section === "Property" && (
          <>
            {detail.buildingAddresses &&
              detail.buildingAddresses.length > 1 && (
                <label className="re-building-address">
                  Addresses in this building ({detail.buildingAddresses.length})
                  <select
                    value={p.id}
                    onChange={(e) => onAddress(e.target.value)}
                  >
                    {detail.buildingAddresses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.address}
                        {a.forSale ? " · For sale" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            {cover && (
              <button
                className="re-cover"
                type="button"
                onClick={() => setSection("Interior")}
              >
                <Image
                  unoptimized
                  width={640}
                  height={360}
                  src={cover.url}
                  alt={cover.caption}
                />
                <span>Open photo gallery</span>
              </button>
            )}
            <FootprintPreview detail={detail} />
            <dl className="re-facts">
              <div>
                <dt>Category</dt>
                <dd>{p.category ?? "Unavailable"}</dd>
              </div>
              <div>
                <dt>Year built</dt>
                <dd>{p.year ?? "Unavailable"}</dd>
              </div>
              <div>
                <dt>
                  {l?.area ? "Listing interior area" : "Recorded building area"}
                </dt>
                <dd>{show(displayArea(p), " sq ft")}</dd>
              </div>
              <div>
                <dt>Parcel area</dt>
                <dd>{show(p.lotSqft, " sq ft")}</dd>
              </div>
              <div>
                <dt>Bedrooms</dt>
                <dd>{show(l?.bedrooms)}</dd>
              </div>
              <div>
                <dt>Bathrooms</dt>
                <dd>{show(l?.bathrooms)}</dd>
              </div>
              <div>
                <dt>Parcel ID</dt>
                <dd>{p.parcelId ?? "Unavailable"}</dd>
              </div>
              <div>
                <dt>
                  {minHeight !== maxHeight
                    ? "Building height range"
                    : "Building height"}
                </dt>
                <dd>
                  {minHeight !== maxHeight
                    ? `${show(minHeight)}–${show(maxHeight, " m")}`
                    : show(minHeight, " m")}
                </dd>
              </div>
              <div>
                <dt>Property taxes</dt>
                <dd>{cost(l?.taxes)}</dd>
              </div>
              <div>
                <dt>HOA fees</dt>
                <dd>{cost(l?.hoa)}</dd>
              </div>
            </dl>
            <p className="re-note">
              {l
                ? "Listing data is supplied by the linked authorized provider."
                : "Public record. Active listing information is unavailable."}
            </p>
            <details>
              <summary>Data sources</summary>
              {[...detail.sources, ...(l ? [l.source] : [])].map((s, i) => (
                <SourceLink key={s.name + i} item={s} />
              ))}
            </details>
          </>
        )}
        {section === "Interior" && (
          <MediaPanel detail={detail} onEnter={onEnter} />
        )}
        {section === "Nearby" && (
          <>
            <h3>Geographic context</h3>
            <dl className="re-facts">
              <div>
                <dt>Mapped zoning</dt>
                <dd>{detail.zoning?.join(", ") || "Unavailable"}</dd>
              </div>
              <div>
                <dt>City floodplain overlay</dt>
                <dd>
                  {detail.flood === "intersects"
                    ? "Intersects"
                    : detail.flood === "clear"
                      ? "No mapped intersection"
                      : "Unavailable"}
                </dd>
              </div>
            </dl>
            <p className="re-note">
              Distances are straight-line. Select a nearby feature to request a
              mapped route.
            </p>
            <label className="re-route-select">
              Route mode
              <select
                value={travel}
                onChange={(e) => setTravel(e.target.value)}
              >
                <option value="pedestrian">Walking</option>
                <option value="bicycle">Cycling</option>
                <option value="auto">Driving</option>
              </select>
            </label>
            <p role="status">{routeText}</p>
            <ul className="re-nearby">
              {detail.surroundings.map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => onRoute(n, travel)}>
                    <strong>{n.name}</strong>
                    <span>
                      {n.kind} · {number(n.meters)} m
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {!detail.surroundings.length && (
              <p>Nearby infrastructure records are unavailable.</p>
            )}
            {detail.surroundings[0] && (
              <SourceLink item={detail.surroundings[0].source} />
            )}
            <p className="re-note">
              Permit and transit schedule coverage depends on the connected
              source.
            </p>
          </>
        )}
        {section === "Enquire" && <EnquiryForm id={p.id} enabled={enquiry} />}
      </div>
    </section>
  );
}
export function Comparison({
  items,
  onRemove,
  onShare,
}: {
  items: Detail[];
  onRemove: (id: string) => void;
  onShare: () => void;
}) {
  const fields: [string, (d: Detail) => string][] = [
    ["Category", (d) => d.property.category ?? "Unavailable"],
    ["Asking price", (d) => cost(d.property.listing?.price)],
    ["Bedrooms", (d) => show(d.property.listing?.bedrooms)],
    ["Bathrooms", (d) => show(d.property.listing?.bathrooms)],
    ["Building area", (d) => show(displayArea(d.property), " sq ft")],
    ["Lot size", (d) => show(d.property.lotSqft, " sq ft")],
    ["Year built", (d) => String(d.property.year ?? "Unavailable")],
    [
      "Asking price per sq ft",
      (d) =>
        d.property.listing?.price && d.property.listing.area
          ? currency(d.property.listing.price / d.property.listing.area)
          : "Unavailable",
    ],
    ["Listing status", (d) => d.property.listing?.status ?? "Public record"],
    ["Taxes", (d) => cost(d.property.listing?.taxes)],
    ["HOA", (d) => cost(d.property.listing?.hoa)],
    ["Zoning", (d) => d.zoning?.join(", ") || "Unavailable"],
    [
      "Nearby",
      (d) =>
        d.surroundings
          .slice(0, 2)
          .map((n) => `${n.name} (${n.meters} m)`)
          .join(", ") || "Unavailable",
    ],
  ];
  if (!items.length)
    return (
      <p className="re-empty">
        Add properties from the results to compare them here.
      </p>
    );
  return (
    <div className="re-compare">
      <button type="button" onClick={onShare}>
        Copy comparison link
      </button>
      <div tabIndex={0} aria-label="Scrollable property comparison">
        <table>
          <caption>Property comparison</caption>
          <thead>
            <tr>
              <th scope="col">Attribute</th>
              {items.map((d) => (
                <th scope="col" key={d.property.id}>
                  {propertyTitle(d.property)}
                  <button
                    type="button"
                    onClick={() => onRemove(d.property.id)}
                    aria-label={`Remove ${propertyTitle(d.property)} from compare`}
                  >
                    ×
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fields.map(([name, value]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {items.map((d) => (
                  <td key={d.property.id}>{value(d)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
export function Analytics({
  records,
  connected,
  kind,
  onKind,
}: {
  records: Property[];
  connected: boolean;
  kind: "sale" | "rent";
  onKind: (kind: "sale" | "rent") => void;
}) {
  const [observations, setObservations] = useState<{
    scope: string;
    data: MarketHistory;
  } | null>(null);
  const scope = records
    .slice(0, 120)
    .map((record) => record.id)
    .join(",");
  const history = observations?.scope === scope ? observations.data : null;
  const months = history?.months.slice(-24) ?? [];
  const visibleSales = months.reduce((total, month) => total + month.sales, 0);
  const peakMedian = Math.max(1, ...months.map((month) => month.median));
  useEffect(() => {
    if (!scope) return;
    const stop = new AbortController();
    void fetch(
      `/api/real-estate/history?${new URLSearchParams({ ids: scope })}`,
      { signal: stop.signal },
    )
      .then(async (r) => {
        if (!r.ok) throw Error("Historical sales unavailable");
        return (await r.json()) as MarketHistory;
      })
      .then((data) => {
        if (!stop.signal.aborted) setObservations({ scope, data });
      })
      .catch(() => {
        if (!stop.signal.aborted) setObservations(null);
      });
    return () => stop.abort();
  }, [scope]);
  const items = records.flatMap((p) =>
    p.listing &&
    p.listing.kind === kind &&
    p.listing.status === "active" &&
    p.listing.price != null
      ? [p.listing]
      : [],
  );
  const sorted = items.map((l) => l.price!).sort((a, b) => a - b),
    mean = sorted.reduce((a, b) => a + b, 0) / (sorted.length || 1);
  const days = items.flatMap((l) =>
      l.listedAt
        ? [
            Math.max(
              0,
              (Date.parse(l.source.retrievedAt) - Date.parse(l.listedAt)) /
                86400000,
            ),
          ]
        : [],
    ),
    perSqft = items.flatMap((l) => (l.area ? [l.price! / l.area] : []));
  const intervals = Array.from(
    new Set(items.map((listing) => listing.source.retrievedAt.slice(0, 10))),
  )
    .sort()
    .map(date);
  const sources = Array.from(
    new Map(items.map((l) => [l.source.url, l.source])).values(),
  );
  const buckets = Array.from({ length: 5 }, () => 0),
    low = sorted[0] ?? 0,
    high = sorted.at(-1) ?? 0,
    span = Math.max(1, (high - low) / 5);
  for (const price of sorted)
    buckets[Math.min(4, Math.floor((price - low) / span))]++;
  return (
    <section className="re-analytics">
      <h3>Market analytics</h3>
      {!connected ? (
        <p className="re-empty">
          Market data is not connected. Public record attributes do not supply
          market prices.
        </p>
      ) : (
        <>
          <label>
            Listing market
            <select
              value={kind}
              onChange={(e) => onKind(e.target.value as "sale" | "rent")}
            >
              <option value="sale">Sales</option>
              <option value="rent">Rentals</option>
            </select>
          </label>
          <p>
            {items.length} active {kind} listings with prices in the current
            results. Observation period {intervals[0] ?? "unavailable"}
            {intervals.length > 1 ? ` to ${intervals.at(-1)}` : ""}.
          </p>
          {items.length > 0 && (
            <>
              <dl className="re-facts">
                <div>
                  <dt>Average asking price</dt>
                  <dd>{currency(mean)}</dd>
                </div>
                <div>
                  <dt>Average asking price per sq ft ({perSqft.length})</dt>
                  <dd>
                    {perSqft.length
                      ? currency(
                          perSqft.reduce((a, b) => a + b, 0) / perSqft.length,
                        )
                      : "Unavailable"}
                  </dd>
                </div>
                <div>
                  <dt>Average days listed ({days.length})</dt>
                  <dd>
                    {days.length
                      ? number(days.reduce((a, b) => a + b, 0) / days.length)
                      : "Unavailable"}
                  </dd>
                </div>
              </dl>
              <figure>
                <figcaption>
                  Asking-price distribution · {items.length}{" "}
                  {items.length === 1 ? "observation" : "observations"} ·{" "}
                  {intervals[0]}
                  {intervals.length > 1 ? ` to ${intervals.at(-1)}` : ""}
                </figcaption>
                {buckets.map((n, i) => (
                  <div className="re-chart" key={i}>
                    <span>
                      {currency(low + i * span)}
                      {i < 4 ? `–${currency(low + (i + 1) * span)}` : "+"}
                    </span>
                    <meter
                      value={n}
                      min={0}
                      max={Math.max(...buckets, 1)}
                      aria-label={`Price band ${i + 1}, ${n} listings`}
                    />
                    <b>{n}</b>
                  </div>
                ))}
              </figure>
              {sources.map((s) => (
                <SourceLink key={s.url} item={s} />
              ))}
            </>
          )}
        </>
      )}
      <h3>Historical closed sales</h3>
      {months.length > 0 ? (
        <figure>
          <figcaption>
            {visibleSales} {visibleSales === 1 ? "sale" : "sales"} ·{" "}
            {months[0].month}
            {months.length > 1 ? ` to ${months.at(-1)!.month}` : ""} · monthly
            median sale price
          </figcaption>
          {months.map((month) => (
            <div className="re-chart re-history-chart" key={month.month}>
              <span>
                {month.month} · {month.sales}{" "}
                {month.sales === 1 ? "sale" : "sales"}
              </span>
              <meter
                min={0}
                max={peakMedian}
                value={month.median}
                aria-label={`${month.month} median sale price ${currency(month.median)}`}
              />
              <span>{currency(month.median)}</span>
            </div>
          ))}
          {history?.sources.map((source) => (
            <SourceLink key={source.url} item={source} />
          ))}
        </figure>
      ) : (
        <p className="re-note">
          {history?.connected
            ? "No verified closed sales for these records."
            : "Historical transaction data is unavailable."}
        </p>
      )}
    </section>
  );
}
export async function copyShare(id: string | null, compare: string[] = []) {
  const url = new URL(estatePath, location.origin);
  if (id) url.searchParams.set("property", id);
  if (compare.length) url.searchParams.set("compare", compare.join(","));
  await navigator.clipboard.writeText(url.href);
}
