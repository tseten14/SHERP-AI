/**
 * Plain screens stay honest: no invented measurements, and missing funding is "not shown".
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ndcTargets } from "@/data/uganda-ndc-data";
import { createActivity, reviewFieldReport } from "@/lib/activities-store";
import { fundingChecklist, fundingRecordForPromise } from "@/lib/funding-checklist";
import { DATA_GROUPS, HAVE_DATA_IDS, ourData } from "@/lib/our-data";
import { getDefaultRoute, isPrimaryNavVisible } from "@/lib/role-capabilities";
import { ANSWERABLE_QUESTION, FEATURED_QUESTIONS, MORE_QUESTIONS, QUESTION_GROUPS } from "@/lib/study-questions";
import { whatWeCanTellYou } from "@/lib/what-we-can-tell-you";
import Questions from "@/pages/Questions";

beforeEach(() => {
  // Node 26 exposes its own undefined localStorage, shadowing Vitest's browser global.
  const browser = (globalThis as unknown as { jsdom: { window: Window } }).jsdom.window;
  vi.stubGlobal("localStorage", browser.localStorage);
  browser.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("our data", () => {
  it("lists 250 items in five groups and marks only information the app already uses", () => {
    const items = ourData();
    expect(items).toHaveLength(250);
    for (const group of DATA_GROUPS) expect(items.filter((item) => item.group === group)).toHaveLength(50);
    expect(items.filter((item) => item.have).map((item) => item.id).sort((a, b) => a - b)).toEqual([...HAVE_DATA_IDS].sort((a, b) => a - b));
    expect(items.find((item) => item.name === "National GHG inventory by IPCC category")?.have).toBe(false);
    expect(items.find((item) => item.id === 201)?.have).toBe(true);
  });
});

describe("what we can tell you", () => {
  it("states the forest gap without inventing restored hectares", () => {
    const copy = whatWeCanTellYou(ndcTargets.find((target) => target.id === "t2")!);
    expect(copy.can).toContain("12.5%");
    expect(copy.can).toContain("21%");
    expect(copy.cannot.toLowerCase()).toContain("cannot yet");
    expect(copy.cannot).not.toMatch(/\d[\d,]*\s*hectares/);
  });
});

describe("questions", () => {
  it("keeps the four everyday questions locked and points the comparison at the dashboard", () => {
    expect(FEATURED_QUESTIONS).toHaveLength(4);
    expect(FEATURED_QUESTIONS.every((question) => question.need.length >= 2)).toBe(true);
    expect(MORE_QUESTIONS).toHaveLength(40);
    expect(new Set(MORE_QUESTIONS.map((question) => question.group))).toEqual(new Set(QUESTION_GROUPS));
    expect(ANSWERABLE_QUESTION.href).toBe("/dashboard");
    render(<MemoryRouter><Questions /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: FEATURED_QUESTIONS[0].ask }));
    expect(screen.getByText("We can’t answer this yet.")).toBeInTheDocument();
    expect(screen.queryByText(/rural income would rise/i)).not.toBeInTheDocument();
  });
});

describe("funding checklist", () => {
  it("marks an empty project as still needed and does not call a missing record unfunded", () => {
    const id = createActivity({
      title: "Trees along the road",
      description: null,
      organization: null,
      ministry: null,
      districts: ["Gulu"],
      timeframe_start: null,
      timeframe_end: null,
      status: "active",
      workflow_state: "Submitted",
      created_by: "person",
      kind: "field",
      links: [],
      outputs: [],
      evidence: [],
    });
    const rows = fundingChecklist({ id, title: "Trees along the road", description: null, organization: null, ministry: null, districts: ["Gulu"], timeframe_start: null, timeframe_end: null, status: "active", workflow_state: "Submitted", created_by: "person", created_at: "", updated_at: "", kind: "field" }, [], []);
    expect(rows.find((row) => row.label === "Place")?.done).toBe(true);
    expect(rows.filter((row) => row.label !== "Place").every((row) => !row.done)).toBe(true);
    expect(fundingRecordForPromise("t9")?.funder).toMatch(/Green Climate Fund/);
    expect(fundingRecordForPromise("t10")?.funder).toMatch(/World Bank/);
    expect(fundingRecordForPromise("t2")).toBeNull();
    reviewFieldReport(id, "Needs a closer look", "reviewer");
  });
});

describe("who sees which screen", () => {
  it("sends field staff to the report and reviewers to the check list", () => {
    expect(getDefaultRoute("FieldOfficer")).toBe("/report");
    expect(getDefaultRoute("MRVOfficer")).toBe("/check");
    expect(isPrimaryNavVisible("FieldOfficer", "/dashboard")).toBe(false);
    expect(isPrimaryNavVisible("FieldOfficer", "/report")).toBe(true);
    expect(isPrimaryNavVisible("MRVOfficer", "/check")).toBe(true);
    expect(isPrimaryNavVisible("Admin", "/questions")).toBe(true);
  });
});
