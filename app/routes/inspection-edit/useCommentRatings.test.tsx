// @vitest-environment happy-dom
import { useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import * as Y from "yjs";
import { useFindings } from "~/hooks/useFindings";
import { readResultMap, setRating } from "~/lib/collab/results-binding";
import { useCommentRatings } from "./useCommentRatings";

afterEach(() => { cleanup(); localStorage.clear(); });

function setup() {
    const doc = new Y.Doc();
    const noop = () => {};
    const view = renderHook(({ ready }) => {
        const [results, setResults] = useState(readResultMap(doc));
        const api = useFindings(results, setResults, {} as never, {
            inspectionId: "test", sectionIdForItem: () => "s", activeUnitId: "unit",
            setDirty: noop, setSaveStatus: noop, collab: { doc, ready },
        });
        return useCommentRatings(api, [], "unit", () => ({ type: "rich", label: "Roof" }));
    }, { initialProps: { ready: false } });
    return { doc, ...view };
}

it("rates included defects only and preserves a rating received during sync", () => {
    const { doc, result, rerender } = setup();
    act(() => result.current.findings.toggleCannedComment("s", "i", "defects", "d", true));
    expect(result.current.findings.getResult("i", "s").rating).toBe("Inspected");
    setRating(doc, "s", "i", "Not Inspected", "unit");
    rerender({ ready: true });
    act(() => {
        result.current.findings.toggleCustomDefect("s", "i", "custom", true);
        result.current.findings.addCustomDefect("s", "new", { id: "c", included: true, title: "Loose" });
        result.current.findings.toggleCannedComment("s", "off", "defects", "d", false);
        result.current.findings.addCustomDefect("s", "edit", { id: "c", location: "Front" });
    });
    const map = readResultMap(doc);
    expect(map["unit:s:i"].rating).toBe("Not Inspected");
    expect(map["unit:s:new"].rating).toBe("Inspected");
    expect(map["unit:s:off"]?.rating).toBeFalsy();
    expect(map["unit:s:edit"]?.rating).toBeFalsy();
    expect(map["_default:s:new"]).toBeUndefined();
});

it.each(["information", "limitations"])("prompts on %s and respects the explicit choice", tab => {
    const { doc, result, rerender } = setup();
    rerender({ ready: true });
    act(() => result.current.findings.toggleCannedComment("s", "i", tab, "c", true));
    expect(readResultMap(doc)["unit:s:i"].rating).toBeFalsy();
    render(<>{result.current.ratingPrompt}</>);
    fireEvent.click(screen.getAllByRole("radio")[1]);
    expect(readResultMap(doc)["unit:s:i"].rating).toBe("Not Inspected");
    act(() => result.current.findings.toggleCannedComment("s", "i", "defects", "d", true));
    expect(readResultMap(doc)["unit:s:i"].rating).toBe("Not Inspected");
});
