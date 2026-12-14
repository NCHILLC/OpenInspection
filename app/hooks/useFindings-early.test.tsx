// @vitest-environment happy-dom
import { useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, it, expect } from "vitest";
import * as Y from "yjs";
import { readResultMap, type ResultMap } from "~/lib/collab/results-binding";
import { loadResultsProjection, seedResultsDoc, upsertCanned } from "../../server/lib/collab/results-doc";
import type { ResultsProjection } from "../../server/lib/collab/results-doc.types";
import { DefectFieldsRow } from "~/components/editor/DefectFieldsRow";
import { buildDefectStates } from "~/routes/inspection-edit/defect-states";
import { FormField } from "~/components/form/FormField";
import { buildQueueableApi, readFindingQueue, type QueueableApi } from "~/lib/collab/finding-queue";
import { useFindings } from "./useFindings";

const key = "_default:s:i";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function useEditorFindings(
  doc: Y.Doc,
  ready: boolean,
  initial: ResultMap = {},
  activeUnitId: string | null = null,
) {
  const [results, setResults] = useState(initial);
  const [, setDirty] = useState(false);
  const [, setSaveStatus] = useState("idle");
  return useFindings(results, setResults, {} as never, {
    inspectionId: "inspection",
    sectionIdForItem: () => "s",
    activeUnitId,
    setDirty,
    setSaveStatus,
    collab: { doc, ready },
  });
}

it("queues only selected ratings in the original unit and replays Undo in order", () => {
  const doc = new Y.Doc();
  const { result, rerender } = renderHook(
    ({ ready, unit }) => useEditorFindings(doc, ready, {}, unit),
    { initialProps: { ready: false, unit: "A" } },
  );
  const items = [{ id: "i" }, { id: "j" }, { id: "k" }];
  const selected = { i: true, j: true, k: false };
  act(() => {
    expect(result.current.batchSetRating("s", items, selected, "Inspected")).toBe(2);
  });
  expect(result.current.getResult("i").rating).toBe("Inspected");
  expect(result.current.getResult("j").rating).toBe("Inspected");
  expect(result.current.getResult("k").rating).toBeUndefined();
  selected.i = false;
  act(() => result.current.setRating("s", "j", null));
  expect(readResultMap(doc)).toEqual({});
  rerender({ ready: false, unit: "B" });
  expect(result.current.getResult("i").rating).toBeUndefined();
  act(() => seedResultsDoc(doc, items.map(item => ({ findingKey: "A:s:" + item.id }))));
  rerender({ ready: true, unit: "B" });
  expect(readResultMap(doc)["A:s:i"]?.rating).toBe("Inspected");
  expect(readResultMap(doc)["A:s:j"]?.rating).toBeUndefined();
  expect(readResultMap(doc)["A:s:k"]?.rating).toBeUndefined();
  expect(readResultMap(doc)["B:s:i"]).toBeUndefined();
  expect(readFindingQueue("inspection")).toEqual([]);
});

it("preserves every digit typed into Year Built before sync", () => {
  const doc = new Y.Doc();
  function Year({ ready }: { ready: boolean }) {
    const findings = useEditorFindings(doc, ready);
    return (
      <FormField
        item={{ type: "number", label: "Year built", id: "i" }}
        value={(findings.getResult("i", "s").value ?? "") as number | string}
        onChange={(v) => findings.setItemValue("s", "i", v)}
      />
    );
  }
  const { rerender } = render(<Year ready={false} />);
  const el = screen.getByRole("spinbutton") as HTMLInputElement;
  for (const c of "1995")
    fireEvent.change(el, { target: { value: el.value + c } });
  expect(el.value).toBe("1995");
  expect(readResultMap(doc)).toEqual({});
  expect(readFindingQueue("inspection")).toHaveLength(1);
  act(() => seedResultsDoc(doc, [{ findingKey: key }]));
  rerender(<Year ready={true} />);
  expect(readResultMap(doc)[key]?.value).toBe(1995);
});

