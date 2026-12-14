// @vitest-environment happy-dom
import { useLayoutEffect } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { isResultsDocReady } from "~/lib/collab/results-doc-ready";
import { readResultMap, type ResultMap } from "~/lib/collab/results-binding";
import { seedResultsDoc } from "../../server/lib/collab/results-doc";
import { findingKey } from "./findings/shared";
import { readFindingQueue, saveFindingQueue } from "~/lib/collab/finding-queue";
import { READY_TIMEOUT_MS, useFindings } from "./useFindings";

const KEY = findingKey(null, "s1", "i1");

function seededServer(): Y.Doc {
  const server = new Y.Doc();
  seedResultsDoc(server, [{ findingKey: KEY as never }]);
  return server;
}
const pull = (from: Y.Doc, to: Y.Doc) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from));

function setup(doc: Y.Doc, results: ResultMap = {}) {
  const setResults = vi.fn();
  const setSaveStatus = vi.fn();
  const view = renderHook(
    ({ ready }: { ready: boolean }) =>
      useFindings(results, setResults, {} as never, {
        sectionIdForItem: () => "s1",
        setDirty: () => {},
        setSaveStatus,
        inspectionId: "insp-1",
        collab: { doc, ready },
      }),
    { initialProps: { ready: false } },
  );
  return { ...view, setResults, setSaveStatus };
}

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe("useFindings before the doc is ready", () => {
  it("queues writes, says saving, and keeps them through the first sync", () => {
    const server = seededServer();
    const doc = new Y.Doc();
    const { result, rerender, setSaveStatus } = setup(doc);
    act(() => {
      result.current.setRating("s1", "i1", "Defect");
      result.current.commitNotes("s1", "i1", "Cracked flashing");
      result.current.addPhotoToItem("i1", "p1");
    });
    expect(readResultMap(doc)[KEY]).toBeUndefined();
    expect(setSaveStatus.mock.calls).toEqual([["saving"], ["saving"], ["saving"]]);

    pull(server, doc);
    rerender({ ready: true });
    pull(doc, server);
    for (const side of [doc, server]) {
      expect(readResultMap(side)[KEY]).toMatchObject({ rating: "Defect", notes: "Cracked flashing", photos: [{ key: "p1" }] });
    }
    expect(setSaveStatus).toHaveBeenLastCalledWith("idle");
  });

  it("shows typing and ratings at once but leaves the doc alone", () => {
    vi.useFakeTimers();
    const doc = new Y.Doc();
    const { result, setResults } = setup(doc);
    act(() => result.current.setNotes("s1", "i1", "Crack"));
    const echo = setResults.mock.calls[0]![0] as (prev: ResultMap) => ResultMap;
    expect(echo({})[KEY]?.notes).toBe("Crack");
    act(() => result.current.setRating("s1", "i1", "Defect"));
    const rated = setResults.mock.calls[1]![0] as (prev: ResultMap) => ResultMap;
    expect(rated({ [KEY]: { notes: "Crack" } } as never)[KEY]).toMatchObject({ rating: "Defect", notes: "Crack" });
    act(() => void vi.advanceTimersByTime(READY_TIMEOUT_MS - 1));
    expect(readResultMap(doc)[KEY]).toBeUndefined();
  });

  it("replays the queue after a reload, shows it at once, and clears the saved copy", () => {
    const first = setup(new Y.Doc());
    act(() => {
      first.result.current.setRating("s1", "i1", "Defect");
      first.result.current.setNotes("s1", "i1", "Cra");
      first.result.current.setNotes("s1", "i1", "Crack");
      first.result.current.addPendingPhoto("s1", "i1", null, "pending-1");
      first.result.current.toggleCannedComment("s1", "i1", "defects", "d1", true);
      first.result.current.addPendingPhoto("s1", "i1", { kind: "canned", id: "d1" }, "pending-2");
    });
    expect(readFindingQueue("insp-1").map((w) => w.name)).toEqual([
      "setRating", "commitNotes", "addPendingPhoto", "toggleCannedComment", "addPendingPhoto",
    ]);
    first.unmount();

    const doc = new Y.Doc();
    const { rerender, setResults, setSaveStatus } = setup(doc);
    const shown = setResults.mock.calls.reduce<ResultMap>((prev, [fn]) => (fn as (p: ResultMap) => ResultMap)(prev), {});
    expect(shown[KEY]).toMatchObject({ rating: "Defect", notes: "Crack" });
    expect(setSaveStatus).toHaveBeenLastCalledWith("saving");

    pull(seededServer(), doc);
    rerender({ ready: true });
    expect(readResultMap(doc)[KEY]).toMatchObject({ rating: "Defect", notes: "Crack", photos: [{ pendingId: "pending-1" }] });
    expect(JSON.stringify(readResultMap(doc)[KEY]?.tabs)).toContain("pending-2");
    expect(readFindingQueue("insp-1")).toEqual([]);
  });

  it("replays before a newer edit can reach the doc", () => {
    const doc = new Y.Doc();
    const { result, rerender } = renderHook(
      ({ ready }: { ready: boolean }) => {
        const findings = useFindings({}, () => {}, {} as never, {
          sectionIdForItem: () => "s1",
          setDirty: () => {},
          setSaveStatus: () => {},
          inspectionId: "insp-1",
          collab: { doc, ready },
        });
        // The earliest anything outside the hook can use the live API.
        useLayoutEffect(() => {
          if (ready) findings.setRating("s1", "i1", "Newer");
        }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
        return findings;
      },
      { initialProps: { ready: false } },
    );
    act(() => result.current.setRating("s1", "i1", "Older"));
    rerender({ ready: true });
    expect(readResultMap(doc)[KEY]?.rating).toBe("Newer");
  });

  it("shows an inserted comment at once, joined to the text already there", () => {
    const doc = new Y.Doc();
    const { result, rerender, setResults } = setup(doc, { [KEY]: { notes: "Typed " } } as never);
    act(() => result.current.insertComment("s1", "i1", "Picked"));
    const echo = setResults.mock.calls[0]![0] as (prev: ResultMap) => ResultMap;
    expect(echo({})[KEY]?.notes).toBe("Typed\nPicked");
    rerender({ ready: true });
    expect(readResultMap(doc)[KEY]?.notes).toBe("Typed\nPicked");
  });

  it("skips a saved write it cannot run and keeps the rest", () => {
    saveFindingQueue("insp-1", [
      { unit: null, name: "retiredWrite" as never, args: [] },
      { unit: "u1", name: "setRating", args: ["s1", "i1", "Defect"] },
    ]);
    const doc = new Y.Doc();
    setup(doc).rerender({ ready: true });
    expect(readResultMap(doc)[findingKey("u1", "s1", "i1")]?.rating).toBe("Defect");
  });

  it("runs a write started before the doc was ready and finished after", () => {
    const { result, rerender } = setup(new Y.Doc());
    const { whenReady } = result.current;
    rerender({ ready: true });
    const run = vi.fn();
    whenReady(run);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("puts the queue in the local doc when no sync ever arrives", () => {
    vi.useFakeTimers();
    const doc = new Y.Doc();
    const { result } = setup(doc);
    act(() => result.current.setRating("s1", "i1", "Defect"));
    act(() => void vi.advanceTimersByTime(READY_TIMEOUT_MS));
    expect(readResultMap(doc)[KEY]?.rating).toBe("Defect");
  });
});

describe("isResultsDocReady", () => {
  it("needs the server's structure, from the server or from a saved copy", () => {
    const empty = new Y.Doc();
    const restored = new Y.Doc();
    pull(seededServer(), restored);
    expect(isResultsDocReady({ doc: empty, persistenceSynced: false, synced: false })).toBe(false);
    expect(isResultsDocReady({ doc: empty, persistenceSynced: true, synced: false })).toBe(false);
    expect(isResultsDocReady({ doc: restored, persistenceSynced: true, synced: false })).toBe(true);
    expect(isResultsDocReady({ doc: empty, persistenceSynced: true, synced: true })).toBe(true);
  });
});
