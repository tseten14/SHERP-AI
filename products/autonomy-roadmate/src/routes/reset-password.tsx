import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { accountsConfigured, supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Reset password | Autonomy-Roadmate" },
      { name: "description", content: "Reset your Autonomy-Roadmate workspace password." },
      { property: "og:title", content: "Reset password | Autonomy-Roadmate" },
      {
        property: "og:description",
        content: "Secure access to your Autonomy-Roadmate assessments.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Reset,
});

function Reset() {
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="auth-page">
      <form
        className="auth-card"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          const { error } = await supabase.auth.updateUser({ password });
          setMessage(error ? error.message : "Password updated. You can return to your workspace.");
          setBusy(false);
        }}
      >
        <p className="doc-kicker">Account</p>
        <h1>Reset your password</h1>
        <p>
          {accountsConfigured
            ? "Choose a new password for this workspace."
            : "Password reset requires a configured account connection."}
        </p>
        <input
          type="password"
          className="field"
          aria-label="New password"
          placeholder="New password"
          minLength={8}
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <Button disabled={busy || !accountsConfigured} className="w-full">
          {busy ? "Updating…" : "Update password"}
        </Button>
        <p role="status">{message}</p>
        <Link to="/">Back to workspace</Link>
      </form>
    </main>
  );
}
