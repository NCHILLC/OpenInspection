import { useCallback, useEffect, useRef, useState } from "react";
import type { ResultMap } from "./useInspection";
import {
  findingKey,
  type FindingsOptions,
  type AttachedRepairItem,
} from "./findings/shared";
import { buildCollabFindingsApi, type CollabFindingsApi } from "~/lib/collab/collab-findings-api";
import { echoNotes } from "~/lib/collab/finding-notes";
import type { useFetcher } from "react-router";

// Re-exported so existing imports (`~/hooks/useFindings`) keep resolving. The
// type/helper definitions live in ./findings/shared; consumers and tests see
// the same names and signatures.
export {
  type AttachedRepairItem,
};

/**
 * How long queued writes wait for the doc to become ready. With no signal on a
 * phone that never opened this inspection, nothing else would ever put them in
 * the local doc.
 * shortcut: those writes can still lose to the server's structure when the phone
 * reconnects; seed both sides identically if first opens with no signal matter.
 */
export const READY_TIMEOUT_MS = 10_000;

/**
 * The inspection findings state hook: ratings, canned comments, photos, custom
 * defects, and repair items.
 *
 * #181 (Phase 5) — collaboration is unconditional. Every write routes through
 * the live Y.Doc via {@link buildCollabFindingsApi}; the legacy per-field CAS /
 * offline-queue write path was retired. Until the doc is ready (see
 * `isResultsDocReady`) writes queue here in order and the indicator reads
 * "Saving"; they run as soon as it is.
 */
export function useFindings(
  results: ResultMap,
  setResults: (fn: (prev: ResultMap) => ResultMap) => void,
  _fetcher: ReturnType<typeof useFetcher>,
  options: FindingsOptions,
) {
  const { sectionIdForItem, setDirty, setSaveStatus } = options;
  // Phase U (Batch C1) — active per-unit scope (null = `_default` common scope).
  const activeUnitId = options.activeUnitId ?? null;

  // Composite-key-preferred read helper (shared by the collab API and the
  // pre-connect fallback below). Phase U: resolve the composite key under the
  // ACTIVE unit. The bare-itemId fallback is only consulted in the `_default`
  // view — in per-unit mode two units share an itemId, so the bare key is
  // ambiguous and must never let one unit shadow another.
  const getResult = useCallback(
    (itemId: string, sectionId?: string): Record<string, unknown> => {
      const sid = sectionId || sectionIdForItem(itemId);
      if (sid) {
        const ck = findingKey(activeUnitId, sid, itemId);
        if (results[ck]) return results[ck];
      }
      if (activeUnitId == null) return results[itemId] || {};
      return {};
    },
    [results, sectionIdForItem, activeUnitId],
  );

  const doc = options.collab?.doc ?? null;
  const docReady = options.collab?.ready ?? false;
  const [timedOutDoc, setTimedOutDoc] = useState<typeof doc>(null);
  useEffect(() => {
    if (!doc || docReady) return;
    const timer = setTimeout(() => setTimedOutDoc(doc), READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [doc, docReady]);

  // #181 — collab is the only write path: every write goes to the doc via the binding.
  const live =
    doc && (docReady || timedOutDoc === doc)
      ? buildCollabFindingsApi(doc, {
          getResult,
          sectionIdForItem,
          setResults,
          setDirty,
          setSaveStatus,
          activeUnitId,
        })
      : null;
  const liveRef = useRef(live);
  liveRef.current = live;
  const queueRef = useRef<Array<(api: CollabFindingsApi) => void>>([]);

  // Reads `liveRef`, not `live`: a caller may hold this across an await (a photo
  // being stored) during which the doc became ready and the queue was flushed.
  const write = useCallback(
    (run: (api: CollabFindingsApi) => void): void => {
      if (liveRef.current) {
        run(liveRef.current);
        return;
      }
      queueRef.current.push(run);
      setSaveStatus("saving");
    },
    [setSaveStatus],
  );
  /** Run a doc write that does not go through this API (a pending photo) once the doc is ready. */
  const whenReady = useCallback((run: () => void): void => write(() => run()), [write]);

  const isLive = live !== null;
  useEffect(() => {
    if (!isLive || queueRef.current.length === 0) return;
    for (const run of queueRef.current.splice(0)) write(run);
    setDirty(true);
    setSaveStatus("idle");
  }, [isLive, write, setDirty, setSaveStatus]);

  if (live) return { ...live, ready: true, whenReady };

  const queued = <K extends keyof CollabFindingsApi>(name: K) =>
    ((...args: unknown[]) =>
      write((api) => {
        (api[name] as (...a: unknown[]) => unknown)(...args);
      })) as CollabFindingsApi[K];
  const nothingToFlush = () => {};
  const waiting: CollabFindingsApi = {
    getResult,
    setRating: queued("setRating"),
    // Typing shows at once; only the doc write waits.
    setNotes: (sectionId, itemId, notes) => {
      echoNotes(setResults, activeUnitId, sectionId, itemId, notes);
      write((api) => api.setNotes(sectionId, itemId, notes));
    },
    commitNotes: queued("commitNotes"),
    setItemValue: queued("setItemValue"),
    setItemAttribute: queued("setItemAttribute"),
    toggleCannedComment: queued("toggleCannedComment"),
    setDefectFields: queued("setDefectFields"),
    setCannedChoices: queued("setCannedChoices"),
    setCannedComment: queued("setCannedComment"),
    setCannedFlagged: queued("setCannedFlagged"),
    insertComment: queued("insertComment"),
    // These two answer from current state, so they report "nothing written".
    cloneLast: () => false,
    batchSetRating: () => 0,
    addPhotoToItem: queued("addPhotoToItem"),
    addPhotoToDefect: queued("addPhotoToDefect"),
    getPhotoCount: (itemId: string) => {
      const photos = getResult(itemId).photos as unknown[] | undefined;
      return Array.isArray(photos) ? photos.length : 0;
    },
    addCustomDefect: queued("addCustomDefect"),
    toggleCustomDefect: queued("toggleCustomDefect"),
    addCustomLimitation: queued("addCustomLimitation"),
    toggleCustomLimitation: queued("toggleCustomLimitation"),
    attachRepairItem: queued("attachRepairItem"),
    detachRepairItem: queued("detachRepairItem"),
    debounceSave: nothingToFlush,
    saveNow: nothingToFlush,
  };
  return { ...waiting, ready: false, whenReady };
}
