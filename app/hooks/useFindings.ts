import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { logFieldEvent } from "~/lib/field-log";
import type { ResultMap } from "./useInspection";
import {
  cloneSource,
  findingKey,
  type FindingsOptions,
  type AttachedRepairItem,
} from "./findings/shared";
import { bindResultMap } from "~/lib/collab/results-binding";
import { buildQueueableApi, echoQueuedWrite, readFindingQueue, saveFindingQueue, type QueueableApi, type QueuedWrite } from "~/lib/collab/finding-queue";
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
  // The effects below must not re-run when a render hands over a new lookup.
  const sectionIdRef = useRef(sectionIdForItem);
  sectionIdRef.current = sectionIdForItem;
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
    (...entries: QueuedWrite[]): void => {
      if (isLiveRef.current) {
        entries.forEach(runWrite);
        return;
      }
      const queue = queueRef.current;
      for (const entry of entries) {
        const last = queue[queue.length - 1];
        // Consecutive keystrokes replace the same scalar in the same unit.
        if (
          (entry.name === "commitNotes" || entry.name === "setItemValue") && last?.name === entry.name &&
          last.unit === entry.unit && last.args[0] === entry.args[0] && last.args[1] === entry.args[1]
        ) queue.pop();
        queue.push(entry);
        echoQueuedWrite(setResults, sectionIdRef.current, entry);
      }
      saveFindingQueue(inspectionId, queue);
      setSaveStatus("saving");
    },
    [inspectionId, runWrite, setResults, setSaveStatus],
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

  // The first server projection can arrive before the ready flag. Keep the
  // pending choices visible across that render or the defect row can see an
  // empty severity and write its default over the inspector's choice (#143).
  useEffect(() => {
    if (!doc) return;
    return bindResultMap(doc, (next) => {
      setResults(() => next);
      for (const entry of queueRef.current) echoQueuedWrite(setResults, sectionIdRef.current, entry);
    });
  }, [doc, setResults]);

  // Writes an earlier page load left behind. Before the flush effect below, so a
  // doc that is ready on the first pass still gets them.
  // shortcut: a replayed rating or note wins over a newer edit to the same item from
  // another device; save the value it replaced if two devices ever share an inspection.
  useLayoutEffect(() => {
    queueRef.current = readFindingQueue(inspectionId);
    if (queueRef.current.length === 0) return;
    for (const entry of queueRef.current) echoQueuedWrite(setResults, sectionIdRef.current, entry);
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
    ((...args: Parameters<QueueableApi[K]>) =>
      write({ unit: activeUnitId, name, args } as QueuedWrite)) as QueueableApi[K];
  const nothingToFlush = () => {};
  // Queue the actual note write. The live setNotes would start an idle timer.
  const setNotes = queued("commitNotes");
  const waiting: QueueableApi = {
    getResult,
    setRating: queued("setRating"),
    setNotes,
    commitNotes: setNotes,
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
    // Copied now, from what is on screen: the earlier item can change before the replay.
    cloneLast: (sectionId, itemId, sectionItems, scope) => {
      const copied = cloneSource(getResult, sectionId, itemId, sectionItems, scope);
      if (!copied) return false;
      waiting.setRating(sectionId, itemId, (copied.rating as string | null) ?? null);
      if (typeof copied.notes === "string") setNotes(sectionId, itemId, copied.notes);
      return true;
    },
    batchSetRating: (sectionId, items, selected, rating) => {
      // Snapshot the selected ids now. Later selection changes and Undo must
      // not change which items receive the original rating.
      const entries = items.filter(item => selected[item.id]).map<QueuedWrite>(item => ({
        unit: activeUnitId, name: "setRating", args: [sectionId, item.id, rating],
      }));
      if (entries.length) write(...entries);
      return entries.length;
    },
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
