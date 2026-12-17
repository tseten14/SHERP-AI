/**
 * Plain sentences for the dashboard panel.
 *
 * These describe the promise and the gap. They do not estimate a missing number.
 */
import type { NDCTarget } from "@/data/uganda-ndc-data";

export interface WhatWeCanTellYouCopy {
  can: string;
  cannot: string;
  find: string;
}

const EMISSIONS = new Set(["t0", "t1", "t4", "t5", "t6", "t7"]);

export function whatWeCanTellYou(target: NDCTarget): WhatWeCanTellYouCopy {
  if (EMISSIONS.has(target.id)) {
    return {
      can: "We can compare this emissions promise with an independent estimate.",
      cannot: "We cannot yet say what caused the change, or which places to check first.",
      find: "emissions",
    };
  }
  switch (target.id) {
    case "t2":
      return {
        can: "We can show the forest promise: cover should rise from 12.5% of the land to 21%.",
        cannot: "We cannot yet say how many hectares were restored, or whether the work is keeping pace.",
        find: "forest",
      };
    case "t9":
      return {
        can: "We can show the wetlands promise: coverage should rise from 8.9% of the land to 12%.",
        cannot: "We cannot yet say how much wetland has been restored.",
        find: "wetland",
      };
    case "t3":
      return {
        can: "We can show the promise to reach 4,200 megawatts of power.",
        cannot: "We cannot yet say where new power plants should go, or what that would do to prices.",
        find: "power",
      };
    case "t10":
      return {
        can: "We can show the promise that 75% of people should have electricity.",
        cannot: "We cannot yet say which communities still lack it.",
        find: "electricity",
      };
    case "t8":
      return {
        can: "We can show the promise that more farmers use climate-smart practices.",
        cannot: "We cannot yet say how farm incomes would change if more trees were planted.",
        find: "farm",
      };
    default:
      return {
        can: "We can show what the country promised.",
        cannot: "We cannot yet say whether that promise is being met.",
        find: "climate",
      };
  }
}
