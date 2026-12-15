import { useEffect, useRef } from "react";
import { buttonClasses } from "@core/shared-ui";
import { m } from "~/paraglide/messages";
import { SignInAgainLink } from "./SignInAgainLink";

/**
 * Covers the editor while there is no session, so nobody keeps writing a report
 * that is not reaching the server.
 *
 * A modal `<dialog>` and not the shared `Modal`: that one can be dismissed, and
 * sits below the camera, the photo markup and speed mode. The browser's top
 * layer is above all of them and makes everything behind it inert. Nothing
 * queued on the device is touched; it uploads after the next sign-in.
 */
export function SessionExpiredScreen() {
    const ref = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        const show = (): void => { if (!dialog.open) dialog.showModal(); };
        // Neither Escape nor a phone's back gesture dismisses it. A browser
        // overrides a repeated refusal, so a close is answered by reopening.
        const refuse = (e: Event): void => e.preventDefault();
        // The editor's shortcuts listen on `window`: 1-5 would rate the item behind.
        const holdKeys = (e: Event): void => e.stopPropagation();
        dialog.addEventListener("cancel", refuse);
        dialog.addEventListener("close", show);
        dialog.addEventListener("keydown", holdKeys);
        show();
        return () => {
            dialog.removeEventListener("cancel", refuse);
            dialog.removeEventListener("close", show);
            dialog.removeEventListener("keydown", holdKeys);
            dialog.close();
        };
    }, []);

    return (
        <dialog
            ref={ref}
            tabIndex={-1}
            data-testid="session-expired-screen"
            aria-labelledby="session-expired-title"
            aria-describedby="session-expired-body"
            className="fixed inset-0 m-0 h-full w-full max-h-none max-w-none bg-ih-bg-card p-6"
        >
            <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
                <h2 id="session-expired-title" className="text-xl font-bold text-ih-fg-1">
                    {m.editor_session_screen_title()}
                </h2>
                <p id="session-expired-body" className="max-w-sm text-sm text-ih-fg-2">
                    {m.editor_session_screen_body()}
                </p>
                <SignInAgainLink className={buttonClasses({ variant: "primary", size: "lg", className: "w-full max-w-sm" })}>
                    {m.editor_session_screen_action()}
                </SignInAgainLink>
            </div>
        </dialog>
    );
}
