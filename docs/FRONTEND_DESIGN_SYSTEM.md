# SherpAI frontend design system

SherpAI uses a compact instrument layout for maps and active tools, and a quieter reading layout for project and documentation pages. The map or data being examined occupies the main surface. Corresponding controls, evidence and operational feedback stay close to the content they affect.

## Foundations

- Use the existing Avenir Next and system fallback stack for reading and controls. Use the existing monospace stack and tabular figures for coordinates, time, IDs and numerical results.
- Build spacing from the 4 px base and reuse the 8, 12, 16, 24 and 32 px tokens. Group related controls tightly. Use section rules and larger spacing when the work changes context.
- Use neutral paper and graphite surfaces with teal for the primary action and selected tools. Treat amber and red as semantic warning and failure colors. The 3D overlays use a dark instrument surface with visible control boundaries.
- Map categories and imagery use their established scales. Add labels and geometry treatments alongside color so a hue alone carries no required information.

## Components and navigation

`packages/tokens/src/styles.css` owns the semantic variables. `chrome.css` supplies the shared header and focus treatment. Companion applications import the same tokens through `companion.css` or the existing package stylesheet. The native workspaces compose these rules with `workspace.css` and the reusable mapping components in `apps/web/src/features/mapping/`.

Use labeled native inputs and selects for small sets, buttons for commands, links for destinations, and native details for secondary evidence and help. Use one logical heading per screen, a consistent application switcher, and visible visited selection through `aria-current`. Preserve user inputs and camera state when moving between the mounted map instruments. Request and render status appear adjacent to the triggering controls. Use a single compact recovery panel when a companion service needs to reconnect.

## Spatial and quantitative data

Keep north-up comparison geometry on one geographic frame and scale across layer swaps. Describe geometry classes with a stable legend and distinguish source observations, run estimates and published versions. Use a semantic table for raw values and a small chart only where proportions, time or change benefit from graphical comparison. Keep units and time basis visible. Missing coverage and unavailable live data get their own label.

## Motion, focus and responsiveness

Use roughly 140 ms for hover and selected state feedback and avoid animating expensive layout or map dimensions. Respect the platform's reduced-motion preference. Keep a visible outline on keyboard focus. Stack dense workbench sections in task order on smaller widths, wrapping controls before allowing horizontal scroll. Tables may use a dedicated scroll region and keep numeric alignment. Desktop map and simulation controls remain directly visible.
