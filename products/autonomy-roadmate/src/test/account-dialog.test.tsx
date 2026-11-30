import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountDialog } from "@/components/AccountDialog";

const { oauth, showError } = vi.hoisted(() => ({ oauth: vi.fn(), showError: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signInWithOAuth: oauth } },
}));
vi.mock("sonner", () => ({ toast: { error: showError } }));

describe("Direct Google sign-in", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses Supabase OAuth and redirects back to this app", async () => {
    oauth.mockResolvedValueOnce({ error: null });
    const onOpenChange = vi.fn();
    render(<AccountDialog open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    await waitFor(() =>
      expect(oauth).toHaveBeenCalledWith({
        provider: "google",
        options: { redirectTo: window.location.origin + "/" },
      }),
    );
    // Starting OAuth does not mean the user has completed sign-in.
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it.each(["returned", "thrown"])(
    "shows %s provider errors and lets the user retry",
    async (mode) => {
      const error = new Error("Provider unavailable");
      if (mode === "returned") oauth.mockResolvedValueOnce({ error });
      else oauth.mockRejectedValueOnce(error);
      render(<AccountDialog open onOpenChange={vi.fn()} />);
      const button = screen.getByRole("button", { name: "Continue with Google" });
      fireEvent.click(button);
      await waitFor(() => expect(showError).toHaveBeenCalledWith("Provider unavailable"));
      expect(button).toBeEnabled();
    },
  );
});
