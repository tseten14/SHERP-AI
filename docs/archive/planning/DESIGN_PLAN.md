# SHERP-AI design plan

## Visual system

Colors are encoded in `packages/tokens/src/tokens.json` and exposed as CSS variables for reuse by web, mobile and desktop.

| Role | Light | Dark |
|---|---|---|
| Canvas | `#F4F7F8` | `#10191E` |
| Surface | `#FFFFFF` | `#1A282F` |
| Ink | `#17252B` | `#EDF4F5` |
| Muted text | `#4D626A` | `#AFC0C5` |
| Signal / reviewed | `#087E83` | `#49C6C1` |
| Candidate / attention | `#B86A20` | `#F0A354` |

Typography uses a system sans stack to avoid external font requests and keep the first render light. Scale: 12, 14, 16, 20, 28, 40, 56px; body line height 1.6; heading line height 1.1. Text columns cap at 72 characters, under the requested 80. Use short paragraphs and explicit labels for technical notes.

## Layout concept

Home at desktop:

```text
┌──────────────────────────────────────────────────────────────┐
│ SHERP-AI     Work  Platform  Capabilities  Approach  Contact │
├───────────────────────────────┬──────────────────────────────┤
│ Find the gaps.                │ stylized map                  │
│ Review the evidence.          │ baseline / candidate layers   │
│ Put data to work.             │ draggable reveal + count      │
│ short positioning + CTA       │ keyboard and touch controls   │
├───────────────────────────────┴──────────────────────────────┤
│ development orgs │ mapping teams │ government and energy     │
├──────────────────────────────────────────────────────────────┤
│ selected projects → capability links → approach → CTA       │
└──────────────────────────────────────────────────────────────┘
```

Case study:

```text
┌──────────────────────────────────────────────────────────────┐
│ Work / project title / status                                │
├────────────────────────────────┬─────────────────────────────┤
│ problem and intended user       │ key scope and status        │
│ what was built + pipeline       │ sample / linked interaction │
├────────────────────────────────┴─────────────────────────────┤
│ validation and results     │ limits and uncertainty         │
│ stack and exports          │ buyer-specific relevance       │
├──────────────────────────────────────────────────────────────┤
│ Request a pilot                                              │
└──────────────────────────────────────────────────────────────┘
```

## Principles

- Spend visual intensity on the map reveal; keep reading pages quiet and functional.
- Distinguish baseline, candidate, reviewed, modeled, and sample data by both color and text.
- Use geometry, grid lines, and compact layer keys as real information, not wallpaper.
- Keep controls tactile and keyboard operable; make reduced motion the default for users who request it.
- Use sentence case, visible focus, high contrast and explicit state labels.
- Do not use geographic, community, or founder imagery without permission and provenance.

## Self-review

The initial temptation was a dark canvas with bright detection green. I changed that to neutral blue-gray surfaces and a restrained teal/amber pair: green alone can make an unreviewed model candidate look approved. I also replaced decorative terrain imagery with an abstract, clearly labeled sample footprint map. This better represents the actual workflow and avoids implying a real geography or performance result.

## Implementation / verification status

Colors, system type and responsive styles are implemented. The production build, ESLint and TypeScript checks pass. A prior automated E2E run passed before the final foundation stylesheet revision, but a fresh run and six light/dark screenshots are blocked because Chrome exits under the current sandbox and localhost servers fail to bind. Lighthouse, contrast measurement and WCAG conformance therefore remain unverified; see D8 and `CONTENT_TODO.md`.
