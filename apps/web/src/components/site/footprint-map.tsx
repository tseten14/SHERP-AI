import { useId } from "react";
import { candidates, reference, sampleBounds } from "@/lib/footprint-sample";

export function FootprintDrawing({
  reveal = 100,
  selected,
}: {
  reveal?: number;
  selected?: string;
}) {
  const id = useId();
  const boundary = sampleBounds.width * (1 - reveal / 100);
  return (
    <svg
      className="map-art"
      viewBox="0 0 640 430"
      role="img"
      aria-labelledby={id}
    >
      <title id={id}>
        Illustrated map with solid reference footprints and dashed candidate
        outlines
      </title>
      <defs>
        <pattern
          id={id + "-grid"}
          width="40"
          height="40"
          patternUnits="userSpaceOnUse"
        >
          <path d="M40 0H0V40" fill="none" stroke="#375447" strokeWidth="1" />
        </pattern>
        <clipPath id={id + "-reveal"}>
          <rect x={boundary} y="0" width={640 - boundary} height="430" />
        </clipPath>
      </defs>
      <path fill="#20382d" d="M0 0H640V430H0Z" />
      <path
        fill="#294636"
        d="M0 25Q160 78 290 25T640 79V0H0ZM0 310Q190 267 318 365T640 410V430H0Z"
      />
      <rect width="640" height="430" fill={`url(#${id}-grid)`} />
      <g fill="none" stroke="#5c7e64" strokeWidth="1.4" opacity=".8">
        {Array.from({ length: 7 }, (_, i) => (
          <path
            key={i}
            transform={`translate(0 ${i * 13})`}
            d="M-20 46C105 83 171 94 264 64S474 11 660 89"
          />
        ))}
        {Array.from({ length: 5 }, (_, i) => (
          <path
            key={i}
            transform={`translate(0 ${i * 13})`}
            d="M-20 350C104 301 209 300 325 368S539 470 660 396"
          />
        ))}
      </g>
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path
          d="M-15 205L92 158 181 173 287 222 380 278 489 308 654 374M191 170L215 111 299 100 418 115 657 168M333 247L305 295 339 352 402 445"
          stroke="#708777"
          strokeWidth="9"
        />
        <path
          d="M-15 205L92 158 181 173 287 222 380 278 489 308 654 374M191 170L215 111 299 100 418 115 657 168M333 247L305 295 339 352 402 445"
          stroke="#b1c0ac"
          strokeWidth="2"
        />
      </g>
      <g fill="#5d9185" stroke="#b3dcd3" strokeWidth="2">
        {reference.map(({ id, x, y, width, height, angle }) => (
          <rect
            key={id}
            x={x - width / 2}
            y={y - height / 2}
            width={width}
            height={height}
            transform={`rotate(${angle} ${x} ${y})`}
          />
        ))}
      </g>
      <g className="candidate-overlay" clipPath={`url(#${id}-reveal)`}>
        {candidates.map(({ id, x, y, width, height, angle }) => (
          <g key={id}>
            {selected === id && (
              <circle
                cx={x}
                cy={y}
                r="25"
                fill="none"
                stroke="#effbb0"
                strokeWidth="2"
              />
            )}
            <rect
              x={x - width / 2}
              y={y - height / 2}
              width={width}
              height={height}
              transform={`rotate(${angle} ${x} ${y})`}
              fill="#53632e"
              stroke="#e0f879"
              strokeWidth="3"
              strokeDasharray="5 3"
            />
            <text
              x={x + 20}
              y={y - 13}
              fill="#edffa1"
              fontFamily="monospace"
              fontSize="15"
            >
              {id}
            </text>
          </g>
        ))}
      </g>
      {reveal > 0 && reveal < 100 && (
        <path
          d={`M${boundary} 0V430`}
          stroke="#e0f879"
          strokeWidth="2"
          strokeDasharray="4 5"
        />
      )}
    </svg>
  );
}

export function FootprintMap({
  reveal,
  selected,
}: {
  reveal?: number;
  selected?: string;
}) {
  return (
    <figure className="map-figure">
      <div className="map-heading">
        <strong>Building footprint review</strong>
        <span>Synthetic sample</span>
      </div>
      <FootprintDrawing reveal={reveal} selected={selected} />
      <figcaption className="map-caption">
        <ul className="legend">
          <li>
            <i className="swatch" aria-hidden="true" />
            Reference layer
          </li>
          <li>
            <i className="swatch swatch-candidate" aria-hidden="true" />
            Candidate layer
          </li>
        </ul>
        <p>
          Fictional geometry and model-style outlines. No real locations or
          observations.
        </p>
      </figcaption>
    </figure>
  );
}
