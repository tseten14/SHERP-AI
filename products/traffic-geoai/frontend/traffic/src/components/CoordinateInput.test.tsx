import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { CoordinateInput } from "./CoordinateInput";

vi.mock("@/components/ui/slider", () => ({ Slider: () => null }));

test("submits only when the origin lies within geographic bounds", () => {
  const onSubmit = vi.fn();
  render(<CoordinateInput mode="radius" isLoading={false} onModeChange={() => {}} onSubmit={onSubmit} />);
  const latitude = screen.getByRole("spinbutton", { name: "Latitude", exact: true });
  const submit = screen.getByRole("button", { name: "Analyze Traffic" });

  fireEvent.change(latitude, { target: { value: "95" } });
  expect(latitude).toBeInvalid();
  fireEvent.submit(submit.closest("form")!);
  expect(onSubmit).not.toHaveBeenCalled();

  fireEvent.change(latitude, { target: { value: "42.28" } });
  expect(latitude).toBeValid();
  fireEvent.submit(submit.closest("form")!);
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith(42.28, -74.006, undefined, undefined, 0.1);
});

test("clears the destination preview for invalid and empty coordinates", () => {
  const onSubmit = vi.fn();
  const onDestinationPreviewChange = vi.fn();
  render(<CoordinateInput mode="route" isLoading={false} onModeChange={() => {}}
    onSubmit={onSubmit} onDestinationPreviewChange={onDestinationPreviewChange} />);
  const longitude = screen.getByPlaceholderText("Lon");
  expect(onDestinationPreviewChange).toHaveBeenLastCalledWith([40.758, -73.9855]);

  fireEvent.change(longitude, { target: { value: "200" } });
  expect(longitude).toBeInvalid();
  expect(onDestinationPreviewChange).toHaveBeenLastCalledWith(null);
  fireEvent.submit(longitude.closest("form")!);
  expect(onSubmit).not.toHaveBeenCalled();

  fireEvent.change(longitude, { target: { value: "" } });
  expect(longitude).toBeInvalid();
  expect(onDestinationPreviewChange).toHaveBeenLastCalledWith(null);
  fireEvent.change(longitude, { target: { value: "0" } });
  expect(onDestinationPreviewChange).toHaveBeenLastCalledWith([40.758, 0]);
});
