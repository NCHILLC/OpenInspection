// @vitest-environment happy-dom
/**
 * "Mark complete and publish" must leave the header matching what the server stored.
 *
 * The status used to be patched to Completed BEFORE the request, so a refused publish that never completed
 * anything still showed Completed. The patch now waits for the answer and follows its `completed` flag.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { usePublishCompletedStatus } from "./usePublishCompletedStatus";

type Data = { ok: boolean; completed?: boolean } | undefined;

function Probe({ state, data, onCompleted }: { state: string; data: Data; onCompleted: () => void }) {
  usePublishCompletedStatus(state, data, onCompleted);
  return null;
}

afterEach(cleanup);

describe("usePublishCompletedStatus", () => {
  it("marks the inspection completed when a refused publish still completed it", () => {
    const onCompleted = vi.fn();
    render(<Probe state="idle" data={{ ok: false, completed: true }} onCompleted={onCompleted} />);
    expect(onCompleted).toHaveBeenCalledTimes(1);
  });

  it("leaves the status alone when the publish was refused before anything was completed", () => {
    const onCompleted = vi.fn();
    render(<Probe state="idle" data={{ ok: false, completed: false }} onCompleted={onCompleted} />);
    render(<Probe state="idle" data={{ ok: false }} onCompleted={onCompleted} />);
    expect(onCompleted).not.toHaveBeenCalled();
  });

  it("does not patch while the request is still in flight", () => {
    const onCompleted = vi.fn();
    render(<Probe state="submitting" data={{ ok: true, completed: true }} onCompleted={onCompleted} />);
    expect(onCompleted).not.toHaveBeenCalled();
  });

  it("patches once per answer, however often the host re-renders", () => {
    const onCompleted = vi.fn();
    const data = { ok: true, completed: true };
    const { rerender } = render(<Probe state="idle" data={data} onCompleted={onCompleted} />);
    rerender(<Probe state="idle" data={data} onCompleted={() => onCompleted()} />);
    expect(onCompleted).toHaveBeenCalledTimes(1);
  });
});
