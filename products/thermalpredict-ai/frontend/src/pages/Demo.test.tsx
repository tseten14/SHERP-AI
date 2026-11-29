import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { predict } from "@/api/predict";
import Demo from "./Demo";

vi.mock("@/api/predict", () => ({ predict: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.mocked(predict).mockReset();
});

it("retries with the selected files and clears metrics when the reference changes", async () => {
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = vi.fn(() => "blob:preview");
      static revokeObjectURL = vi.fn();
    },
  );
  vi.mocked(predict)
    .mockRejectedValueOnce(new Error("Model unavailable"))
    .mockResolvedValue({
      thermal_image: "cG5n",
      psnr: 25,
      ssim: 0.8,
      lpips: 0.2,
    });

  render(<Demo />);
  const generate = screen.getByRole("button", {
    name: "Generate Thermal Prediction",
  });
  expect(generate).toBeDisabled();

  fireEvent.change(screen.getByLabelText("Choose or drop an RGB image"), {
    target: { files: [new File(["rgb"], "rgb.png", { type: "image/png" })] },
  });
  fireEvent.change(
    screen.getByLabelText("Reference thermal image (optional)"),
    {
      target: { files: [new File(["ref"], "ref.png", { type: "image/png" })] },
    },
  );
  fireEvent.click(generate);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Model unavailable",
  );

  fireEvent.click(generate);
  expect(
    await screen.findByRole("img", { name: "Predicted thermal" }),
  ).toBeVisible();
  expect(predict).toHaveBeenCalledTimes(2);
  expect(predict).toHaveBeenLastCalledWith(
    expect.objectContaining({ image: "cmdi", ground_truth_thermal: "cmVm" }),
  );
  expect(
    screen.getByRole("heading", { name: "Reference comparison" }),
  ).toBeVisible();

  expect(screen.getByText("25.00 dB")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Clear reference" }));
  expect(
    screen.queryByRole("heading", { name: "Reference comparison" }),
  ).toBeNull();
});
