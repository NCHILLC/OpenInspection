import { useEffect, useMemo, useRef } from 'react';
import type { DefectTrade, DefectDeadline, DefectTimeframe } from '../../lib/defect-fields';
import { STANDARD_LOCATION_IDS, type StandardLocationId } from '../../lib/defect-locations';
import { m } from '~/paraglide/messages';

/** The chip's stored text. Resolved here, at the point of use, so a tapped
 *  location reads in the language the inspector would have typed — same
 *  reasoning as `LimitationsPanel`'s `reasonLabel`. */
export function locationLabel(id: StandardLocationId): string {
    switch (id) {
        case 'front': return m.editor_location_front();
        case 'rear': return m.editor_location_rear();
        case 'left': return m.editor_location_left();
        case 'right': return m.editor_location_right();
        case 'attic': return m.editor_location_attic();
        case 'crawlspace': return m.editor_location_crawlspace();
        case 'garage': return m.editor_location_garage();
        case 'other': return m.editor_location_other();
    }
}

export interface DefectFieldsValue {
    location?: string | null;
    /** Tenant `defect_categories.id` — the per-defect severity override. */
    category?: string | null;
    /** Retained in the stored shape (and in the comment template's variables)
     *  but no longer authored here — see the note on the removed controls. */
    trade?: DefectTrade | null;
    deadline?: DefectDeadline | null;
    timeframe?: DefectTimeframe | null;
}

interface DefectCategoryOption {
    id: string;
    name: string;
}

export interface DefectFieldsRowProps {
    cannedId: string;
    value: DefectFieldsValue;
    /** Prior location strings used in this inspection — drives autocomplete via <datalist>. */
    locationSuggestions: string[];
    onChange: (cannedId: string, patch: Partial<DefectFieldsValue>) => void;
    /** Marks the location input as visually required when the publish gate flagged it. */
    locationRequired?: boolean;
    /** The tenant's configured severities, in `sort_order`. */
    categories?: DefectCategoryOption[];
    /** The template's own severity for this defect: a `defect_categories` id or name. */
    templateCategory?: string | null;
    /** `defect_categories.color` by id — the selected tile is filled with it. */
    categoryColor?: Map<string, string>;
}

const DATALIST_ID = 'defect-location-suggestions';

/**
 * The per-defect fields an inspector fills in on an included defect.
 *
 * SEVERITY IS THE POINT OF THIS ROW. It writes `category`, the per-defect
 * override of the template's category, using the tenant's own configured
 * severities (Minor / Moderate / Safety-Major). Before this control existed the
 * category was fixed by the template and rendered as a read-only chip, so every
 * defect in a report carried whatever the canned library said — most of them the
 * built-in "recommendation", which is not a severity anyone chose.
 *
 * The trade / deadline / timeframe selects were REMOVED (they are not part of
 * this product's reporting), but their fields stay in `DefectFieldsValue`
 * because the stored shape and the comment template's variables still carry
 * them. They simply stay null now. Do not delete the fields to "tidy up" —
 * that is a data change wearing a cleanup's clothes.
 */
