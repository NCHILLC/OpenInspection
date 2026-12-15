import { m } from "~/paraglide/messages";

type Refusal = "too_large" | "refused";

const base = "absolute inset-x-0 bottom-0 text-[8px] font-bold text-center py-0.5 uppercase tracking-wide";

/** The full sentence for a refused photo: what happened and what to do. */
export function refusedDetail(refused: Refusal): string {
  return refused === "too_large" ? m.media_strip_too_large_detail() : m.media_strip_refused_detail();
}

/** The label on a photo not saved yet: still uploading, or refused by the server. */
export function PendingTileBadge({ index, refused }: { index: number; refused?: Refusal }) {
  if (!refused) {
    return <span data-testid={`pending-badge-${index}`} className={`${base} bg-ih-watch-bg text-ih-watch-fg`}>{m.media_strip_uploading()}</span>;
  }
  return (
    <span data-testid={`refused-badge-${index}`} title={refusedDetail(refused)} className={`${base} bg-ih-bad-bg text-ih-bad-fg`}>
      {refused === "too_large" ? m.media_strip_too_large() : m.media_strip_refused()}
    </span>
  );
}