it("keeps an explicit severity when reopening the defect tab before sync", () => {
  const doc = new Y.Doc();
  function Row({ ready, show }: { ready: boolean; show: boolean }) {
    const findings = useEditorFindings(doc, ready, {
      [key]: { tabs: { defects: [{ cannedId: "d", included: true }] } },
    });
    return show ? (
      <DefectFieldsRow
        cannedId="d"
        value={buildDefectStates(findings.getResult("i", "s")).get("d")!}
        locationSuggestions={[]}
        onChange={(id, p) => findings.setDefectFields("s", "i", id, p)}
        categories={[
          { id: "minor", name: "Minor" },
          { id: "safety", name: "Safety" },
        ]}
        templateCategory="Minor"
      />
    ) : null;
  }
  const { rerender } = render(<Row ready={false} show />);
  fireEvent.click(screen.getByTestId("defect-severity-safety"));
  rerender(<Row ready={false} show={false} />);
  rerender(<Row ready={false} show />);
  expect(screen.getByTestId("defect-severity-safety").getAttribute("aria-checked")).toBe("true");
  expect(readResultMap(doc)).toEqual({});
  act(() => {
    seedResultsDoc(doc, [{ findingKey: key }]);
    upsertCanned(doc, key, "defects", { cannedId: "d", included: true });
  });
  expect(screen.getByTestId("defect-severity-safety").getAttribute("aria-checked")).toBe("true");
  rerender(<Row ready={true} show />);
  expect(buildDefectStates(readResultMap(doc)[key]).get("d")?.category).toBe(
    "safety",
  );
});

it("restores pending field values and merges defect patches without dropping siblings", () => {
  const doc = new Y.Doc();
  const initial = {
    [key]: {
      attributes: { existing: true },
      tabs: { defects: [
        { cannedId: "d", included: true, location: "Attic" },
        { cannedId: "other", included: true },
      ] },
    },
  };
  const openEditor = () => renderHook(() => useEditorFindings(doc, false, initial));
  const first = openEditor();
  act(() => {
    first.result.current.setItemValue("s", "i", 0);
    first.result.current.setItemAttribute("s", "i", "new", false);
    first.result.current.setDefectFields("s", "i", "d", { category: "safety" });
  });
  first.unmount();
  const restored = openEditor();
  expect(restored.result.current.getResult("i")).toMatchObject({
    value: 0,
    attributes: { existing: true, new: false },
    tabs: { defects: [
      { cannedId: "d", included: true, location: "Attic", category: "safety" },
      { cannedId: "other", included: true },
    ] },
  });
  expect(readResultMap(doc)).toEqual({});
});

