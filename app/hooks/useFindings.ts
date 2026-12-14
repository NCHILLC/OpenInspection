import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { logFieldEvent } from "~/lib/field-log";
import type { ResultMap } from "./useInspection";
import {
  findingKey,
  type FindingsOptions,
  type AttachedRepairItem,
} from "./findings/shared";
import { echoFinding } from "~/lib/collab/finding-notes";
import { buildQueueableApi, readFindingQueue, saveFindingQueue, type QueueableApi, type QueuedWrite } from "~/lib/collab/finding-queue";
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
 * the live Y.Doc via {@link buildQueueableApi}; the legacy per-field CAS /
 * offline-queue write path was retired. Until the doc is ready (see
 * `isResultsDocReady`) writes queue here in order and the indicator reads
 * "Saving"; they run as soon as it is. The queue is also kept on the device
 * (`finding-queue`), so a reload before then replays it.
 */
export function useFindings(
  results: ResultMap,
  setResults: (fn: (prev: ResultMap) => ResultMap) => void,
  _fetcher: ReturnType<typeof useFetcher>,
  options: FindingsOptions,
) {
  const { sectionIdForItem, setDirty, setSaveStatus, inspectionId } = options;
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
    const timer = setTimeout(() => {
      logFieldEvent("network", "results_doc_timeout");
      setTimedOutDoc(doc);
    }, READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [doc, docReady]);

  // #181 — collab is the only write path: every write goes to the doc via the binding.
  const apiFor = (unit: string | null): QueueableApi | null =>
    doc &&
    buildQueueableApi(doc, {
      getResult,
      sectionIdForItem,
      setResults,
      setDirty,
      setSaveStatus,
      activeUnitId: unit,
    });
  const apiForRef = useRef(apiFor);
  apiForRef.current = apiFor;
  const live = docReady || timedOutDoc === doc ? apiFor(activeUnitId) : null;
  const isLive = live !== null;
  const isLiveRef = useRef(false);
  const queueRef = useRef<QueuedWrite[]>([]);
  const afterQueueRef = useRef<Array<() => void>>([]);

  const runWrite = useCallback(({ unit, name, args }: QueuedWrite): void => {
    (apiForRef.current(unit)![name] as (...a: unknown[]) => unknown)(...args);
  }, []);

  // Reads `isLiveRef`: a caller may hold this across an await (a photo being
  // stored) during which the doc became ready and the queue was flushed.
  const write = useCallback(
    (entry: QueuedWrite): void => {
      if (isLiveRef.current) {
        runWrite(entry);
        return;
      }
      const queue = queueRef.current;
      const last = queue[queue.length - 1];
      // A note is queued per keystroke; only the newest text matters.
      const retyped =
        entry.name === "commitNotes" && last?.name === "commitNotes" &&
        last.unit === entry.unit && last.args[0] === entry.args[0] && last.args[1] === entry.args[1];
      if (retyped) queue.pop();
      queue.push(entry);
      saveFindingQueue(inspectionId, queue);
      setSaveStatus("saving");
    },
    [inspectionId, runWrite, setSaveStatus],
  );
  /** Add a captured photo whose bytes are already in the local upload queue. */
  const addPendingPhoto = useCallback(
    (...args: Parameters<QueueableApi["addPendingPhoto"]>): void =>
      write({ unit: activeUnitId, name: "addPendingPhoto", args }),
    [write, activeUnitId],
  );
  /** Run something that writes no finding itself (the photo upload) after the queue. */
  const whenReady = useCallback((run: () => void): void => {
    if (isLiveRef.current) run();
    else afterQueueRef.current.push(run);
  }, []);

  // Writes an earlier page load left behind. Before the flush effect below, so a
  // doc that is ready on the first pass still gets them.
  // shortcut: a replayed rating or note wins over a newer edit to the same item from
  // another device; save the value it replaced if two devices ever share an inspection.
  useLayoutEffect(() => {
    queueRef.current = readFindingQueue(inspectionId);
    if (queueRef.current.length === 0) return;
    for (const { unit, name, args } of queueRef.current) {
      const [sectionId, itemId, value] = args as [string, string, string];
      if (name === "setRating") echoFinding(setResults, unit, sectionId, itemId, { rating: value });
      if (name === "commitNotes") echoFinding(setResults, unit, sectionId, itemId, { notes: value });
    }
    setSaveStatus("saving");
  }, [inspectionId, setResults, setSaveStatus]);

  // A layout effect: the replay must finish before the next tap or keystroke can
  // reach the live API, or the older queued value would land on top of it.
  useLayoutEffect(() => {
    isLiveRef.current = isLive;
    if (!isLive) return;
    if (queueRef.current.length > 0) {
      for (const entry of queueRef.current.splice(0)) {
        try {
          runWrite(entry);
        } catch {
          // A write saved by an older version must not stop the ones after it.
          logFieldEvent("crash", `queued_write:${entry.name}`);
        }
      }
      saveFindingQueue(inspectionId, []);
      setDirty(true);
      setSaveStatus("idle");
    }
    for (const run of afterQueueRef.current.splice(0)) run();
  }, [isLive, inspectionId, runWrite, setDirty, setSaveStatus]);

  if (live) return { ...live, addPendingPhoto, ready: true, whenReady };

  const queued = <K extends keyof QueueableApi>(name: K) =>
    ((...args: unknown[]) => write({ unit: activeUnitId, name, args })) as QueueableApi[K];
  const nothingToFlush = () => {};
  const setNotes: QueueableApi["setNotes"] = (sectionId, itemId, notes) => {
    echoFinding(setResults, activeUnitId, sectionId, itemId, { notes });
    // Committed, not `setNotes`: that one only starts an idle timer.
    write({ unit: activeUnitId, name: "commitNotes", args: [sectionId, itemId, notes] });
  };
  const waiting: QueueableApi = {
    getResult,
    // A rating and typing show at once; only the doc write waits.
    setRating: (sectionId, itemId, rating) => {
      echoFinding(setResults, activeUnitId, sectionId, itemId, { rating });
      write({ unit: activeUnitId, name: "setRating", args: [sectionId, itemId, rating] });
    },
    setNotes,
    commitNotes: queued("commitNotes"),
    setItemValue: queued("setItemValue"),
    setItemAttribute: queued("setItemAttribute"),
    toggleCannedComment: queued("toggleCannedComment"),
    setDefectFields: queued("setDefectFields"),
    setCannedChoices: queued("setCannedChoices"),
    setCannedComment: queued("setCannedComment"),
    setCannedFlagged: queued("setCannedFlagged"),
    // Joined to the shown text: a blur commits the whole field, so a comment that is
    // queued but not shown would be overwritten. Same join as `appendNote`.
    insertComment: (sectionId, itemId, text, withExtraNewline) => {
      const shown = (getResult(itemId, sectionId).notes as string | undefined) ?? "";
      setNotes(sectionId, itemId, shown ? shown.trimEnd() + (withExtraNewline ? "\n\n" : "\n") + text : text);
    },
    // These two answer from current state, so they report "nothing written".
    cloneLast: () => false,
    batchSetRating: () => 0,
    addPhotoToItem: queued("addPhotoToItem"),
    addPhotoToDefect: queued("addPhotoToDefect"),
    addPendingPhoto,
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
