import { useState } from "react";
import { Modal } from "@core/shared-ui";
import { RatingButtonRow } from "~/components/editor/RatingButtonRow";
import type { useFindings } from "~/hooks/useFindings";
import { FALLBACK_RATING_LEVELS, ratingForFindingsActivation, type EditorRatingLevel } from "~/lib/rating-levels";
import { m } from "~/paraglide/messages";

type Findings = ReturnType<typeof useFindings>;

export function useCommentRatings(api: Findings, ratings: EditorRatingLevel[], unit: string | null,
    findItem: (id: string) => { type: string; label: string } | null) {
    const [prompt, setPrompt] = useState<{ section: string; item: string; unit: string | null; label: string } | null>(null);
    const levels = ratings.length ? ratings : FALLBACK_RATING_LEVELS;
    function selected(section: string, item: string, defect: boolean) {
        const field = findItem(item);
        if (field?.type !== "rich" || api.getResult(item, section).rating) return;
        const rating = defect && ratingForFindingsActivation(null, levels);
        if (rating) api.setRating(section, item, rating, "ifBlank");
        else setPrompt({ section, item, unit, label: field.label });
    }

    const findings: Findings = {
        ...api,
        toggleCannedComment(section, item, tab, id, included) {
            api.toggleCannedComment(section, item, tab, id, included);
            if (included) selected(section, item, tab === "defects");
        },
        addCustomDefect(section, item, entry) {
            api.addCustomDefect(section, item, entry);
            // Inline edits share this API but do not select the comment.
            if (entry.included) selected(section, item, true);
        },
        toggleCustomDefect(section, item, id, included) {
            api.toggleCustomDefect(section, item, id, included);
            if (included) selected(section, item, true);
        },
        addCustomLimitation(section, item, entry) {
            api.addCustomLimitation(section, item, entry);
            if (entry.included) selected(section, item, false);
        },
        toggleCustomLimitation(section, item, id, included) {
            api.toggleCustomLimitation(section, item, id, included);
            if (included) selected(section, item, false);
        },
    };
    const ratingPrompt = prompt && prompt.unit === unit && !api.getResult(prompt.item, prompt.section).rating ? (
        <Modal open size="sm" title={m.editor_rating_aria() + " · " + prompt.label} onClose={() => setPrompt(null)}>
            <RatingButtonRow levels={levels} activeLevel={null} wrap onRating={rating => {
                api.setRating(prompt.section, prompt.item, rating, "ifBlank");
                setPrompt(null);
            }} />
        </Modal>
    ) : null;
    return { findings, ratingPrompt };
}
