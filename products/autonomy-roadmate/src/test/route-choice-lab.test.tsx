import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import ExperimentCharts from "@/components/LabExperimentCharts";
import { annArborRoutes } from "@/lib/ann-arbor";
import { PROFILE_WEIGHTS, type ProfileId } from "@/lib/av";
import {
  computeExperimentationStatistics,
  type ExperimentOptions,
} from "@/lib/experimentation-statistics";

const sample = annArborRoutes();
function Lab({ tied = false }: { tied?: boolean }) {
  const [options, setOptions] = useState<ExperimentOptions>({ pair: ["A", "F"] });
  const [profile, setProfile] = useState<ProfileId>("balanced");
  const routes = tied ? [sample[0]!, { ...sample[0]!, id: "F" }] : sample;
  const stats = computeExperimentationStatistics(
    routes,
    profile,
    PROFILE_WEIGHTS.balanced,
    undefined,
    undefined,
    options,
  )!;
  return (
    <ExperimentCharts
      stats={stats}
      routes={routes}
      options={options}
      setOptions={setOptions}
      onSelect={() => {}}
      onInspect={() => {}}
      chooseProfile={setProfile}
    />
  );
}
const select = (name: string) => screen.getByRole("combobox", { name });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("Route choice lab", () => {
  it("keeps the chosen pair and paired results in sync with the controls", () => {
    render(<Lab />);
    expect(screen.getByRole("status")).toHaveTextContent("The profile changes the favorite");
    expect(
      screen.getByRole("img", { name: "Balanced, route A wins 488, route F wins 12, 0 tied" }),
    ).toBeVisible();
    click("Swap compared routes");
    expect(
      screen.getByRole("img", { name: "Balanced, route F wins 12, route A wins 488, 0 tied" }),
    ).toBeVisible();
    fireEvent.change(select("Current profile"), { target: { value: "conservative" } });
    expect(select("Compare with")).toHaveValue("balanced");
    expect(select("First route")).toHaveValue("F");
    expect(select("Second route")).toHaveValue("A");
    fireEvent.change(select("Trials"), { target: { value: "200" } });
    expect(screen.getByRole("status")).toHaveTextContent("Conservative picks F in 200 of 200");
    click("Reset trials");
    expect(select("Trials")).toHaveValue("500");
    expect(select("First route")).toHaveValue("F");
    expect(select("Second route")).toHaveValue("A");
    click("All routes");
    expect(screen.getByRole("table")).toHaveTextContent("Route B");
    click("Drivers");
    expect(screen.getByText("Regression on trial weights")).toBeInTheDocument();
  });
  it("reports a complete tie without inventing a winner or a test result", () => {
    render(<Lab tied />);
    expect(screen.getByRole("status")).toHaveTextContent("too close to call");
    expect(screen.getByRole("status")).not.toHaveTextContent("picks");
    expect(screen.getByText("No trials were decisive under both profiles.")).toBeVisible();
    click("All routes");
    expect(screen.getByText(/500 trials tied for first/)).toBeVisible();
    expect(screen.queryByText("Equal chance benchmark")).not.toBeInTheDocument();
  });
});