// Every write the editor can make, as a pair of taps on an item that already has
// something in each list. Shown before the sync must equal saved after it.
const WRITES: Partial<Record<keyof QueueableApi, (f: QueueableApi) => void>> = {
  setRating: (f) => f.setRating("s", "i", "Repair"),
  setNotes: (f) => f.setNotes("s", "i", "Typed"),
  commitNotes: (f) => f.commitNotes("s", "i", "Committed"),
  setItemValue: (f) => f.setItemValue("s", "i", 1995),
  setItemAttribute: (f) => f.setItemAttribute("s", "i", "fuel", "Gas"),
  toggleCannedComment: (f) => {
    f.toggleCannedComment("s", "i", "information", "new", true);
    f.toggleCannedComment("s", "i", "defects", "d", false);
  },
  setDefectFields: (f) => {
    f.setDefectFields("s", "i", "d", { location: "Attic" });
    f.setDefectFields("s", "i", "unsaved", { category: "safety" });
  },
  setCannedChoices: (f) => f.setCannedChoices("s", "i", "information", "n", ["Asphalt"]),
  setCannedComment: (f) => f.setCannedComment("s", "i", "defects", "d", "Rewritten"),
  setCannedFlagged: (f) => f.setCannedFlagged("s", "i", "limitations", "l", true),
  insertComment: (f) => f.insertComment("s", "i", "Picked"),
  cloneLast: (f) => expect(f.cloneLast("s", "i", [{ id: "before" }, { id: "i" }], "rating_notes")).toBe(true),
  batchSetRating: (f) => expect(f.batchSetRating("s", [{ id: "i" }], { i: true }, "Repair")).toBe(1),
  addPhotoToItem: (f) => f.addPhotoToItem("i", "new.jpg"),
  addPhotoToDefect: (f) => f.addPhotoToDefect("i", { kind: "canned", id: "d" }, "defect.jpg"),
  addPendingPhoto: (f) => {
    for (const id of ["p3", "p4"]) f.addPendingPhoto("s", "i", null, id);
    f.addPendingPhoto("s", "i", { kind: "custom", id: "c" }, "p5");
  },
  addCustomDefect: (f) => f.addCustomDefect("s", "i", { id: "c2", title: "Loose rail", comment: "", included: true }),
  toggleCustomDefect: (f) => f.toggleCustomDefect("s", "i", "c", false),
  addCustomLimitation: (f) => f.addCustomLimitation("s", "i", { id: "x2", title: "Snow", comment: "", included: true }),
  toggleCustomLimitation: (f) => f.toggleCustomLimitation("s", "i", "x", false),
  attachRepairItem: (f) =>
    f.attachRepairItem("i", { recommendationId: "r2", summarySnapshot: "Fix", contractorTypeSnapshot: null, attachedAt: 2 }),
  detachRepairItem: (f) => f.detachRepairItem("i", "r"),
};
const NOT_WRITES = ["getResult", "getPhotoCount", "debounceSave", "saveNow"];

const SAVED: ResultsProjection = {
  "_default:s:before": { rating: "Defect", notes: "Cloned" },
  [key]: {
    rating: "Inspected",
    notes: "Old",
    attributes: { age: 4 },
    photos: [
      { key: "a.jpg" },
      { key: "", pendingUpload: true, pendingId: "p1" },
      { key: "", pendingUpload: true, pendingId: "p2" },
    ],
    recommendations: [{ recommendationId: "r", summarySnapshot: "Old fix", contractorTypeSnapshot: null, attachedAt: 1 }],
    tabs: {
      information: [{ cannedId: "n", included: true }],
      limitations: [{ cannedId: "l", included: true }],
      defects: [{ cannedId: "d", included: true, category: "minor" }],
    },
    customComments: {
      limitations: [{ id: "x", title: "Locked", comment: "", included: true }],
      defects: [{ id: "c", title: "Crack", comment: "", included: true }],
    },
  },
};

it("covers every write the queue can hold", () => {
  const api = buildQueueableApi(new Y.Doc(), {} as never);
  expect(Object.keys(WRITES).sort()).toEqual(Object.keys(api).filter((name) => !NOT_WRITES.includes(name)).sort());
});

it.each(Object.entries(WRITES))("shows %s before the sync exactly as it is saved after", (_name, run) => {
  const server = new Y.Doc();
  loadResultsProjection(server, SAVED);
  const initial = readResultMap(server);
  const doc = new Y.Doc();
  const { result, rerender } = renderHook(({ ready }) => useEditorFindings(doc, ready, initial), {
    initialProps: { ready: false },
  });
  act(() => run(result.current));
  const shown = result.current.getResult("i", "s");
  expect(shown).not.toEqual(initial[key]);
  expect(readResultMap(doc)).toEqual({});

  // The server's copy lands before the ready flag and must not hide the edit.
  act(() => Y.applyUpdate(doc, Y.encodeStateAsUpdate(server)));
  expect(result.current.getResult("i", "s")).toEqual(shown);
  act(() => rerender({ ready: true }));
  expect(readResultMap(doc)[key]).toEqual(shown);
  expect(result.current.getResult("i", "s")).toEqual(shown);
});
