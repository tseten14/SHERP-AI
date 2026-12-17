/**
 * Icon — the small inline SVGs used on buttons.
 *
 * Why not emoji: ⬇ and ⬆ render as a different glyph on every platform, ignore
 * the button's colour, and are read aloud as "down arrow" in the middle of a
 * label. These inherit `currentColor` and stroke weight, so they sit with the
 * brand mark instead of beside it, and they are hidden from screen readers —
 * the button text already says what the button does.
 *
 * In plain English: The small pictograms used on buttons.
 */

export type IconName = "download" | "upload" | "layers" | "target" | "check";

const PATHS: Record<IconName, JSX.Element> = {
  download: (
    <>
      <path d="M12 3v11" />
      <path d="m7.5 10 4.5 4.5L16.5 10" />
      <path d="M4 18.5h16" />
    </>
  ),
  upload: (
    <>
      <path d="M12 15V4" />
      <path d="m7.5 8.5 4.5-4.5 4.5 4.5" />
      <path d="M4 18.5h16" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 8.5 4.5L12 12 3.5 7.5 12 3Z" />
      <path d="m4 12.5 8 4.2 8-4.2" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  check: <path d="m4.5 12.5 5 5 10-11" />,
};

export default function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
