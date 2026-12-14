import { Button } from "@core/shared-ui";
import { LoadFailedNotice } from "../LoadFailedNotice";
import { m } from "~/paraglide/messages";

/** A wizard list that failed to load, with a retry; never an empty picker. */
export function LoadFailedRetry({ what, onRetry, retrying }: { what: string; onRetry?: () => void; retrying?: boolean }) {
  return (
    <div className="space-y-2">
      <LoadFailedNotice what={what} />
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry} disabled={retrying}>
          {m.newinsp_load_retry()}
        </Button>
      )}
    </div>
  );
}
