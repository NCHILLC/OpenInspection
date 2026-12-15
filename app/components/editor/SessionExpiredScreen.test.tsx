// @vitest-environment happy-dom
/**
 * A lapsed sign-in must be impossible to work past, and must cost nothing that
 * is already on the device. The socket let in before the lapse stays open, so
 * the refusal here comes from the photo queue's own upload.
 *
 * The 200 and 500 cases are the controls: a screen that appeared on any failed
 * upload would pass the first test alone, and would lock a signed-in inspector
 * out of the report.
 */
import "fake-indexeddb/auto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type * as Y from "yjs";

import { usePresence } from "~/hooks/usePresence";
import { deletePendingMedia, listPendingMedia } from "~/lib/collab/media-pending-store";
import { drainMediaQueue, enqueueMedia } from "~/lib/collab/media-upload-queue";
import { buildPendingMediaUploader } from "~/lib/collab/pending-media-uploader";
import { SessionExpiredScreen } from "./SessionExpiredScreen";

vi.mock("~/lib/collab/photo-destination", () => ({
    pendingPhotoAddress: () => ({ findingKey: "_default:s1:a1" }),
}));

class OpenSocket extends EventTarget {
    static readonly OPEN = 1;
    static last: OpenSocket;
    readyState = 0;
    constructor() {
        super();
        OpenSocket.last = this;
    }
    send(): void { /* presence frames are not under test */ }
    close(): void { this.readyState = 3; }
}

function Editor() {
    const { status } = usePresence({ inspectionId: "i1", userId: "u1", userName: "Inspector" });
    return status === "expired" ? <SessionExpiredScreen /> : <p>{status}</p>;
}

const fetchMock = vi.fn();
const answer = (upload: number, session: number) =>
    fetchMock.mockImplementation((url: string) => {
        const status = url === "/api/auth/me" ? session : upload;
        return Promise.resolve({ status, ok: status === 200 });
    });

async function queueAPhotoAndUpload() {
    render(
        <MemoryRouter initialEntries={["/inspections/i1/edit?section=s1&item=a1"]}>
            <Editor />
        </MemoryRouter>,
    );
    act(() => {
        OpenSocket.last.readyState = 1;
        OpenSocket.last.dispatchEvent(new Event("open"));
    });
    await enqueueMedia({
        pendingId: "p1", inspectionId: "i1", findingKey: "_default:s1:a1",
        kind: "photo", blob: new Blob(["jpeg"], { type: "image/jpeg" }), enqueuedAt: 1,
    });
    await act(async () => {
        await drainMediaQueue({
            inspectionId: "i1",
            uploader: buildPendingMediaUploader("i1", {} as Y.Doc),
            onUploaded: () => { throw new Error("nothing should upload"); },
        });
    });
}

const queued = async () => (await listPendingMedia("i1")).map((r) => r.pendingId);

beforeEach(() => {
    vi.stubGlobal("WebSocket", OpenSocket);
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
});

afterEach(async () => {
    cleanup();
    vi.unstubAllGlobals();
    await deletePendingMedia("p1");
});

describe("a sign-in that lapses under the editor", () => {
    it("blocks it, leads back to the same item, and leaves the queued photo alone", async () => {
        answer(401, 401);
        await queueAPhotoAndUpload();

        const dialog = await waitFor(() => screen.getByTestId("session-expired-screen")) as HTMLDialogElement;
        expect(dialog.open).toBe(true);
        expect(dialog.textContent).toContain("Sign in to keep saving");
        expect(dialog.textContent).toContain("kept on this device and will save after you sign in again");
        const href = screen.getByRole("link", { name: "Sign in" }).getAttribute("href") ?? "";
        expect(href.startsWith("/login?")).toBe(true);
        expect(new URLSearchParams(href.slice("/login?".length)).get("returnTo")).toBe("/inspections/i1/edit?section=s1&item=a1");
        expect(await queued()).toEqual(["p1"]);
    });

    it("cannot be dismissed, and keeps keystrokes from the editor's shortcuts", async () => {
        answer(401, 401);
        await queueAPhotoAndUpload();
        const dialog = await waitFor(() => screen.getByTestId("session-expired-screen")) as HTMLDialogElement;

        expect(fireEvent(dialog, new Event("cancel", { cancelable: true }))).toBe(false);
        act(() => dialog.close());
        await waitFor(() => expect(dialog.open).toBe(true));

        const shortcut = vi.fn();
        window.addEventListener("keydown", shortcut);
        fireEvent.keyDown(screen.getByRole("link", { name: "Sign in" }), { key: "1" });
        window.removeEventListener("keydown", shortcut);
        expect(shortcut).not.toHaveBeenCalled();
    });

    it("still appears when the first session check gets no usable answer", async () => {
        let checks = 0;
        fetchMock.mockImplementation((url: string) => {
            const status = url === "/api/auth/me" && ++checks === 1 ? 500 : 401;
            return Promise.resolve({ status, ok: false });
        });
        await queueAPhotoAndUpload();

        await waitFor(() => screen.getByTestId("session-expired-screen"), { timeout: 5000 });
        expect(await queued()).toEqual(["p1"]);
    }, 10_000);

    it("does not appear when the API says the session is live", async () => {
        answer(401, 200);
        await queueAPhotoAndUpload();
        await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/auth/me"));
        expect(screen.queryByTestId("session-expired-screen")).toBeNull();
        expect(await queued()).toEqual(["p1"]);
    });

    it("does not ask about the session when an upload fails for another reason", async () => {
        answer(500, 401);
        await queueAPhotoAndUpload();
        expect(fetchMock).not.toHaveBeenCalledWith("/api/auth/me");
        expect(screen.queryByTestId("session-expired-screen")).toBeNull();
    });
});
