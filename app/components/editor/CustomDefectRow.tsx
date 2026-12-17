import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Icon } from "@core/shared-ui";
import { CannedCommentRow } from "../editor-shared/CannedCommentRow";
import { DefectLocationField } from "./DefectFieldsRow";
import { DefectCameraButton } from "./DefectRowActions";
import { CustomDefectCategorySelect } from "./CustomDefectForm";
import { DEFECT_TRADE_LABELS } from "../../lib/defect-fields";
import type { CustomDefect, CustomDefectPatch } from "../../lib/custom-defects";
import { m } from "~/paraglide/messages";

type Target = { kind: "canned" | "custom"; id: string };

export interface CustomDefectRowProps {
    defect: CustomDefect & { photos?: Array<{ key: string }> };
    categoryColor?: Map<string, string>;
    onToggle?: (customId: string, included: boolean) => void;
    defectPhotoChip: (target: Target, photos: Array<{ key: string }>, name?: string) => ReactNode;
    onCamera?: (target: Target, name: string) => void;
    /** Writes the defect's location, category, comment or flag in place. Absent → read-only row. */
    onFields?: (customId: string, patch: CustomDefectPatch) => void;
    /** The tenant's defect categories, for the category picker. */
    categories?: Array<{ id: string; name: string }>;
    locationSuggestions: string[];
    /** A copy the inspector just made: scroll it into view, location field showing. */
    focusOnMount?: boolean;
}

/** A field-authored (or copied) defect: a CannedCommentRow with the "inspector-added" badge. */
export function CustomDefectRow({
    defect: cd, categoryColor, onToggle, defectPhotoChip, onCamera, onFields, categories, locationSuggestions, focusOnMount,
}: CustomDefectRowProps) {
    const ref = useRef<HTMLDivElement>(null);
    const included = cd.included !== false;
    const [editing, setEditing] = useState(false);
    // The row is a <label>: a click on its buttons must not toggle the checkbox.
    const stop = (fn: () => void) => (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); fn(); };
    const canEdit = included && !!onFields;
    useEffect(() => {
        // No focus: a text field would raise the phone keyboard over the location chips.
        if (focusOnMount) ref.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    }, [focusOnMount]);
    return (
        <div ref={ref} data-custom-defect-id={cd.id}>
            <CannedCommentRow
                as="label"
                selected={included}
                title={cd.title}
                category={cd.category}
                categoryColor={categoryColor?.get(cd.category)}
                extraBadge={
                    <span className="ml-1.5 text-[12px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-ih-primary-tint text-ih-primary-text">
                        {m.editor_canned_custom_badge()}
                    </span>
                }
                leading={
                    <input
                        type="checkbox"
                        checked={included}
                        onChange={() => onToggle?.(cd.id, !included)}
                        className="mt-0.5 w-4 h-4 rounded border-ih-border-strong text-ih-primary focus:ring-ih-primary/30"
                    />
                }
                bodySlot={
                    // IA-85 — the comment AND the trade. Tapping the comment edits it in place.
                    (cd.comment || cd.trade || canEdit) ? (
                        <>
                            {editing ? (
                                <textarea
                                    defaultValue={cd.comment ?? ""}
                                    onBlur={(e) => { onFields?.(cd.id, { comment: e.target.value }); setEditing(false); }}
                                    rows={3}
                                    autoFocus
                                    aria-label={m.editor_canned_edit_comment_aria()}
                                    className="w-full mt-1 text-[15px] bg-ih-bg-card border border-ih-border rounded px-2 py-1 outline-none text-ih-fg-2"
                                />
                            ) : canEdit ? (
                                <button
                                    type="button"
                                    onClick={stop(() => setEditing(true))}
                                    aria-label={m.editor_canned_edit_comment_aria()}
                                    className="block w-full text-left text-[15px] mt-1 leading-relaxed text-ih-fg-3 border border-ih-border rounded px-2 py-1 min-h-11"
                                >
                                    {cd.comment}
                                </button>
                            ) : cd.comment && (
                                <p className="text-[15px] mt-0.5 leading-relaxed text-ih-fg-3">{cd.comment}</p>
                            )}
                            {/* fg-3, not fg-4: fg-4 measured 2.64:1 against the selected
                                row's tinted background at 11px, under the 4.5:1 AA floor.
                                `lint:contrast` cannot see a background composited at runtime. */}
                            {cd.trade && DEFECT_TRADE_LABELS[cd.trade] && (
                                <p className="text-[14px] mt-0.5 text-ih-fg-3">
                                    {m.editor_customdefect_trade_summary({ trade: DEFECT_TRADE_LABELS[cd.trade] })}
                                </p>
                            )}
                        </>
                    ) : null
                }
            >
                {/* FE-3 — photos pinned to this custom defect, plus the one-tap camera. */}
                {included && (
                    <span className="inline-flex items-center gap-1.5 flex-wrap">
                        {defectPhotoChip({ kind: "custom", id: cd.id }, Array.isArray(cd.photos) ? cd.photos : [], cd.title)}
                        {onFields && (
                            <button type="button" onClick={stop(() => onFields(cd.id, { flagged: !cd.flagged }))} aria-label={cd.flagged ? m.editor_canned_unflag_aria() : m.editor_canned_flag_aria()} className={`inline-flex items-center gap-1 px-2 h-11 rounded-md border ${cd.flagged ? "border-ih-bad-fg text-ih-bad-fg" : "border-ih-border-strong text-ih-fg-3 hover:border-ih-primary hover:text-ih-primary-text"}`}>
                                <Icon name="flag" size={13} /><span className="text-[12px] font-medium">{m.editor_canned_flag_label()}</span>
                            </button>
                        )}
                        {onCamera && <DefectCameraButton name={cd.title} onCamera={() => onCamera({ kind: "custom", id: cd.id }, cd.title)} />}
                    </span>
                )}
                {canEdit && (
                    <div className="mt-2 text-[14px] space-y-2">
                        <CustomDefectCategorySelect value={cd.category} categories={categories} onChange={(category) => onFields(cd.id, { category })} />
                        <DefectLocationField
                            location={cd.location ?? null}
                            onChange={(location) => onFields(cd.id, { location })}
                            suggestions={locationSuggestions}
                        />
                    </div>
                )}
            </CannedCommentRow>
        </div>
    );
}
