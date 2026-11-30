import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { workspaceUrl } from "@/lib/workspace-url";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";

export function AccountDialog({
  open,
  onOpenChange,
  configured = true,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  configured?: boolean;
}) {
  const [signup, setSignup] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  async function signInWithGoogle() {
    setBusy(true);
    try {
      const embedded = window.parent !== window;
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: workspaceUrl(), ...(embedded ? { skipBrowserRedirect: true } : {}) },
      });
      if (error) throw error;
      if (embedded && data?.url) window.top!.location.href = data.url;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Google sign-in failed");
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { data, error } = signup
        ? await supabase.auth.signUp({
            email,
            password,
            options: { emailRedirectTo: workspaceUrl() },
          })
        : await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (data.session) {
        onOpenChange(false);
        toast.success("Signed in");
      } else toast.success("Check your email to confirm your account.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }
  if (!configured)
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="account-dialog">
          <DialogTitle>Account connection unavailable</DialogTitle>
          <DialogDescription>
            This installation has no account service configured. You can assess routes, compare
            scenarios, and export results. Private saved work requires an account connection.
          </DialogDescription>
          <Button onClick={() => onOpenChange(false)}>Return to workspace</Button>
        </DialogContent>
      </Dialog>
    );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="account-dialog">
        <DialogTitle>{signup ? "Create your account" : "Sign in to Autonomy-Roadmate"}</DialogTitle>
        <DialogDescription>
          Save assessments and keep road reports private to your account.
        </DialogDescription>
        <Button
          variant="outline"
          className="w-full"
          disabled={busy}
          onClick={() => void signInWithGoogle()}
        >
          Continue with Google
        </Button>
        <div className="auth-divider">
          <span>or email</span>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <input
            className="field"
            type="email"
            aria-label="Email"
            placeholder="Email address"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            className="field"
            type="password"
            aria-label="Password"
            placeholder="Password"
            minLength={8}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Button className="w-full" disabled={busy}>
            {busy ? "Please wait…" : signup ? "Create account" : "Sign in"}
          </Button>
        </form>
        <Button variant="ghost" className="auth-switch" onClick={() => setSignup(!signup)}>
          {signup ? "Already have an account? Sign in" : "New here? Create an account"}
        </Button>
        {!signup && (
          <Button
            variant="link"
            className="auth-forgot"
            onClick={async () => {
              if (!email) {
                toast.error("Enter your email address first.");
                return;
              }
              const { error } = await supabase.auth.resetPasswordForEmail(email, {
                redirectTo: workspaceUrl("reset-password"),
              });
              if (error) toast.error(error.message);
              else toast.success("Password reset email sent.");
            }}
          >
            Forgot password?
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
