import { BuildingMesh, triangles } from "./building-mesh";
import { stableNumber } from "../realworld/facade-layout";
import { type Site, type Block } from "./site-plan";

export function furnish(site: Site) {
  const mesh = new BuildingMesh();
  const box = mesh.box.bind(mesh);
  const blocks: Block[] = [...site.walls];
  const white = "#faf6ed",
    oak = "#d9b08b",
    metal = "#292f31",
    brass = "#b78a4c";
  const upholstery = ["#7a9291", "#bf8554", "#9caaa3", "#628090"][
    Math.floor(stableNumber(site.part.id) * 4)
  ];
  const ceiling = Math.min(site.story - 0.24, site.commercial ? 3.45 : 3.02);
  for (const [a, b, c] of triangles(site.rings)) {
    for (const y of [0, ceiling])
      mesh.triangle(
        [a[0], y, a[1]],
        [b[0], y, b[1]],
        [c[0], y, c[1]],
        y ? white : "#ffede1",
        y ? "ceiling" : site.commercial || site.garage ? "concrete" : "wood",
      );
  }
  for (const [a, b, c, d] of site.walls) {
    const mid = (a + c) / 2,
      z = (b + d) / 2;
    box(mid, ceiling / 2, z, c - a, ceiling, d - b, "#efeadd");
    box(mid, 0.08, z, c - a, 0.16, 0.19, white);
    box(mid, ceiling - 0.07, z, c - a, 0.13, 0.23, white);
  }
  const portal = Math.min(2.24, ceiling - 0.06);
  for (const room of site.rooms.slice(1)) {
    box(
      0,
      (portal + ceiling) / 2,
      room.start,
      1.54,
      ceiling - portal,
      0.13,
      "#efeadd",
    );
    box(0, portal, room.start, 1.73, 0.11, 0.19, white);
    for (const sign of [-1, 1])
      box(sign * 0.756, portal / 2, room.start, 0.11, portal, 0.19, white);
  }
  function block(x: number, z: number, w: number, d: number) {
    blocks.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]);
    box(x, 0.008, z, w + 0.1, 0.007, d + 0.1, "#27180e", "shade");
  }
  function table(x: number, z: number, w: number, d: number, h: number) {
    block(x, z, w, d);
    box(x, h, z, w, 0.076, d, oak, "wood", 0, 0.028);
    for (const a of [-1, 1])
      for (const b of [-1, 1])
        box(
          x + a * (w / 2 - 0.085),
          h / 2,
          z + b * (d / 2 - 0.085),
          0.046,
          h,
          0.046,
          metal,
        );
    for (let k = 0; k < 3; k++)
      box(
        x,
        0.065 + h + k * 0.038,
        z,
        0.21,
        0.038,
        0.29,
        [metal, white, "#915744"][k],
        "paint",
        k * 0.14,
      );
  }
  function plant(x: number, z: number) {
    block(x, z, 0.35, 0.35);
    box(x, 0.24, z, 0.34, 0.48, 0.34, "#b88b6b", "paint", 0, 0.065);
    for (let k = 0; k < 13; k++) {
      const angle = k * 2.4,
        r = 0.05 + (k % 4) * 0.045;
      box(
        x + r * Math.cos(angle),
        0.71 + (k % 5) * 0.09,
        z + r * Math.sin(angle),
        0.14,
        0.46 + (k % 4) * 0.071,
        0.072,
        k % 2 ? "#406346" : "#6d884a",
        "paint",
        angle,
        0.036,
      );
    }
  }
  for (const [i, room] of site.rooms.entries()) {
    const { left, right, start, end } = room,
      depth = start - end,
      z = (start + end) / 2;
    const side = right > -left ? 1 : -1,
      space = Math.max(-left, right),
      opposite = Math.min(-left, right);
    const span = Math.min(depth - 0.85, 2.55);
    if (depth < 2.7) continue;
    box(0, ceiling - 0.064, z, 0.31, 0.1, 0.31, metal);
    box(0, ceiling - 0.21, z, 0.027, 0.36, 0.027, brass, "brass");
    box(0, ceiling - 0.44, z, 0.59, 0.25, 0.59, "#fff3d0", "lamps", 0, 0.115);
    if (space < 1.86) continue;
    // Break up deep office wings with bookcases and ceiling lights. Test the
    // full strip against the clipped spans before placing any furniture.
    if (site.commercial && depth >= 5.8) {
      for (const direction of [-1, 1]) {
        const clearance = direction < 0 ? -left : right;
        if (clearance < 4.8) continue;
        const x = direction * 3.15;
        box(x, ceiling - 0.033, z, 1.04, 0.048, 0.52, "#fff7e4", "lamps");
        if (i !== 0) {
          const rear = end + 0.31;
          block(x, rear, 2.75, 0.44);
          box(x, 1.03, rear, 2.75, 2.06, 0.41, "#59452d", "wood");
          for (let row = 0; row < 5; row++) {
            const y = 0.14 + 0.39 * row;
            box(x, y, rear + 0.1, 2.82, 0.05, 0.49, "#d5b593", "wood");
            for (let j = 0; j < 22; j++) {
              const h =
                0.18 + stableNumber(site.part.id + row + "-" + j) * 0.144;
              box(
                x - 1.2 + j * 0.111,
                y + 0.025 + h / 2,
                rear + 0.206,
                0.097,
                h,
                0.18,
                ["#577272", "#733d36", "#a68560", "#e9e2d6", "#2d393a"][
                  (j + row) % 5
                ],
              );
            }
          }
        }
      }
    }
    if (site.garage) {
      const wall = side * (space - 0.62);
      table(wall, z, 0.76, span, 0.89);
      for (const y of [1.35, 1.8, 2.12])
        box(wall + side * 0.12, y, z, 0.45, 0.06, span, oak, "wood");
      continue;
    }
    if (site.commercial && i !== 0) {
      const tx = side * (space * 0.5 + 0.4);
      const w = Math.min(space - 1.5, 1.35);
      table(tx, z, w, span, 0.74);
      if (space > 3.5)
        for (const direction of [-1, 1])
          for (const offset of [-0.5, 0.5]) {
            const x = tx + direction * (w / 2 + 0.32);
            block(x, z + offset, 0.54, 0.56);
            box(
              x,
              0.46,
              z + offset,
              0.54,
              0.11,
              0.56,
              upholstery,
              "cloth",
              0,
              0.05,
            );
            box(
              x + direction * 0.24,
              0.78,
              z + offset,
              0.09,
              0.6,
              0.56,
              upholstery,
              "cloth",
              0,
              0.04,
            );
            box(x, 0.24, z + offset, 0.078, 0.46, 0.078, metal);
            box(x, 0.04, z + offset, 0.43, 0.052, 0.43, metal);
          }
      if (opposite > 1.8) plant(-side * (opposite - 0.7), z);
    } else if (i === 1 && !site.commercial) {
      const x = side * (space - 0.57);
      block(x, z, 0.79, span);
      box(x, 0.415, z, 0.73, 0.83, span, "#3c5651");
      box(x, 0.875, z, 0.79, 0.088, span + 0.05, "#f7f5ed", "concrete");
      for (let j = 0; j < 4; j++) {
        const q = z + span * ((j + 0.5) / 4 - 0.5);
        box(x - side * 0.37, 0.47, q, 0.046, 0.71, span / 4 - 0.017, "#536960");
        box(x - side * 0.41, 0.72, q, 0.03, 0.024, 0.18, brass, "brass");
      }
      box(x, 0.935, z, 0.41, 0.02, 0.58, metal);
      box(x + side * 0.23, 1.09, z, 0.034, 0.36, 0.035, brass, "brass");
      box(x + side * 0.16, 1.26, z, 0.18, 0.029, 0.035, brass, "brass");
      // Attach cabinets to the solid partition instead of covering windows.
      if (space > 3.05 && i < site.rooms.length - 1) {
        const count = Math.min(5, Math.floor((space - 1.96) / 0.54));
        const sideX = (n: number) => side * (1.29 + 0.54 * n);
        const length = count * 0.54;
        const mid = sideX((count - 1) / 2);
        block(mid, end + 0.46, length, 0.73);
        box(mid, 0.415, end + 0.46, length, 0.83, 0.73, "#3c5651");
        box(
          mid,
          0.875,
          end + 0.46,
          length + 0.04,
          0.088,
          0.78,
          "#f7f5ed",
          "concrete",
        );
        for (let j = 0; j < count; j++) {
          const pos = sideX(j);
          box(pos, 1.83, end + 0.3, 0.53, 0.72, 0.45, oak, "wood");
          box(pos, 1.83, end + 0.53, 0.52, 0.69, 0.045, white);
          box(pos, 1.59, end + 0.58, 0.18, 0.023, 0.035, brass, "brass");
          box(
            pos,
            0.44,
            end + 0.84,
            0.52,
            0.76,
            0.038,
            j === 0 ? metal : "#536960",
          );
          box(pos, 0.72, end + 0.88, 0.32, 0.024, 0.04, brass, "brass");
        }
        box(sideX(0), 0.93, end + 0.46, 0.5, 0.025, 0.55, metal, "brass");
      }
      if (opposite > 2.4) plant(-side * (opposite - 0.64), z - 1.32);
      if (opposite > 2.16) table(-side * (opposite - 0.83), z, 1, 1.6, 0.76);
      continue; // The cabinets occupy the wall used for artwork in other rooms.
    } else if (i === 2 && !site.commercial) {
      const x = side * (space - 1.35);
      if (space > 3.1) {
        block(x, z, 2.15, 1.7);
        box(x + side * 1.018, 0.52, z, 0.102, 1.04, 1.71, oak, "wood");
        if (depth > 3.2) {
          for (const direction of [-1, 1]) {
            const sx = x + side * 0.77,
              sz = z + direction * 1.15;
            block(sx, sz, 0.52, 0.49);
            box(sx, 0.29, sz, 0.52, 0.58, 0.49, oak, "wood");
            box(sx - side * 0.264, 0.39, sz, 0.04, 0.04, 0.14, brass, "brass");
            box(sx, 0.73, sz, 0.042, 0.34, 0.042, brass, "brass");
            box(sx, 0.91, sz, 0.29, 0.24, 0.29, white, "lamps", 0, 0.044);
          }
        }
        box(x, 0.22, z, 2.12, 0.4, 1.62, oak, "wood");
        box(x, 0.52, z, 2.12, 0.32, 1.69, white, "cloth", 0, 0.12);
        box(
          x - side * 0.27,
          0.669,
          z,
          1.5,
          0.14,
          1.72,
          upholstery,
          "cloth",
          0,
          0.065,
        );
        for (const sign of [-1, 1])
          box(
            x + side * 0.74,
            0.78,
            z + sign * 0.4,
            0.49,
            0.22,
            0.7,
            white,
            "cloth",
            0,
            0.1,
          );
      } else table(side * (space - 0.64), z, 0.76, 1.85, 0.74);
    } else {
      const x = side * (space - 0.76);
      block(x, z, 1.04, span);
      box(x, 0.26, z, 0.97, 0.32, span, upholstery, "cloth", 0, 0.09);
      box(
        x + side * 0.37,
        0.63,
        z,
        0.24,
        0.71,
        span,
        upholstery,
        "cloth",
        0,
        0.097,
      );
      for (const sign of [-1, 1]) {
        box(
          x - side * 0.09,
          0.48,
          z + (sign * (span - 0.3)) / 4,
          0.79,
          0.23,
          (span - 0.32) / 2,
          upholstery,
          "cloth",
          0,
          0.078,
        );
        box(
          x,
          0.55,
          z + sign * (span / 2 - 0.09),
          1.02,
          0.57,
          0.18,
          upholstery,
          "cloth",
          0,
          0.077,
        );
        box(
          x + side * 0.16,
          0.79,
          z + sign * (span / 2 - 0.45),
          0.24,
          0.45,
          0.48,
          sign === 1 ? white : "#c99356",
          "cloth",
          sign * 0.21,
          0.1,
        );
      }
      if (space > 3.14) table(x - side * 1.17, z, 0.71, span * 0.58, 0.414);
      const carpet = Math.min(space + opposite - 0.64, 3.6);
      box(
        side * (space - carpet / 2 - 0.46),
        0.014,
        z,
        carpet,
        0.02,
        span + 0.22,
        "#d4bb92",
        "cloth",
      );
      for (const sign of [-1, 1])
        for (let j = 0; j < 3; j++)
          box(
            side * (space - carpet / 2 - 0.46),
            0.026,
            z + sign * (span / 2 - j * 0.04),
            carpet - 0.08,
            0.004,
            0.023,
            "#87634b",
          );
      if (opposite > 1.66) {
        const tx = -side * (opposite - 0.51);
        table(tx, z, 0.52, span * 0.85, 0.53);
        box(tx, 0.97, z, 0.066, 0.78, 1.42, metal);
        box(tx + side * 0.037, 0.97, z, 0.018, 0.704, 1.35, "#37404a", "brass");
        if (depth > 3.6) plant(tx, z - 1.47);
      }
    }
    // Framed print on a partition rather than across the window openings.
    if (i < site.rooms.length - 1 && space > 2.6) {
      box(side * 1.71, 1.54, end + 0.093, 1.07, 0.89, 0.056, metal);
      box(side * 1.71, 1.54, end + 0.125, 0.98, 0.81, 0.023, white);
      for (let j = 0; j < 5; j++)
        box(
          side * 1.71,
          1.3 + j * 0.12,
          end + 0.141,
          0.81,
          0.12,
          0.013,
          ["#514e45", "#98956b", "#a2c0bd", "#dfab7f", "#cedee7"][j],
        );
    }
  }
  return { mesh, blocks, ceiling };
}
