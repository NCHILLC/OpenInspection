import { useEffect, useRef } from "react";

/**
 * Patch the editor's local status to Completed once a publish answer says the server completed the inspection.
 *
 * "Mark complete and publish" runs two server steps, and the publish can be refused after the complete step
 * landed, so the answer carries `completed` and the header follows it instead of guessing before the request.
 * One-shot per answer for the same reason as useCompletedRevalidation: the fetcher keeps the same data
 * reference until the next submit while the caller's closures change on every render.
 */
export function usePublishCompletedStatus(
    fetcherState: string,
    fetcherData: { completed?: boolean } | undefined,
    onCompleted: () => void,
): void {
    const lastHandled = useRef<unknown>(null);
    useEffect(() => {
        if (fetcherState !== "idle" || !fetcherData?.completed || lastHandled.current === fetcherData) return;
        lastHandled.current = fetcherData;
        onCompleted();
        // `onCompleted` is called, never compared: it is a new closure on every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fetcherState, fetcherData]);
}