export function DefectFieldsRow({
    cannedId, value, locationSuggestions, onChange, locationRequired, categories, templateCategory, categoryColor,
}: DefectFieldsRowProps) {
    const dedupedSuggestions = useMemo(
        () => Array.from(new Set(locationSuggestions.filter(s => s.length > 0))),
        [locationSuggestions],
    );

    const templateName = templateCategory?.trim().toLowerCase();
    const defaultCategoryId = (
        categories?.find(c => c.id === templateCategory || c.name.trim().toLowerCase() === templateName) ?? categories?.[0]
    )?.id;

    // A defect that has never been given a severity takes the template's, or the
    // first configured one when the template's is not configured. Persisted rather than merely displayed: a severity the inspector can
    // see on screen but that was never written would publish as the template's
    // category, and the report would disagree with the screen.
    //
    // `onChange` is deliberately NOT a dependency, and is read through a ref.
    // The editor passes a fresh inline arrow on every render, so depending on
    // its identity re-runs this effect every render — and if the write ever
    // fails to round-trip into `value.category`, that is an unbounded loop of
    // writes rather than a one-time default. The guard below must be the only
    // thing that decides whether this fires.
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    useEffect(() => {
        if (!value.category && defaultCategoryId) {
            onChangeRef.current(cannedId, { category: defaultCategoryId });
        }
    }, [cannedId, value.category, defaultCategoryId]);

    const selectedCategory = value.category ?? defaultCategoryId ?? null;

    return (
        <div className="mt-2 grid grid-cols-12 gap-2 text-[14px]" data-defect-id={cannedId}>
            {/* Severity */}
            {categories && categories.length > 0 && (
                <div className="col-span-12">
                    <label className="block font-bold uppercase tracking-[0.1em] text-ih-fg-4 mb-0.5">
                        {m.editor_defect_severity_label()}
                    </label>
                    {/* Equal-width grid, not flex-wrap — field eval P2. Three
                        categories at their natural widths ("Safety/Major"
                        beside "Minor") already wrapped to two rows at 375px,
                        and a tenant's fourth wraps worse. minmax(0,1fr)
                        columns give every tile the same share of the row
                        regardless of name length; `truncate` keeps a long
                        tenant-configured name from clipping the 44px height
                        instead of wrapping into it. */}
                    <div
                        role="radiogroup"
                        aria-label={m.editor_defect_severity_label()}
                        className="grid gap-1.5"
                        style={{ gridTemplateColumns: `repeat(${categories.length}, minmax(0, 1fr))` }}
                    >
                        {categories.map(c => {
                            const isSelected = c.id === selectedCategory;
                            const color = categoryColor?.get(c.id);
                            return (
                                <button
                                    key={c.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={isSelected}
                                    data-testid={`defect-severity-${c.id}`}
                                    // THE ROW IS A <label> (CannedCommentRow renders
                                    // as="label"), and a click on a button inside a
                                    // label is forwarded to that label's control —
                                    // here the inclusion checkbox. Without both calls
                                    // the tap toggles the defect off instead of
                                    // setting its severity, which is exactly how this
                                    // shipped unusable.
                                    onClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        onChange(cannedId, { category: c.id });
                                    }}
                                    // h-11 is the 44px touch floor — this row is used one-handed
                                    // on a phone, which is the surface it was built for.
                                    className={`h-11 px-2 rounded border text-[16px] font-bold truncate transition-colors ${
                                        isSelected
                                            ? 'text-ih-fg-inverse border-transparent'
                                            : 'bg-transparent text-ih-fg-3 border-ih-border'
                                    }`}
                                    style={isSelected && color ? { backgroundColor: color } : undefined}
                                >
                                    {c.name}
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            <DefectLocationField
                location={value.location ?? null}
                onChange={(location) => onChange(cannedId, { location })}
                suggestions={dedupedSuggestions}
                required={locationRequired}
            />
        </div>
    );
}

/**
 * The location chips + free-text field. Shared by a template defect's fields
 * row and a custom defect's row: a copied defect exists to record the same
 * problem at a second location, so it needs the same control.
 */
export function DefectLocationField({ location, onChange, suggestions, required }: {
    location: string | null;
    onChange: (location: string | null) => void;
    suggestions: string[];
    required?: boolean;
}) {
    // One-tap chips for the common case (field eval P1), the free-text field
    // (with its own datalist autocomplete) for the rest — see
    // lib/defect-locations for why this list is fixed rather than tenant-configured.
    return (
        <div className="col-span-12">
            <label className="block font-bold uppercase tracking-[0.1em] text-ih-fg-4 mb-0.5">
                {m.editor_defect_location_label()} {required && <span className={`text-ih-bad-fg${location ? '' : ' max-md:hidden'}`}>*</span>}
                {/* Phone (canvas X3): the asterisk becomes a pill while the field is empty. */}
                {required && !location && (
                    <span className="md:hidden ml-2 inline-flex h-6.5 items-center rounded-full border border-ih-watch/50 bg-ih-watch-bg px-2 text-[14px] normal-case tracking-normal text-ih-watch-fg">
                        {m.editor_defect_location_needed()}
                    </span>
                )}
            </label>
            <div className="flex gap-1.5 flex-wrap mb-1.5">
                {STANDARD_LOCATION_IDS.map((id) => {
                    const label = locationLabel(id);
                    const isSelected = (location ?? '') === label;
                    return (
                        <button
                            key={id}
                            type="button"
                            data-testid={`defect-location-chip-${id}`}
                            // Same label-forwarding hazard as the severity tiles:
                            // this field sits inside CannedCommentRow's <label>,
                            // so an unguarded click toggles inclusion.
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                onChange(label);
                            }}
                            className={`h-11 px-3 rounded border text-[15px] font-bold transition-colors ${
                                isSelected
                                    ? 'bg-ih-primary-tint border-ih-primary text-ih-primary-text'
                                    : 'bg-transparent text-ih-fg-3 border-ih-border'
                            }`}
                        >
                            {label}
                        </button>
                    );
                })}
            </div>
            <input
                type="text"
                list={DATALIST_ID}
                value={location ?? ''}
                onChange={e => onChange(e.target.value || null)}
                placeholder={m.editor_defect_location_placeholder()}
                className={`w-full px-2 h-11 rounded border bg-ih-bg-app text-ih-fg-1 ${
                    required && !location ? 'border-ih-bad' : 'border-ih-border'
                }`}
            />
            <datalist id={DATALIST_ID}>
                {suggestions.map(s => <option key={s} value={s} />)}
            </datalist>
        </div>
    );
}
