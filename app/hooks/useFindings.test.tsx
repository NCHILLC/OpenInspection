// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { isResultsDocReady } from "~/lib/collab/results-doc-ready";
import { readResultMap, type ResultMap } from "~/lib/collab/results-binding";
import { seedResultsDoc } from "../../server/lib/collab/results-doc";
import { findingKey } from "./findings/shared";
import { READY_TIMEOUT_MS, useFindings } from "./useFindings";

const KEY = findingKey(null, "s1", "i1");

function seededServer(): Y.Doc {
  const server = new Y.Doc();
  seedResultsDoc(server, [{ findingKey: KEY as never }]);
  return server;
}
const pull = (from: Y.Doc, to: Y.Doc) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from));

function setup(doc: Y.Doc) {
  const setResults = vi.fn();
  const setSaveStatus = vi.fn();
  const view = renderHook(
    ({ ready }: { ready: boolean }) =>
      useFindings({}, setResults, {} as never, {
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

  it("shows typing at once but does not let the note's idle timer write the doc", () => {
    vi.useFakeTimers();
    const doc = new Y.Doc();
    const { result, setResults } = setup(doc);
    act(() => result.current.setNotes("s1", "i1", "Crack"));
    const echo = setResults.mock.calls[0]![0] as (prev: ResultMap) => ResultMap;
    expect(echo({})[KEY]?.notes).toBe("Crack");
    act(() => void vi.advanceTimersByTime(READY_TIMEOUT_MS - 1));
    expect(readResultMap(doc)[KEY]).toBeUndefined();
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
