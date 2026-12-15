import { LaunchFilm } from "@/components/site/launch-film";
import { AccountLayout } from "./account-layout";

/** Keep credentials out of forms that cannot establish a session. */
export function AccountUnavailable({ retry }: { retry: string }) {
  return (
    <AccountLayout
      title="Workspace temporarily unavailable"
      description="Sign-in and registration are unavailable. If this continues, contact your workspace administrator."
    >
      <p className="account-switch">
        <a href={retry}>Try again</a>
      </p>
      <LaunchFilm />
    </AccountLayout>
  );
}
