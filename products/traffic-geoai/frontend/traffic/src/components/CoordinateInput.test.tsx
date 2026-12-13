import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { CoordinateInput } from "./CoordinateInput";

vi.mock("@/components/ui/slider", () => ({ Slider: () => null }));

test("submits only when the origin lies within geographic bounds", () => {
  const onSubmit = vi.fn();
  render(<CoordinateInput mode="radius" isLoading={false} onModeChange={() => {}} onSubmit={onSubmit} />);
  const latitude = screen.getByRole("spinbutton", { name: "Latitude" });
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

test("previews presets and committed valid edits without running an analysis", () => {
  const onSubmit = vi.fn();
  const onOriginPreviewChange = vi.fn();
  render(<CoordinateInput mode="radius" isLoading={false} onModeChange={() => {}}
    onSubmit={onSubmit} onOriginPreviewChange={onOriginPreviewChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Chicago" }));
  expect(onOriginPreviewChange).toHaveBeenCalledExactlyOnceWith(41.8781, -87.6298, 0.1);
  const latitude = screen.getByRole("spinbutton", { name: "Latitude" });
  fireEvent.change(latitude, { target: { value: "" } });
  fireEvent.blur(latitude);
  fireEvent.change(latitude, { target: { value: "41.25" } });
  expect(onOriginPreviewChange).toHaveBeenCalledTimes(1);
  fireEvent.blur(latitude);
  expect(onOriginPreviewChange).toHaveBeenLastCalledWith(41.25, -87.6298, 0.1);
  expect(onSubmit).not.toHaveBeenCalled();
});

test("a delayed location fix cannot replace a newer origin selection", () => {
  const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>();
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
  try {
    const onOriginPreviewChange = vi.fn();
    render(<CoordinateInput mode="radius" isLoading={false} onModeChange={() => {}}
      onSubmit={vi.fn()} onOriginPreviewChange={onOriginPreviewChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Current Location" }));
    fireEvent.click(screen.getByRole("button", { name: "Chicago" }));
    const position = { coords: { latitude: 42, longitude: -83 } } as GeolocationPosition;
    const [receive] = getCurrentPosition.mock.calls[0];
    act(() => receive(position));
    expect(screen.getByRole("spinbutton", { name: "Latitude" })).toHaveValue(41.8781);
    expect(onOriginPreviewChange).toHaveBeenCalledExactlyOnceWith(41.8781, -87.6298, 0.1);

    fireEvent.click(screen.getByRole("button", { name: "Current Location" }));
    act(() => getCurrentPosition.mock.calls[1][0](position));
    expect(onOriginPreviewChange).toHaveBeenLastCalledWith(42, -83, 0.1);
  } finally {
    vi.unstubAllGlobals();
  }
});
