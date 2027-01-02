import { buildDefectStates } from "./inspection-edit/defect-states";
import { customDefectHandlers } from "./inspection-edit/custom-defect-handlers";
import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { useLoaderData, useFetcher, useRevalidator } from "react-router";
import { INSPECTION_STATUS } from "~/lib/status";
import { findRatingLevel, ratingAdvanceDecision } from "~/lib/rating-levels";
import { makeCustomDefect } from "~/lib/custom-defects";
import { useInspectionState, type InspectionSchema, type ItemFilter } from "~/hooks/useInspection";
import { useDisplayLocale } from "~/hooks/useSessionContext";
import { useGuardedSubmit } from "~/hooks/useGuardedSubmit";
import { useCommentRatings } from "./inspection-edit/useCommentRatings";
import { useFindings, type AttachedRepairItem } from "~/hooks/useFindings";
import { usePhotoOps } from "~/hooks/usePhotoOps";
import { useDefectPhotoOps } from "~/hooks/useDefectPhotoOps";
import { DefectPhotoOverlays } from "~/components/editor/DefectPhotoOverlays";
import { useScopeLoader } from "~/hooks/useScopeLoader";
import { useInspectionPrefs } from "~/hooks/useInspectionPrefs";
import { pushToast } from "~/hooks/useToast";
import { useEditorKeyboard } from "./inspection-edit/useEditorKeyboard";
import { useCloneLast } from "./inspection-edit/useCloneLast";
import { useEditorPhotoUpload } from "./inspection-edit/useEditorPhotoUpload";
import { useCannedComments } from "~/hooks/useCannedComments";
import { useUnsavedChanges, unsavedChangesAtRisk } from "~/hooks/useUnsavedChanges";
import { usePresence } from "~/hooks/usePresence";
import { useSessionRenewal } from "~/hooks/useSessionRenewal";
import { ThemeSegmentControl } from "~/components/sidebar/ThemeSegmentControl";
import { useResultsDoc } from "~/lib/collab/use-results-doc";
import { isResultsDocReady } from "~/lib/collab/results-doc-ready";
import { useMediaDrain } from "~/hooks/useMediaDrain";
import { haptic, HAPTIC_TAP } from "~/lib/haptics";
import { VersionHistoryPanel } from "~/components/collab/VersionHistoryPanel";
import type { ResultsProjection } from "../../server/lib/collab/results-doc.types";
import { SectionRail } from "~/components/editor-shared/SectionRail";
import { countInspectionPhotos } from "~/components/editor/checklist-photos";
import { InspectionProgressCard } from "~/components/editor/InspectionProgressCard";
import { InspectionHero } from "~/components/editor/InspectionHero";
import { EditorHeader } from "~/components/editor/EditorHeader";
import { logFieldEvent } from "~/lib/field-log";
import { FullscreenToggle } from "~/components/editor/FullscreenToggle";
import { ItemList } from "~/components/editor-shared/ItemList";
import { useStatutoryGroups, useStatutoryFormProgress, useStructuralEditingAllowed } from "~/hooks/useStatutoryGroups";
import { useCompletedRevalidation } from "~/hooks/useCompletedRevalidation";
import { usePublishCompletedStatus } from "~/hooks/usePublishCompletedStatus";
import { AddGroupInstanceHost } from "~/components/statutory/AddGroupInstanceHost";
import { RevisionBanner } from "~/components/statutory/RevisionBanner";
import { ItemEditor } from "~/components/editor/ItemEditor";
import { itemEditorKey } from "~/components/editor/item-editor-key";
import { ItemPaneEmptyState } from "~/components/editor/ItemPaneEmptyState";
import { TagChipRow, type TagPin } from "~/components/editor/TagChipRow";
import { SideRail } from "~/components/editor/SideRail";
import { SpeedMode } from "~/components/editor/SpeedMode";
import { FooterBar } from "~/components/editor/FooterBar";
import { SessionExpiredScreen } from "~/components/editor/SessionExpiredScreen";
import { BatchActionBar } from "~/components/editor/BatchActionBar";
import { capturePriorRatings } from "~/lib/editor/batch-undo";
import { reorderItemBySwap } from "~/lib/editor/reorder-by-swap";
import { KeyboardHud } from "~/components/editor/KeyboardHud";
import { InspectorToolsDock } from "~/components/editor/InspectorToolsDock";
import { FieldCamera } from "~/components/editor/FieldCamera";
import { LazyPhotoAnnotator as PhotoAnnotator } from "~/components/media-studio/LazyPhotoAnnotator";
import { resolveActivePropertyPreset } from "~/lib/property-preset";
import { InspectionSettingsSheet } from "~/components/editor/InspectionSettingsSheet";
import { CoverCropper, coverCropFor } from "~/components/media-studio/CoverCropper";
import { PhotoCropper } from "~/components/media-studio/PhotoCropper";
import { MediaViewer } from "~/components/media-studio/MediaViewer";
import { PosterPicker } from "~/components/media-studio/PosterPicker";
import { VideoCapture } from "~/components/media-studio/VideoCapture";
import { fullResUrl } from "~/components/media-studio/cropImage";
import { PublishGateModal } from "~/components/editor/PublishGateModal";
import { AddMediaChooser } from "~/components/editor/AddMediaChooser";
import { InspectionPhotoPicker, photoReuseDestination, type PhotoReuseDestination } from "~/components/editor/InspectionPhotoPicker";
import { RecropWarningModal } from "~/components/editor/RecropWarningModal";
import { StructureDeleteModal } from "~/components/editor/StructureDeleteModal";
import { AddSectionPromptModal } from "~/components/editor/AddSectionPromptModal";
import { AddItemTypeModal } from "~/components/editor/AddItemTypeModal";
import { SaveTemplateModal } from "~/components/editor/SaveTemplateModal";
import { useStructureEdit } from "~/hooks/useStructureEdit";
import { UnsavedChangesBlocker } from "~/components/editor/UnsavedChangesBlocker";
import { PublishModal, type PublishExtras } from "~/components/editor/PublishModal";
import { useIsnSync } from "./inspection-edit/useIsnSync";
import { SignModal } from "~/components/editor/SignModal";
import { CommentLibraryDrawer } from "~/components/editor/CommentLibraryDrawer";
import { SectionPickerModal } from "~/components/editor/SectionPickerModal";
import { TagPickerModal } from "~/components/editor/TagPickerModal";
import { useIsMobile } from "~/hooks/useBreakpoint";
import { MobileDrillShell, type MobileDrawerId } from "~/components/editor/MobileDrillShell";
import { PhoneChecklist } from "~/components/editor/PhoneChecklist";
import { MobileReportSearch } from "~/components/editor/MobileReportSearch";
import { EmptyTemplate } from "~/components/editor/PhoneTemplateChooser";
import { useEditorUrlNav } from "./inspection-edit/useEditorUrlNav";
import { MobileFinishDrawer } from "~/components/editor/MobileFinishDrawer";
import { InspectionOverview } from "~/components/editor/InspectionOverview";
import { MobileBottomDrawer } from "~/components/MobileBottomDrawer";
import { BreadcrumbDropdown, type UnitScopeRow } from "~/components/editor/BreadcrumbDropdown";
import { UnitsManager } from "~/components/editor/UnitsManager";
import { CostItemsHost } from "~/components/editor/CostItemsHost";
import type { ResultMap } from "~/hooks/useInspection";
import type { PublishReadiness, PublishBlockingDefect } from "~/lib/types";
import { Button, IconButton, SegmentedControl } from "@core/shared-ui";
import { m } from "~/paraglide/messages";
import { PRESET_TAGS } from "~/lib/preset-tags";

export function meta() {
 return [{ title: m.editor_route_meta_title() }];
}

/* ------------------------------------------------------------------ */
/* Upload quality preference (N2+N4)                                  */
/* ------------------------------------------------------------------ */

// Lives in ./inspection-edit/original-quality so the photo-upload hook can read
// the preference without importing this route module (which imports it).
// Re-exported here because InspectionSettingsSheet writes the key via this path.
export { ORIGINAL_QUALITY_KEY, originalQualityEnabled } from "./inspection-edit/original-quality";

/* ------------------------------------------------------------------ */
/* Loader */
/* ------------------------------------------------------------------ */

export { loader } from "./inspection-edit/loader.server";
import type { loader } from "./inspection-edit/loader.server";

export { shouldRevalidate } from "./inspection-edit/should-revalidate";

/* ------------------------------------------------------------------ */
/* Action (BFF relay for client mutations) */
/* ------------------------------------------------------------------ */

export { action } from "./inspection-edit/action.server";

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Component */
/* ------------------------------------------------------------------ */

export default function InspectionEditPage() {
 useSessionRenewal();
 const loaderData = useLoaderData<typeof loader>();
 const displayLocale = useDisplayLocale();
 const fetcher = useFetcher();
 // B-17: notes commit on blur and rating click fire in the same gesture;
 // sharing one fetcher made the rating submit CANCEL the in-flight notes
 // submit (React Router aborts the previous submission on re-submit) — the
 // note was silently lost. Notes get their own fetcher instance.
 const notesFetcher = useFetcher();
 // FE-2: photo uploads also get a dedicated fetcher — sharing the mutation
 // fetcher would let an autosave abort an in-flight upload (and vice versa).
 const uploadFetcher = useFetcher();
 // Publish gets its own fetcher so a publish precondition failure (e.g. "not
 // completed") is NOT swallowed by the generic autosave "Save failed" toast
 // (which only watches fetcher/notesFetcher/uploadFetcher). The real server
 // message is surfaced inline in the publish modal instead.
 // #106 — publishing is the tier-1 surface: it mints a report version, signs
 // it and notifies the client, and a double click would do all three twice.
 const { fetcher: publishFetcher, submit: submitPublish, busy: publishBusy } =
  useGuardedSubmit<{ ok: boolean; intent?: string; error?: string; completed?: boolean; isnSync?: import("~/components/editor/PublishModal").IsnSync | null }>();
 const [publishError, setPublishError] = useState<string | null>(null);
 const isn = useIsnSync(); // the receipt's ISN line
 // Order-lifecycle "Finish fieldwork" — its own fetcher so marking the on-site
 // work complete never contends with an in-flight autosave or publish.
 // #106 — finishing fieldwork closes the order axis and is what the client
 // notification and the invoice clock key off; it goes through the guard.
 const { fetcher: completeFetcher, submit: submitComplete, busy: completeBusy } =
  useGuardedSubmit<{ ok: boolean; intent?: string }>();
 // Commercial PCA Phase S — the narrative panel now owns ONE GUARD PER BLOCK
 // (#106). It used to save through a single `narrativeFetcher` held here, which
 // a guard cannot wrap: `useGuardedSubmit` refuses a second submit while one is
 // in flight, and tabbing from one narrative block to the next inside a round
 // trip would have dropped the second block's text in silence. The per-block
 // guard lives in PcaNarrativePanel and still dispatches the same
 // "save-pca-narrative" route intent (BFF pattern — never a client fetch).
 // Commercial PCA Phase T — the commercial subtype + report tier selectors
 // (CommercialReportControls) get their own fetchers for the same reason the
 // narrative panel does: a selector change must not be aborted by an
 // unrelated in-flight mutation. They sit side by side in the same panel, so
 // a shared fetcher would let a quick tier click abort an in-flight subtype
 // save (or vice versa) — React Router cancels the previous submission when
 // the same useFetcher instance re-submits (see
 // feedback_rr_shared_fetcher_abort). Dispatches "save-property-facts"
 // through the route action (BFF pattern), which PATCHes the real
 // /api/inspections/:id/property-facts endpoint. (PropertyInfoForm now persists
 // its own strip fields via propertyFactsFetcher below — same intent, separate
 // fetcher.)
 // #106 — one guard EACH, never one shared: the guard refuses a second call
 // while one is in flight, so a shared instance would let a tier click be
 // swallowed by an in-flight subtype save. Each selector also writes its local
 // state only when its own guard ACCEPTED the call (see onChangeSubtype /
 // onChangeTier below) — an optimistic update on a refused submit is exactly
 // the silent divergence between screen and server this gate exists to stop.
 const { submit: submitSubtype, busy: subtypeBusy } = useGuardedSubmit();
 const { submit: submitTier, busy: tierBusy } = useGuardedSubmit();
 const saveSubtype = useCallback((subtype: string | null) => (
  submitSubtype({ intent: "save-property-facts", payload: JSON.stringify({ commercialSubtype: subtype }) }, { method: "POST" })
 ), [submitSubtype]);
 const saveTier = useCallback((tier: "light_commercial" | "full_pca") => (
  submitTier({ intent: "save-property-facts", payload: JSON.stringify({ reportTier: tier }) }, { method: "POST" })
 ), [submitTier]);
 // Property Facts strip (PropertyInfoForm) durable save. A SINGLE shared fetcher
 // is abort-safe here — unlike subtype/tier above — because onCommit hands us a
 // FULL snapshot of every field each time, so a later PATCH is a strict superset
 // of any in-flight one. React Router cancels the previous submission when the
 // same useFetcher re-submits, but cancelling loses no data when the survivor
 // already carries the earlier field's value (mirrors PsqPanel.commitResponses;
 // see feedback_rr_shared_fetcher_abort). Rides the same "save-property-facts"
 // route intent (PATCHes /api/inspections/:id/property-facts). The form's onSave
 // keeps the optimistic local-state update; onCommit (this) persists.
 const propertyFactsFetcher = useFetcher();
 const savePropertyFacts = useCallback((facts: Record<string, unknown>) => {
  propertyFactsFetcher.submit({ intent: "save-property-facts", payload: JSON.stringify(facts) }, { method: "POST" });
 }, [propertyFactsFetcher]);
 // Commercial PCA Phase U (Batch C2b) — the units-manager mutation fetcher
 // (create/rename/delete/duplicate/bulk/mode-switch) and the lazy per-unit
 // results-slice fetcher (scope switch → merge missing findings).
 // #106 - the units panel is presentational and takes the guard as a prop;
 // this route owns the fetcher because it also watches it to revalidate.
 const { fetcher: unitsFetcher, submit: submitUnits, busy: unitsBusy } =
  useGuardedSubmit<{ ok: boolean; intent?: string }>();
 const scopeFetcher = useFetcher<{ ok: boolean; intent?: string; scope?: string; results?: ResultMap }>();
 // Task 16 — split the single photo input into a camera capture input
 // (single file, capture=environment — "Take photo") and a library input
 // (multiple, no capture — "Add from library", desktop's default add-photo
 // affordance). Both feed the same handlePhotoUpload batch handler.
 const cameraInputRef = useRef<HTMLInputElement>(null);
 const nativeCameraFallbackRef = useRef(false);
 const libraryInputRef = useRef<HTMLInputElement>(null);

 /* Plan 7 — add-media chooser (photo OR video) + video capture overlay. The
  * add tile opens the chooser; Task 16 split "Photo" into "Take photo"
  * (camera input) and "Add from library" (multi-select library input),
  * "Video" opens VideoCapture. Video upload requires a connection (it does NOT
  * use the offline photo queue — clip sizes make IndexedDB replay impractical). */
 const [addMediaChooser, setAddMediaChooser] = useState<{ itemId: string } | null>(null);
 const [videoCaptureTarget, setVideoCaptureTarget] = useState<{ itemId: string } | null>(null);
 // "From this inspection": the item or defect row the picked photos are copied to.
 const [photoReuse, setPhotoReuse] = useState<PhotoReuseDestination | null>(null);

 /* ---------------------------------------------------------------- */
 /* Core state (useInspection) */
 /* ---------------------------------------------------------------- */

 // Commercial PCA Phase U — the active per-unit scope threaded through the
 // editor's result keying. `null` = the `_default` common scope. In `tagged`
 // mode the scope switcher is hidden, so this stays null and behavior is
 // byte-identical to before. Batch C2b wires the switcher (per_unit mode).
 const [activeUnitId, setActiveUnitId] = useState<string | null>(null);

 // Commercial subtype-preset fields (nra, floorCount, sprinklered, ...) persist
 // in the property_facts JSON envelope, but the editor reads facts as flat
 // inspection[key]. Spread the envelope onto the seeded inspection so those
 // keys resolve uniformly for PropertyInfoForm and the report preview.
 // Dedicated columns win when a key exists in both (envelope first, row last).
 // Design 2026-07-13-oi-property-facts-commercial-persist.
 const seededInspection = useMemo(() => {
 const insp = loaderData.inspection as Record<string, unknown>;
 const envelope = (insp.propertyFacts as Record<string, unknown> | null) ?? {};
 return { ...envelope, ...insp };
 }, [loaderData.inspection]);

 const state = useInspectionState({
 inspection: seededInspection,
  locale: displayLocale, timeZone: loaderData.displayTimeZone,
 schema: loaderData.schema as unknown as InspectionSchema,
 results: loaderData.results,
 ratingLevels: loaderData.ratingLevels,
 activeUnitId,
 });

 // The Property Info field list. For a commercial inspection with a chosen
 // subtype, thread that subtype's preset (nra/floorCount/... for office, etc.)
 // so those report-visible fields become editable and persist through the
 // metadata envelope. Recomputes when the Phase T selector changes
 // commercialSubtype (live, no fetch). resolveActivePropertyPreset returns
 // undefined for residential / no-subtype so PropertyInfoForm keeps its own
 // default field set (no residential regression, non-empty commercial fallback).
 const activePropertyPreset = useMemo(() => {
 const insp = state.inspection as Record<string, unknown>;
 return resolveActivePropertyPreset(
 insp.propertyType as string | null | undefined,
 insp.commercialSubtype as string | null | undefined,
 loaderData.commercialPresets,
 );
 }, [state.inspection, loaderData.commercialPresets]);

 /* ---------------------------------------------------------------- */
 /* #181 — collab Y.Doc (real-time editing; the only editor write path) */
 /* ---------------------------------------------------------------- */

 // Collaboration is unconditional: every editor write routes through the Y.Doc
 // (the legacy CAS / offline-queue write path was retired in Phase 5). The doc
 // connects in a client-only effect, so `collab?.doc` is briefly null on the
 // SSR / first-paint window before the connection initialises.
 //
 // #181 PR-G — the collab onSynced (initial connect + every reconnect) triggers
 // the offline media drain. `drainRef` breaks the cycle: useResultsDoc needs the
 // drain callback, but the drain (useMediaDrain) needs the live doc that
 // useResultsDoc returns. The ref is filled right after useMediaDrain below.
 const drainRef = useRef<() => void>(() => {});
 const collab = useResultsDoc(String(loaderData.inspection.id), () => drainRef.current());

 // #181 PR-G — build the media drain (uploader + doc swap) over the live doc.
 const { drain: mediaDrain } = useMediaDrain(String(loaderData.inspection.id), collab?.doc ?? null);
 drainRef.current = mediaDrain;

 /* ---------------------------------------------------------------- */
 /* Findings (CRUD) */
 /* ---------------------------------------------------------------- */

 const rawFindings = useFindings(state.results, state.setResults, fetcher, {
 sectionIdForItem: state.sectionIdForItem,
 setDirty: state.setDirty,
 setSaveStatus: state.setSaveStatus,
 inspectionId: String(state.inspection.id),
 notesFetcher,
    // #181 — every write routes through the Y.Doc. The doc is briefly null on
    // the SSR / first-paint window before the connection initialises.
    collab: collab?.doc ? { doc: collab.doc, ready: isResultsDocReady(collab) } : undefined,
    // Phase U (Batch C1) — scope every read/write to the active unit (null = _default).
    activeUnitId,
 });
 const { findings, ratingPrompt } = useCommentRatings(rawFindings, state.ratingLevels, activeUnitId, state.findItemById);

 /* ---------------------------------------------------------------- */
 /* Inspection prefs (tenant clone scope, auto-advance delay, pinned tags) */
 /* ---------------------------------------------------------------- */

 // IA-130 — `loaded` is not decoration. Until the tenant's prefs come back this
 // hook reports DEFAULTS, and the editor took them at face value: an inspector
 // who set auto-advance to "Never" got "keyboard only" for the opening moments
 // of every session, and forever if the fetch failed. Auto-advance is the core
 // interaction of a field speed-scan, so behaving differently from the
 // configuration — silently — is the worst shape this could take.
 const { prefs: inspectionPrefs, loaded: prefsLoaded } = useInspectionPrefs();

 /* ---------------------------------------------------------------- */
 /* Tag library fetch + memos */
 /* ---------------------------------------------------------------- */

 // Track H (C-12): the tag library now arrives via the loader (token-relay)
 // instead of a raw client fetch against /api/tags.
 const tagLibrary = (loaderData.tagLibrary ?? []) as TagPin[];

 // Authoring unification Plan-4 module K — one tenant-wide category → color
 // lookup, built once from the loader's single fetch, keyed by BOTH name and
 // id (a defect's stored `category` may be either a legacy seed name or a
 // defect_categories.id, mirroring how the report resolves drivesSummary).
 const catColor = useMemo(() => {
  const map = new Map<string, string>();
  for (const c of loaderData.defectCategories ?? []) {
   map.set(c.name, c.color);
   map.set(c.id, c.color);
  }
  return map;
 }, [loaderData.defectCategories]);

 const pinnedTags = useMemo(() => {
 return inspectionPrefs.pinnedTagIds
 .map(id => tagLibrary.find(t => t.id === id))
 .filter((t): t is TagPin => Boolean(t));
 }, [inspectionPrefs.pinnedTagIds, tagLibrary]);

 const activeTagIds = useMemo(() => {
 if (!state.activeItemId) return new Set<string>();
 const tags = state.tagsByItem?.[state.activeItemId] || [];
 return new Set(tags.map((t: { id: string }) => t.id));
 }, [state.activeItemId, state.tagsByItem]);

 /* ---------------------------------------------------------------- */
 /* Publish gate state (declared early — used in missingFields memo below) */
 /* ---------------------------------------------------------------- */

 const [publishReadiness, setPublishReadiness] = useState<PublishReadiness | null>(null);
 const [showPublishGate, setShowPublishGate] = useState(false);

 /* ---------------------------------------------------------------- */
 /* Defect structured fields — local-state projections for ItemEditor */
 /* ---------------------------------------------------------------- */

 const activeResult = state.activeItemId
 ? findings.getResult(state.activeItemId, state.currentSection?.id)
 : null;

 const defectStates = useMemo(() => buildDefectStates(activeResult), [activeResult]);

 // Whole-inspection photo count for the Photos tab badge (P3). Sums per-item
 // result.photos across the results map.
 const inspectionPhotoCount = useMemo(() => countInspectionPhotos(state.results), [state.results]);

 const locationSuggestions = useMemo(() => {
 const set = new Set<string>();
 for (const value of Object.values(state.results)) {
 const tabs = (value as Record<string, unknown> | null)?.tabs as
 | { defects?: Array<Record<string, unknown>> }
 | undefined;
 const rows = Array.isArray(tabs?.defects) ? tabs!.defects : [];
 for (const d of rows) {
 if (typeof d.location === "string" && d.location.length > 0) set.add(d.location);
 }
 }
 return Array.from(set);
 }, [state.results]);

 const missingFields = useMemo(() => {
 const map = new Map<string, { location: boolean; trade: boolean }>();
 if (!publishReadiness) return map;
 for (const b of publishReadiness.blockingDefects) {
  map.set(b.cannedId, {
   location: b.missing.includes('location'),
   trade:    b.missing.includes('trade'),
  });
 }
 return map;
 }, [publishReadiness]);

 // IA-7 — effective required-defect-fields policy: per-inspection override
 // (NULL = inherit) falls back to the tenant default from inspection prefs.
 // Drives the proactive red asterisk on every defect row.
 const requiredDefectFields = useMemo(() => {
  const override = (loaderData.inspection as Record<string, unknown>).requireDefectFieldsOverride as
   'none' | 'location' | 'trade' | 'both' | null | undefined;
  const effective = override ?? inspectionPrefs.requireDefectFields;
  return {
   location: effective === 'location' || effective === 'both',
   trade:    effective === 'trade'    || effective === 'both',
  };
 }, [loaderData.inspection, inspectionPrefs.requireDefectFields]);

 /* ---------------------------------------------------------------- */
 /* Canned comments library */
 /* ---------------------------------------------------------------- */

 const comments = useCannedComments({
 inspectionId: String(state.inspection.id),
 severityForRatingId: state.severityForRatingId,
 });

 /* ---------------------------------------------------------------- */
 /* Server-fetched comments for the library drawer + SideRail tab   */
 /* ---------------------------------------------------------------- */

 const [serverComments, setServerComments] = useState<Array<{
 id: string; text: string; useCount?: number; lastUsedAt?: string | null;
 }>>([]);

 // Tracks whether the SideRail library tab is open; combined with
 // showCommentLibrary to decide when to fetch server comments.
 const [librarySideOpen, setLibrarySideOpen] = useState(false);

 useEffect(() => {
 if (!state.showCommentLibrary && !librarySideOpen) { setServerComments([]); return; }
 const ctx: { itemLabel?: string; section?: string; severity?: string; search?: string } = {};
 if (comments.filterMode === 'auto' && state.activeItem) {
 ctx.itemLabel = (state.activeItem.label || state.activeItem.name || '') as string;
 ctx.section   = state.currentSection?.title;
 const r = state.activeItemId ? state.getResult(state.activeItemId)?.rating : null;
 if (r && state.severityForRatingId) {
 ctx.severity = state.severityForRatingId(r as string);
 }
 }
 // Track H (IA-5) — the modal's search box queries the SERVER (SQL pushdown
 // over the whole tenant library incl. imported rows); it used to only reset
 // the keyboard cursor. Severity chips override the context-derived severity.
 const q = state.commentLibrarySearch.trim();
 if (q.length >= 2) ctx.search = q;
 if (['good', 'marginal', 'significant'].includes(state.commentLibraryFilter)) {
 ctx.severity = state.commentLibraryFilter;
 }
 let cancelled = false;
 const t = setTimeout(() => {
 comments.fetchFiltered(ctx).then((rows) => {
 if (cancelled) return;
 setServerComments(rows as Array<{ id: string; text: string; useCount?: number; lastUsedAt?: string | null }>);
 });
 }, q ? 250 : 0);
 return () => { cancelled = true; clearTimeout(t); };
 }, [
 state.showCommentLibrary,
 librarySideOpen,
 state.commentLibrarySearch,
 state.commentLibraryFilter,
 comments.sort,
 comments.filterMode,
 state.activeItemId,
 state.activeItem,
 state.currentSection,
 comments.fetchFiltered,
 state.getResult,
 state.severityForRatingId,
 ]);

 const revalidator = useRevalidator();

 /* ---------------------------------------------------------------- */
 /* Commercial PCA Phase U (Batch C2b) — per-unit scope switcher + manager */
 /* ---------------------------------------------------------------- */

 const units = (loaderData.units ?? []) as UnitScopeRow[];
 const unitInspectionMode = loaderData.unitInspectionMode ?? "tagged";
 const isPerUnit = unitInspectionMode === "per_unit";
 const [unitsManagerOpen, setUnitsManagerOpen] = useState(false);

 // Only 'commercial' inspections expose the units surface (same gate as the PCA
 // narrative panel). Residential editors never see the switcher/manager, so they
 // render byte-identically to before.
 const showUnitsSurface = (loaderData.inspection as Record<string, unknown>).propertyType === "commercial";

 // Commercial PCA Phase C Task 13b — Cost Items drawer (Opinion of Cost /
 // ASTM E2018 Table 1). Same commercial-only gate as the units surface;
 // self-loads its data on open via CostItemsHost, so it doesn't need
 // anything threaded through the (already very large) inspection-edit loader.
 const [costItemsOpen, setCostItemsOpen] = useState(false);

 // When the collab doc has synced, `readResultMap` already holds EVERY scope's
 // findings (the DO hydrated the full D1 blob), so a scope switch needs no fetch.
 const collabSynced = Boolean(collab?.synced);

 // Scope switch is fetch-if-missing, tracked in useScopeLoader (which owns the
 // merged/in-flight bookkeeping + the shared-fetcher abort race). This wrapper
 // just also sets the active-unit UI state.
 const submitScope = useCallback(
  (scope: string) => scopeFetcher.submit({ intent: "load-scope", scope }, { method: "POST" }),
  [scopeFetcher],
 );
 const mergeScopeSlice = useCallback(
  (slice: ResultMap) => state.setResults((prev) => ({ ...prev, ...slice })),
  [state.setResults],
 );
 const loadScope = useScopeLoader({
  collabSynced,
  fetcherData: scopeFetcher.data,
  submit: submitScope,
  onSlice: mergeScopeSlice,
 });
 const requestScope = useCallback(
  (unitId: string | null) => {
   setActiveUnitId(unitId);
   loadScope(unitId);
  },
  [loadScope],
 );

 // After any units mutation lands, revalidate so the switcher / manager /
 // progress refresh from the loader. (POST submissions skip revalidation via
 // shouldRevalidate; this explicit call carries no formMethod so it runs.)
 // `unitsFetcher.data` keeps the same {ok:true} reference until the next submit
 // and `revalidator` is a fresh object each render, so without a one-shot guard
 // this effect re-fires every render → an unbounded revalidation storm. Track
 // the last-revalidated data object so each distinct result revalidates once.
 const lastRevalidatedUnitsData = useRef<unknown>(null);
 useEffect(() => {
  const d = unitsFetcher.data;
  if (unitsFetcher.state === "idle" && d?.ok && lastRevalidatedUnitsData.current !== d) {
   lastRevalidatedUnitsData.current = d;
   revalidator.revalidate();
  }
 }, [unitsFetcher.state, unitsFetcher.data, revalidator]);

 // If the active unit was deleted (or the inspection left per_unit mode), fall
 // back to the common scope so reads never point at a vanished unit.
 useEffect(() => {
  if (activeUnitId == null) return;
  if (!isPerUnit || !units.some((u) => u.id === activeUnitId)) {
   setActiveUnitId(null);
  }
 }, [activeUnitId, isPerUnit, units]);

 /* ---------------------------------------------------------------- */
 /* Unsaved changes guard */
 /* ---------------------------------------------------------------- */

 // `state.dirty` alone armed this forever — see `unsavedChangesAtRisk` for why.
 const { blocker, confirmLeave, cancelLeave } = useUnsavedChanges(unsavedChangesAtRisk({
  hasLocalEdits: state.dirty, collabSynced, uploadInFlight: uploadFetcher.state !== "idle",
 }));

 /* ---------------------------------------------------------------- */
 /* Presence roster (multi-inspector collaboration) */
 /* ---------------------------------------------------------------- */

 const presence = usePresence({
  inspectionId: String(state.inspection.id),
  userId: "current-user", // will be replaced with real user ID later
  userName: "Inspector",
  enabled: true,
 });

 useEffect(() => {
  presence.setFocus(state.activeItemId);
 }, [state.activeItemId]);

 /* ---------------------------------------------------------------- */
 /* Tag picker */
 /* ---------------------------------------------------------------- */

 const [tagPickerOpen, setTagPickerOpen] = useState(false);

 /* ---------------------------------------------------------------- */
 /* Auto-sign toggle + manual sign modal */
 /* ---------------------------------------------------------------- */

 // #106 — applying the inspector signature writes an e-sign record, so it
 // goes through the guard. The pad closes the modal on submit, so there is no
 // control left on screen to carry a pending affordance; a failure comes back
 // through SignModal's `failed` prop, which reads `signFetcher.data`.
 // submit-guard-allow-no-busy: the control this fires unmounts on submit.
 const { fetcher: signFetcher, submit: submitSign } = useGuardedSubmit<{ ok: boolean }>();
 const [autoSign, setAutoSign] = useState<boolean>(
  !!(state.inspection as Record<string, unknown>).autoSignOnPublish,
 );
 const [signModalOpen, setSignModalOpen] = useState(false);
 // #181 — version-history panel (collab Phase 4). Inert when collab is off.
 const [versionHistoryOpen, setVersionHistoryOpen] = useState(false);

 // Sync autoSign local state from loader data when inspection changes
 useEffect(() => {
  setAutoSign(!!(state.inspection as Record<string, unknown>).autoSignOnPublish);
 }, [state.inspection]);

 // Ticking the box only moves LOCAL state now; the publish request carries
 // the value and the server writes it before publishing. Submitting here as
 // well would restore the race this replaced, and persisting a choice the
 // reader can still cancel out of was never the intent either.
 const handleAutoSignToggle = useCallback((checked: boolean) => setAutoSign(checked), []);

 const handleSignSubmit = useCallback(
  async (dataUri: string) => {
   // Close only on a call the guard accepted: a refused second submit sent
   // nothing, and closing anyway would say the signature had been applied.
   if (submitSign({ intent: "sign-inspector", signatureBase64: dataUri }, { method: "post" })) {
    setSignModalOpen(false);
   }
  },
  [submitSign],
 );

 /* ---------------------------------------------------------------- */
 /* Publish pre-flight */
 /* ---------------------------------------------------------------- */

 const handlePublishClick = useCallback(async () => {
  setPublishError(null);
  try {
   // Track H (C-12): fresh on-demand check via the BFF resource route
   // (token relay) — never a raw client fetch on /api.
   const res = await fetch(`/resources/publish-readiness?id=${encodeURIComponent(state.inspection.id)}`, {
    credentials: 'include',
   });
   if (res.ok) {
    const body = await res.json() as { readiness: PublishReadiness | null };
    // IA-7: hard gaps block; soft gaps (below the tenant's required
    // threshold) surface as a yellow warning pass with "Publish anyway".
    if (body.readiness && (!body.readiness.ready || (body.readiness.warningDefects?.length ?? 0) > 0)) {
     setPublishReadiness(body.readiness);
     setShowPublishGate(true);
     return;
    }
   }
  } catch {
   // Network/server error — fall through to publish (don't block UX on a flaky readiness check)
  }
  state.setShowPublishModal(true);
 }, [state.inspection.id, state.setShowPublishModal]);

 /* Finish fieldwork — advisory order-lifecycle move (never a publish gate). */
 const handleFinishFieldwork = useCallback(() => {
  submitComplete({ intent: "complete" }, { method: "post" });
 }, [submitComplete]);

 /* ---------------------------------------------------------------- */
 /* Item attribute handler */
 /* ---------------------------------------------------------------- */

 // Through `findings`, exactly like a rating or a note. This used to submit a
 // `set-item-attribute` fetcher intent — an intent NO action ever handled, left
 // behind when Phase 5 retired the fetcher write path and made the collab doc
 // the only road. Every answer fell through the action's final `return { ok }`,
 // and a write that reached D1 by any other route was erased by the doc's next
 // flush. Measured 2026-08-30 on the FL Citizens roof pack.
 const handleItemAttribute = useCallback((itemId: string, attributeId: string, value: string | number | boolean | string[] | null) => {
  const sectionId = state.sectionIdForItem(itemId);
  if (sectionId) findings.setItemAttribute(sectionId, itemId, attributeId, value);
 }, [findings, state.sectionIdForItem]);

 /* Photo studio state */
 const [photoStudioOpen, setPhotoStudioOpen] = useState(false);
 const [photoStudioUrl, setPhotoStudioUrl] = useState<string | null>(null);
 const [photoStudioKey, setPhotoStudioKey] = useState<string | null>(null);
 const [photoStudioIndex, setPhotoStudioIndex] = useState(0);
 const [photoStudioTotal, setPhotoStudioTotal] = useState(0);
 // Keep photo-studio state in lockstep across gallery and camera callers.
 const openPhotoStudio = useCallback(
  (next: { url: string | null; key: string | null; index: number; total: number }) => {
   setPhotoStudioUrl(next.url);
   setPhotoStudioKey(next.key);
   setPhotoStudioIndex(next.index);
   setPhotoStudioTotal(next.total);
   setPhotoStudioOpen(true);
  },
  [],
 );
 // DB-16 — dedicated fetcher for set/clear report cover (avoids the
 // shared-fetcher abort hazard; the loader revalidates the cover after).
 const coverFetcher = useFetcher();

 /* ---------------------------------------------------------------- */
 /* D8 — structural editing (section add/dup/delete/move)           */
 /* ---------------------------------------------------------------- */

  const statutoryGroups = useStatutoryGroups(loaderData.templateSnapshot);
  // Every structural edit is refused server-side on a statutory inspection, so
  // the controls for them are withheld rather than offered and rejected.
  const canEditStructure = useStructuralEditingAllowed(loaderData.templateSnapshot);
  // Which group is having an instance added, if any. Null closes the drawer.
  const [addingToGroup, setAddingToGroup] = useState<string | null>(null);
  // Guarded rather than a raw fetcher: recording an instance is a user
  // mutation, and a second click before the first settles would write the same
  // panel twice at the same index.
  const instanceSubmit = useGuardedSubmit<{ ok?: boolean; error?: string }>();
  // Visible while filling rather than at the end: an inspector who learns the
  // form is short two answers when he presses send is already three houses away.
  const formProgress = useStatutoryFormProgress(loaderData.templateSnapshot, state.results);
  // Which revision governs this inspection, decided on the server and only
  // displayed here — two implementations of a date-window question disagree at
  // some boundary, and nobody checks a date boundary by hand. Null when there
  // is nothing to say, which is every ordinary inspection.
  const revisionBannerEl = loaderData.revisionStatus ? (
    <div className="mb-4"><RevisionBanner status={loaderData.revisionStatus}
      inspectionDate={String(state.inspection.date ?? "").slice(0, 10)} /></div>
  ) : null;
 const structure = useStructureEdit({
  rawSnapshot: loaderData.templateSnapshot,
  collabEditing: loaderData.collabEditing,
  results: state.results,
  templateId: (state.inspection.templateId as string | null | undefined) ?? null,
  // Phase U (Batch C2a) — scope the delete-impact tally to the active unit.
  activeUnitId,
  // Optimistic display refresh: structural edits POST + skip revalidation, so
  // push the new section list straight into editor state (the rail / item list
  // re-render immediately instead of only after a reload).
  onApply: (next) => state.setSections(next.sections as unknown as Parameters<typeof state.setSections>[0]),
 });

 /* Plan 7 — Stream customer subdomain (from loader env). Null ⇒ fail closed:
  * video posters/players render a graceful "unavailable" state, never a
  * fabricated subdomain. */
 const streamCustomerSubdomain = loaderData.streamCustomerSubdomain ?? null;
 /* Plan 7 — resolved video backend provider for this tenant ('r2' by default).
  * Drives VideoCapture checkbox gating and VideoPlayer branch selection. */
 const videoProvider = loaderData.videoProvider ?? "r2";

 /* ---------------------------------------------------------------- */
 /* Photo / media operations (extracted hook) */
 /* ---------------------------------------------------------------- */

 const {
  viewer,
  setViewer,
  photoCropTarget,
  setPhotoCropTarget,
  recropWarn,
  setRecropWarn,
  galleryCropSource,
  setGalleryCropSource,
  sessionCoverCrop,
  setSessionCoverCrop,
  posterTarget,
  setPosterTarget,
  coverKey,
  videoPosterUrl,
  pendingPhotoUrl,
  itemGalleryPhotos,
  onOpenPhoto,
  onReorderPhotos,
  onBulkDetachPhotos,
  moveTargets, onBulkMovePhotos,
  onViewerAction,
  performPhotoCropSave,
  performPhotoAnnotationSave,
 } = usePhotoOps({
  state,
  findings,
  streamCustomerSubdomain,
  // #181 — photo array ops route through the Y.Doc (the DO persists it to D1).
  collabDoc: collab?.doc ?? null,
  // Phase U (Batch C2a) — scope photo composite keys to the active unit.
  activeUnitId,
  setPhotoStudioUrl,
  setPhotoStudioKey,
  setPhotoStudioIndex,
  setPhotoStudioTotal,
  setPhotoStudioOpen,
  drain: mediaDrain,
 });

 // Defect-photo view + annotate + crop (separate from usePhotoOps — see hook doc).
 const defectPhotoOps = useDefectPhotoOps({ pendingPhotoUrl,
  state, findings, collabDoc: collab?.doc ?? null, activeUnitId, setRecropWarn, drain: mediaDrain,
 });

 /* Mobile shell state */
 const isMobile = useIsMobile();
 const [mobileDrawer, setMobileDrawer] = useState<MobileDrawerId | null>(null);
 // The phone stack lives in ?section=/?item= so back, deep links and a reload
 // after a camera-induced page eviction all land where the inspector was.
 const urlNav = useEditorUrlNav({
 enabled: isMobile,
 sections: state.sections,
 currentSectionIdx: state.currentSectionIdx,
 activeItemId: state.activeItemId,
 setCurrentSectionIdx: state.setCurrentSectionIdx,
 setActiveItemId: state.setActiveItemId,
 isRated: (sectionId, itemId) => Boolean(findings.getResult(itemId, sectionId).rating),
 });

 const toggleTag = useCallback((tag: { id: string; name: string; color: string }) => {
  if (!state.activeItemId) return;
  const current = state.tagsByItem[state.activeItemId] || [];
  const exists = current.some(t => t.id === tag.id);
  const updated = exists
   ? current.filter(t => t.id !== tag.id)
   : [...current, tag];
  state.setTagsByItem(prev => ({
   ...prev,
   [state.activeItemId!]: updated,
  }));
 }, [state.activeItemId, state.tagsByItem, state.setTagsByItem]);

 /* ---------------------------------------------------------------- */
 /* Tag chip row + clone-last handler for ItemEditor */
 /* ---------------------------------------------------------------- */

 const tagChipRow = state.activeItemId ? (
  <TagChipRow
   pinnedTags={pinnedTags}
   activeTagIds={activeTagIds}
   onToggle={(tag) => toggleTag(tag)}
  />
 ) : null;

 const handleCloneLast = useCloneLast({ state, findings });

 useEffect(() => {
  if (!tagPickerOpen) return;
  const handler = (e: KeyboardEvent) => {
   if (e.key === "Escape") {
    e.preventDefault();
    setTagPickerOpen(false);
   }
  };
  window.addEventListener("keydown", handler);
  return () => window.removeEventListener("keydown", handler);
 }, [tagPickerOpen]);

 /* ---------------------------------------------------------------- */
 /* Track fetcher state for save indicator */
 /* ---------------------------------------------------------------- */

 useEffect(() => {
 // B-17: "fetcher went idle" is NOT "saved" — check the action's ok flag.
 // A failed write keeps dirty=true so the unsaved-changes blocker still arms.
 // FE-2: uploadFetcher participates too — otherwise a photo upload leaves
 // dirty=true forever and the beforeunload blocker traps the inspector.
 const submitting =
 fetcher.state !== "idle" || notesFetcher.state !== "idle" || uploadFetcher.state !== "idle";
 const failed =
 (fetcher.data as { ok?: boolean } | undefined)?.ok === false ||
 (notesFetcher.data as { ok?: boolean } | undefined)?.ok === false ||
 (uploadFetcher.data as { ok?: boolean } | undefined)?.ok === false;
 if (submitting) {
 state.setSaveStatus("saving");
 } else if (state.saveStatus === "saving") {
 if (failed) {
 state.setSaveStatus("error");
 pushToast({
 message: m.editor_route_save_failed(),
				variant: "error",
 durationMs: 8000,
 });
 } else {
 state.setSaveStatus("saved");
 state.setDirty(false);
 const timer = setTimeout(() => state.setSaveStatus("idle"), 2000);
 return () => clearTimeout(timer);
 }
 }
 }, [fetcher.state, notesFetcher.state, uploadFetcher.state]);

 /* ---------------------------------------------------------------- */
 /* Publish result — surface the real server reason (e.g. "not       */
 /* completed") inline in the modal instead of the generic toast.    */
 /* ---------------------------------------------------------------- */
 useEffect(() => {
 if (publishFetcher.state !== "idle" || !publishFetcher.data) return;
 const data = publishFetcher.data;
 if (data.ok) {
 // Successful publish: clear any prior error, close the modal, and refresh
 // loader data so the editor reflects the now-published status.
 setPublishError(null);
 isn.setIsnSync(data.isnSync ?? null);
 state.setShowPublishModal(false);
 revalidator.revalidate();
 } else {
 // Failed precondition: keep the modal open and show the actual reason.
 setPublishError(data.error ?? "Couldn't publish the report. Please try again.");
 }
 }, [publishFetcher.state, publishFetcher.data, state.setShowPublishModal, revalidator]);

 usePublishCompletedStatus(publishFetcher.state, publishFetcher.data,
  () => state.setInspection((prev) => ({ ...prev, status: INSPECTION_STATUS.COMPLETED })));

 /* Finish-fieldwork result — the editor's inspection copy is frozen at mount
  * (see useInspectionState), so revalidation alone leaves the header badge and
  * the toolbar button stale. Patch status locally the same way structural edits
  * do, then revalidate for anything loader-derived. */
 /* One-shot: the reason, and the measurement behind it, live in the hook. */
 useCompletedRevalidation(completeFetcher.state, completeFetcher.data,
  () => state.setInspection((prev) => ({ ...prev, status: INSPECTION_STATUS.COMPLETED })),
  () => revalidator.revalidate());

 /* ---------------------------------------------------------------- */
 /* Rating handler with auto-advance */
 /* ---------------------------------------------------------------- */

 /**
 * B-18 — two root causes lived here:
 * 1. `find(l => l.id === rating)` missed because the old hardcoded
 * buttons emitted 'DEF' while levels carry ids like 'Defect', so
 * `pausesAdvance` (Defect/Monitor stop for notes) never fired.
 * `findRatingLevel` normalises the lookup.
 * 2. Advance ran for every input source. Pointer clicks are the
 * deliberate-editing path (rate → describe → photo); only keyboard
 * rating speed-scans forward (configurable via prefs.autoAdvance).
 */
 const handleRating = useCallback(
 (rating: string, source: 'pointer' | 'keyboard' = 'pointer') => {
 if (!state.activeItemId || !state.currentSection) return;
 haptic(HAPTIC_TAP);
 findings.setRating(state.currentSection.id, state.activeItemId, rating);
 const level = findRatingLevel(state.ratingLevels ?? [], rating);
 const decision = ratingAdvanceDecision({
 source,
 level,
 // IA-130 — until the tenant's preference is actually known, do not
 // advance. Advancing moves the inspector off the item they just rated;
 // staying put is the recoverable direction (press the key again),
 // whereas a wrong auto-advance during a speed-scan silently loses their
 // place. `cloneDefault` below is left ungated on purpose: a clone is
 // user-initiated and its result is visible immediately, so a
 // wrong-scope clone announces itself in a way a stolen keystroke does not.
 // A queued rating (`!findings.ready`) is not in the doc yet, so stay put too.
 mode: prefsLoaded && findings.ready ? inspectionPrefs.autoAdvance : 'off',
 });
 if (decision.focusNotes) {
 const ta = document.getElementById('notes-textarea') as HTMLTextAreaElement | null;
 ta?.focus({ preventScroll: true });
 return;
 }
 if (!decision.advance) return;
 setTimeout(
 () => state.advanceToNextUnrated((newSectionTitle: string) => {
 pushToast({
 message: m.editor_route_entered_next_section({ section: newSectionTitle }),
 durationMs: 2500,
 });
 }),
 inspectionPrefs.autoAdvanceDelayMs,
 );
 },
 [state.activeItemId, state.currentSection, findings, state.advanceToNextUnrated, state.ratingLevels, prefsLoaded, inspectionPrefs.autoAdvance, inspectionPrefs.autoAdvanceDelayMs],
 );

 /* ---------------------------------------------------------------- */
 /* Comment library filtered items */
 /* ---------------------------------------------------------------- */

 const commentLibraryItems = useMemo(
 () =>
 comments.getFilteredComments(
 state.commentLibraryFilter,
 state.commentLibrarySearch,
 ),
 [comments, state.commentLibraryFilter, state.commentLibrarySearch],
 );

 /* ---------------------------------------------------------------- */
 /* Speed mode helpers */
 /* ---------------------------------------------------------------- */

 const toggleSpeedMode = useCallback(() => {
 if (!state.speedMode) {
 // Build flat queue of unrated items
 const flatItems: typeof state.speedItemsRef.current = [];
 for (let s = 0; s < state.sections.length; s++) {
 const sec = state.sections[s];
 for (let i = 0; i < sec.items.length; i++) {
 const item = sec.items[i];
 const r = state.getResult(item.id, sec.id);
 flatItems.push({
 id: item.id,
 label: item.label || item.name || "",
 sectionName: sec.title || sec.name || "",
 sectionIdx: s,
 itemIdx: i,
 rating: (r?.rating as string) || null,
 });
 }
 }
 const queue = flatItems
 .map((it, idx) => ({ idx, rating: it.rating }))
 .filter((x) => !x.rating)
 .map((x) => x.idx);

 if (queue.length === 0) return;
 state.speedItemsRef.current = flatItems;
 state.setSpeedQueue(queue);
 state.setSpeedCurrent(0);
 state.setSpeedMode(true);
 } else {
 state.setSpeedMode(false);
 }
 }, [state]);

 const speedRate = useCallback(
 (levelIdx: number) => {
 if (!state.speedMode) return;
 const qi = state.speedQueue[state.speedCurrent];
 if (qi == null) return;
 const item = state.speedItemsRef.current[qi];
 if (!item || !state.ratingLevels[levelIdx]) return;
 const sid = state.sectionIdForItem(item.id);
 if (sid) {
 findings.setRating(sid, item.id, state.ratingLevels[levelIdx].id);
 }
 // Remove from queue + auto-advance
 const newQueue = [...state.speedQueue];
 newQueue.splice(state.speedCurrent, 1);
 state.setSpeedQueue(newQueue);
 if (newQueue.length === 0) {
 setTimeout(() => state.setSpeedMode(false), 1500);
 return;
 }
 if (state.speedCurrent >= newQueue.length) {
 state.setSpeedCurrent(newQueue.length - 1);
 }
 },
 [state, findings],
 );

 /* ---------------------------------------------------------------- */
 /* Speed mode derived data */
 /* ---------------------------------------------------------------- */

 const speedItem = useMemo(() => {
 if (!state.speedMode) return null;
 const idx = state.speedQueue[state.speedCurrent];
 return idx != null ? state.speedItemsRef.current[idx] || null : null;
 }, [state.speedMode, state.speedQueue, state.speedCurrent]);

 // Shared next/prev cursor moves for the SpeedMode overlay (clamped to the queue).
 const speedNext = useCallback(() => {
 if (state.speedCurrent < state.speedQueue.length - 1) {
 state.setSpeedCurrent(state.speedCurrent + 1);
 }
 }, [state.speedCurrent, state.speedQueue.length, state.setSpeedCurrent]);

 const speedPrev = useCallback(() => {
 if (state.speedCurrent > 0) {
 state.setSpeedCurrent(state.speedCurrent - 1);
 }
 }, [state.speedCurrent, state.setSpeedCurrent]);

 /* ---------------------------------------------------------------- */
 /* Photo upload */
 /* ---------------------------------------------------------------- */

 const { handlePhotoUpload, handleCameraFrame, openPickerForItem, openPickerForChecklistItem, openPickerForDefect, clearPhotoTarget, armedPhotoTarget, armedDefectName, setCameraTarget, handleAnnotateShot } = useEditorPhotoUpload({
 state,
 findings,
 uploadFetcher,
 collabDoc: collab?.doc,
 activeUnitId,
 cameraInputRef,
 libraryInputRef,
 isMobile,
 setAddMediaChooser,
 drain: mediaDrain,
 itemGalleryPhotos,
 openPhotoStudio, defectPhotoOps,
 });

 /* ---------------------------------------------------------------- */
 /* Open-snippets callback (shared by keyboard shortcut + textarea trigger) */
 /* ---------------------------------------------------------------- */

 const openSnippets = useCallback(() => {
 if (!state.activeItemId) return;
 state.setCommentLibraryFilter("my-snippets");
 state.setCommentLibrarySearch("");
 state.setCommentLibrarySelectedIdx(0);
 state.setShowCommentLibrary(true);
 }, [state]);

 // Shared insert handler used by both the CommentLibraryDrawer and the
 // SideRail library tab — keeps the insert logic in one place (DRY).
 const onInsert = useCallback((sectionId: string, itemId: string, text: string) => {
 findings.insertComment(sectionId, itemId, text);
 }, [findings]);

 /* ---------------------------------------------------------------- */
 /* Keyboard shortcuts */
 /* ---------------------------------------------------------------- */

 useEditorKeyboard({
 state,
 findings,
 comments,
 handleRating,
 handleCloneLast,
 cloneDefault: inspectionPrefs.cloneDefault,
 toggleSpeedMode,
 speedRate,
 openSnippets,
 commentLibraryItems,
 serverComments,
 setPublishError,
 setTagPickerOpen,
 openPickerForItem,
 });

 /* Visible items (filtered + searched). */
 const visibleItems = useMemo(() => {
 return state.currentSectionItems.filter((item) => {
 if (!state.itemPassesFilter(item, state.currentSection?.id)) return false;
 if (
 state.searchNeedle &&
 !state.itemMatchesSearch(state.currentSection, item)
 )
 return false;
 return true;
 });
 }, [state]);

 /* ---------------------------------------------------------------- */
 /* Hoisted column elements (shared between desktop + mobile shells) */
 /* ---------------------------------------------------------------- */

 const sectionRailEl = (
 <SectionRail
 mode="fill"
 sections={state.sections}
 activeSection={state.currentSection?.id || ""}
 onSelect={(id) => {
 // Same shared SectionRail in both shells; only where the tap GOES differs.
 // On the phone it is a drill-down (a history entry back can pop), on the
 // desktop it just moves the rail's selection.
 if (isMobile) { urlNav.goToSection(id); return; }
 state.selectSectionById(id);
 state.setActiveView("items");
 }}
 results={state.results}
 activeUnitId={activeUnitId}
 sectionProgress={state.sectionProgress}
 sectionDefectCount={state.sectionDefectCount}
 overviewActive={state.activeView === "property"}
 onSelectOverview={() => {
 state.setActiveView("property");
 // Mobile only, and both lines are load-bearing. The drawer does not
 // close itself, so without the second the inspector taps the entry and
 // keeps looking at the drawer that covers the thing they asked for —
 // the two sibling entries in this same rail already close it.
 if (isMobile) setMobileDrawer(null);
 }}
 onAddSection={structure.addSection}
 onDuplicateSection={structure.duplicateSection}
 onDeleteSection={structure.deleteSection}
 onMoveSection={structure.moveSection}
 onReorderSection={structure.reorderSection}
 onRenameSection={structure.renameSection}
 />
 );

 const Checklist = isMobile ? PhoneChecklist : ItemList;
 const itemListEl = (
 <Checklist
 findings={findings} allItems={state.currentSectionItems} defectCategories={loaderData.defectCategories ?? []} onAddPhoto={openPickerForChecklistItem}
 mode="fill"
 items={visibleItems}
 sectionId={state.currentSection?.id || ""}
 activeItemId={state.activeItemId}
 onSelect={(id) => (isMobile ? urlNav.goToItem(id) : state.setActiveItemId(id))}
 results={state.results}
 activeUnitId={activeUnitId}
 batchMode={state.batchMode}
 batchSelected={state.batchSelected}
 onBatchToggle={(id) => state.toggleBatchSelect(id)}
 onBatchRange={(from, to) => state.batchSelectRange(from, to)}
 onAddItem={canEditStructure ? () => structure.openAddItemPrompt(state.currentSection?.id || "") : undefined}
 onDuplicateItem={canEditStructure ? (itemId) => structure.duplicateItem(state.currentSection?.id || "", itemId) : undefined}
 onDeleteItem={canEditStructure ? (itemId) => structure.deleteItem(state.currentSection?.id || "", itemId) : undefined}
 onMoveItem={canEditStructure ? (itemId, dir) => structure.moveItem(state.currentSection?.id || "", itemId, dir) : undefined}
 onReorderItem={canEditStructure ? (fromId, toId) => reorderItemBySwap(state.currentSectionItems, fromId, toId, state.currentSection?.id || "", structure.moveItem) : undefined}
 onRenameItem={canEditStructure ? (itemId, label) => structure.renameItem(state.currentSection?.id || "", itemId, label) : undefined}
 groups={statutoryGroups} ratingLevels={state.ratingLevels}
 onAddGroupInstance={(groupId) => setAddingToGroup(groupId)}
 />
 );

 const itemEditorEl = state.activeItemId ? (
 <ItemEditor
 key={itemEditorKey(state.currentSection?.id, state.activeItemId)}
 initialTab={isMobile ? "defects" : undefined}
 item={state.activeItem || undefined}
 sectionTitle={state.currentSection?.title}
 /* #61 — the artifact an AI content-review row cites. */
 resultId={loaderData.resultId}
 result={findings.getResult(state.activeItemId, state.currentSection?.id)}
 ratingLevels={state.ratingLevels}
 onRating={handleRating}
 onAddPhoto={openPickerForItem}
 onAddDefectPhoto={openPickerForDefect}
 onOpenDefectPhoto={defectPhotoOps.onOpenDefectPhoto}
 photoUploading={uploadFetcher.state !== "idle"}
 onAddCustomDefect={(input) => {
 if (state.activeItemId && state.currentSection) {
 // Forwarded and spread WHOLE — never destructured. A field named in
 // one place and not the other is how `trade` came to be missing here.
 const d = makeCustomDefect(input);
 if (d) {
 findings.addCustomDefect(state.currentSection.id, state.activeItemId, {
 ...d,
 comment: d.comment ?? "",
 });
 }
 }
 }}
 onToggleCustomDefect={(customId, included) => {
 if (state.activeItemId && state.currentSection) {
 findings.toggleCustomDefect(
 state.currentSection.id,
 state.activeItemId,
 customId,
 included,
 );
 }
 }}
 onAddCustomLimitation={(entry) => {
 // Spread WHOLE, as the custom defect above is — see `trade` there.
 if (state.activeItemId && state.currentSection) findings.addCustomLimitation(state.currentSection.id, state.activeItemId, { ...entry });
 }}
 onToggleCustomLimitation={(customId, included) => {
 if (state.activeItemId && state.currentSection) findings.toggleCustomLimitation(state.currentSection.id, state.activeItemId, customId, included);
 }}
 onNotes={(notes) => {
 if (state.activeItemId && state.currentSection) {
 findings.setNotes(
 state.currentSection.id,
 state.activeItemId,
 notes,
 );
 }
 }}
 onNotesBlur={(notes) => {
 if (state.activeItemId && state.currentSection) {
 findings.commitNotes(
 state.currentSection.id,
 state.activeItemId,
 notes,
 );
 }
 }}
 onValue={(value) => {
 if (state.activeItemId && state.currentSection) {
 findings.setItemValue(
 state.currentSection.id,
 state.activeItemId,
 value,
 );
 }
 }}
 onToggleCanned={(tabName, cannedId, included) => {
 if (state.activeItemId && state.currentSection) {
 haptic(HAPTIC_TAP);
 findings.toggleCannedComment(
 state.currentSection.id,
 state.activeItemId,
 tabName,
 cannedId,
 included,
 );
 }
 }}
 defectStates={defectStates}
 locationSuggestions={locationSuggestions}
 missingFields={missingFields}
 requiredDefectFields={requiredDefectFields}
 categoryColor={catColor}
 defectCategories={loaderData.defectCategories}
 onDefectFields={(cannedId, patch) => {
 if (state.activeItemId && state.currentSection) {
 findings.setDefectFields(
 state.currentSection.id,
 state.activeItemId,
 cannedId,
 patch,
 );
 }
 }}
 onChoicesChange={(tabName, cannedId, selectedChoices) => {
 if (state.activeItemId && state.currentSection) {
 findings.setCannedChoices(
 state.currentSection.id,
 state.activeItemId,
 tabName,
 cannedId,
 selectedChoices,
 );
 }
 }}
 onCommentChange={(tabName, cannedId, comment) => {
 if (state.activeItemId && state.currentSection) {
 findings.setCannedComment(
 state.currentSection.id,
 state.activeItemId,
 tabName,
 cannedId,
 comment,
 );
 }
 }}
 onFlagChange={(tabName, cannedId, flagged) => {
 if (state.activeItemId && state.currentSection) {
 findings.setCannedFlagged(
 state.currentSection.id,
 state.activeItemId,
 tabName,
 cannedId,
 flagged,
 );
 }
 }}
 {...customDefectHandlers(findings, () => (state.activeItemId && state.currentSection ? { sectionId: state.currentSection.id, itemId: state.activeItemId } : null))}
 onItemAttribute={handleItemAttribute}
 onCloneLast={handleCloneLast}
 cloneDefaultScope={inspectionPrefs.cloneDefault}
 tagChipRow={tagChipRow}
 onOpenSnippets={openSnippets}
 onSearchLibrary={comments.searchLibrary}
 onSaveDefectToLibrary={(input) => {
 // Track H (B-20 follow-up): best-effort — the defect itself already landed in
 // result.customComments; a failed library save only costs reuse next time.
 const text = input.comment ? `${input.title} — ${input.comment}` : input.title;
 comments.saveSnippet(
 text,
 "significant",
 state.currentSection?.title || "",
 undefined,
 (state.activeItem?.label || state.activeItem?.name || undefined) as string | undefined,
 ).then((ok) => {
 if (!ok) pushToast({ message: m.editor_route_defect_library_copy_failed(), variant: "warning", durationMs: 6000 });
 });
 }}
 queuedPreviews={[]}
 attachedRepairItems={
 (state.activeItemId
 ? (findings.getResult(state.activeItemId, state.currentSection?.id)
 .recommendations as AttachedRepairItem[] | undefined)
 : undefined) ?? []
 }
 onAttachRepairItem={findings.attachRepairItem}
 onDetachRepairItem={findings.detachRepairItem}
 inspectionId={String(state.inspection.id)}
 coverKey={coverKey}
 onOpenPhoto={onOpenPhoto}
 onReorderPhotos={onReorderPhotos}
 onBulkDetachPhotos={onBulkDetachPhotos}
 moveTargets={moveTargets}
 onBulkMovePhotos={onBulkMovePhotos}
 onPhotoAction={(id, i, a) => { const p = itemGalleryPhotos(id)[i]; if (p) onViewerAction(a, p); }}
 videoPosterUrl={videoPosterUrl}
 pendingPhotoUrl={pendingPhotoUrl}
 />
 ) : (
 /* F12 — the pane offers the next item instead of naming two keys. Items come from the
  * SECTION, not `visibleItems`: a filter emptying the list is not an empty section. */
 <ItemPaneEmptyState
 items={state.currentSectionItems.map((it) => ({ id: it.id, label: it.label || it.name || "" }))}
 isRated={(itemId) => state.getResult(itemId, state.currentSection?.id).rating != null}
 onOpenItem={(itemId) => { state.setActiveItemId(itemId); if (isMobile) setMobileDrawer(null); }}
 />
 );

 const sideRailEl = (
 <SideRail
 locale={displayLocale}
 mode="fill"
 activeItem={state.activeItem ? { id: state.activeItem.id, label: (state.activeItem.label || state.activeItem.name || "") as string, type: state.activeItem.type } : null}
 activeResult={state.activeItemId ? state.getResult(state.activeItemId) : null}
 ratingLevels={state.ratingLevels}
 getRatingColor={state.getRatingColor}
 getRatingLabel={state.getRatingLabel}
 inspectionId={String(state.inspection.id)}
 photoCount={inspectionPhotoCount}
 onGallerySetCover={(p) => setGalleryCropSource(p)}
 onGalleryAnnotate={(p) => openPhotoStudio({ url: p.url, key: p.key, index: 0, total: 0 })}
 serverComments={serverComments}
 librarySort={comments.sort}
 onLibrarySearch={(q) => state.setCommentLibrarySearch(q)}
 onLibraryInsert={(text, id) => {
 if (!state.activeItemId || !state.currentSection) return;
 onInsert(state.currentSection.id, state.activeItemId, text);
 comments.touchSnippet(id);
 }}
 onLibraryTabChange={(isOpen) => setLibrarySideOpen(isOpen)}
 categoryColor={catColor}
 />
 );

 /* B-22: empty-template CTA — shown instead of normal editor body when the
  * inspection has no sections (template not applied yet). Opens the
  * InspectionSettingsSheet where the user can pick a template; on a phone it
  * is the template chooser itself (canvas X4). */
 const emptyTemplateEl = state.sections.length === 0 ? (
 <EmptyTemplate phone={isMobile} inspection={state.inspection} onChoose={() => state.setSettingsOpen(true)} />
 ) : null;

 /* The "Inspection Details" overview, mounted by BOTH shells below. The two
  * render trees are separate, so markup that lives in only one of them is
  * simply absent from the other: this was inline in the desktop tree, and
  * choosing "Inspection Details" in the mobile Sections drawer therefore
  * rendered nothing at all -- no PROPERTY INFO, no statutory panel, at any
  * width. Same shape as the photo-input bug the next comment records, and the
  * same fix. */
 const propertyOverviewEl = (
  <InspectionOverview
   inspection={state.inspection} phone={isMobile}
   templateFields={activePropertyPreset}
   onSaveField={(fieldId, value) => {
    state.setInspection((prev) => ({ ...prev, [fieldId]: value }));
   }}
   onCommitFacts={savePropertyFacts}
   statutoryDetails={loaderData.statutoryDetails}
   statutoryCoverage={loaderData.statutoryCoverage}
   statutoryPreviewHref={`/api/inspections/${loaderData.inspection.id}/statutory-form/preview.pdf`}
   pcaNarrative={loaderData.pcaNarrative}
   complianceData={{ ...loaderData.compliance, relianceText: loaderData.relianceText }}
   savingCommercial={subtypeBusy || tierBusy}
   onChangeSubtype={(subtype) => {
    // Optimistic ONLY on acceptance: a refused submit sent nothing, and
    // moving the local value anyway would show a subtype the server does
    // not hold. Refused means the control snaps back, which is visible.
    if (saveSubtype(subtype)) state.setInspection((prev) => ({ ...prev, commercialSubtype: subtype }));
   }}
   onChangeTier={(tier) => {
    if (saveTier(tier)) state.setInspection((prev) => ({ ...prev, reportTier: tier }));
   }}
   onPropertyTypeSaved={(propertyType) => {
    // Patch the editor's copy so the select keeps the pick, then reload the
    // loader so the surfaces that read it (the units switcher) follow.
    state.setInspection((prev) => ({ ...prev, propertyType: propertyType ?? undefined }));
    revalidator.revalidate();
   }}
  />
 );

 // Task 16 — hoisted so the SAME elements mount in both the mobile and
 // desktop render trees below (they're two separate early-return JSX trees,
 // not nested). FE-2 already hit this bug once for the old single photo
 // input (see the comment that used to sit here): a ref/overlay defined only
 // in the desktop tree is simply null/absent on mobile, so any handler that
 // targets it silently no-ops. camera/library inputs feed handlePhotoUpload
 // directly; the add-media chooser (camera vs library vs video) and the
 // video-capture overlay it can open must mount on both surfaces too, since
 // onPhoto/onAddPhoto/onAddDefectPhoto now route mobile through the chooser.

 const photoInputsEl = (
 <>
 <input
 ref={cameraInputRef}
 type="file"
 accept="image/*"
 capture="environment"
 className="hidden"
 onChange={handlePhotoUpload}
 />
 <input
 ref={libraryInputRef}
 type="file"
 accept="image/*"
 multiple
 className="hidden"
 onChange={handlePhotoUpload}
 />
 </>
 );

 const addMediaOverlaysEl = (
 <>
 {/* Plan 7 — add-media chooser: take a photo, add from library, or video.
 * Video requires a connection (no offline queue); the Video option
 * disables + hints when offline. */}
 {addMediaChooser && (
 <AddMediaChooser
 // Dismissing is the inspector backing out: drop any armed defect target
 // rather than leaving it to catch the next photo they add.
 onClose={() => { setAddMediaChooser(null); clearPhotoTarget(); }}
 onTakePhoto={() => {
 const t = addMediaChooser;
 setAddMediaChooser(null);
 // Task 16 used `<input capture>` here: four taps and two OS context
 // switches per photo. The in-app screen stays open instead, and falls
 // back to that same input when getUserMedia is refused.
 state.setCameraItemId(t?.itemId ?? state.activeItemId ?? null);
 state.setCameraOpen(true);
 }}
 onAddFromLibrary={() => {
 setAddMediaChooser(null);
 libraryInputRef.current?.click();
 }}
 onPickVideo={() => {
 const t = addMediaChooser;
 setAddMediaChooser(null);
 setVideoCaptureTarget(t);
 }}
 onFromInspection={collab?.doc ? () => {
 const { itemId } = addMediaChooser;
 setPhotoReuse(photoReuseDestination(state.sections, itemId, state.sectionIdForItem(itemId) ?? state.currentSection?.id, activeUnitId, armedPhotoTarget()));
 setAddMediaChooser(null);
 clearPhotoTarget();
 } : undefined}
 />
 )}
 {photoReuse && collab?.doc && (
 <InspectionPhotoPicker doc={collab.doc} inspectionId={String(state.inspection.id)} sections={state.sections} destination={photoReuse} onClose={() => setPhotoReuse(null)} />
 )}

 {/* Plan 7 — video capture + pluggable backend upload overlay. */}
 {videoCaptureTarget && (
 <VideoCapture
 inspectionId={String(state.inspection.id)}
 provider={videoProvider}
 itemId={videoCaptureTarget.itemId}
 onClose={() => setVideoCaptureTarget(null)}
 onUploaded={() => {
 setVideoCaptureTarget(null);
 revalidator.revalidate();
 }}
 />
 )}
 </>
 );

 /* ---------------------------------------------------------------- */
 /* Render */
 /* ---------------------------------------------------------------- */

 const publishNow = (markComplete: boolean, extras: PublishExtras) => {
 // Keep the modal open: the publish-result effect closes it on success
 // and shows the real server reason inline on failure. `markComplete`
 // also closes the order axis first (advisory — never blocks publish);
 // the badge follows the answer's `completed` flag (usePublishCompletedStatus).
 setPublishError(null);
 // The auto-sign choice rides ALONG WITH the publish, never beside it.
 // It used to be a separate fetcher fired by the checkbox, racing this
 // request: the publish handler re-reads the inspection row to decide
 // whether to sign, and if the toggle had not landed yet it read the OLD
 // value and published UNSIGNED. The flag still persisted, so the next
 // publish signed — the worst shape for a bug like this, because the
 // reader concludes they mis-clicked rather than that a report went out
 // unsigned.
 logFieldEvent("action", "publish");
 submitPublish(
 {
 intent: "publish",
 autoSignOnPublish: String(autoSign), ...extras,
 ...(markComplete ? { markComplete: "true" } : {}),
 },
 { method: "post" },
 );
 };
 /**
  * The dialogs that END a job — report settings, sign, the publish
  * readiness gate, publish — plus the unsaved-changes blocker.
  *
  * Held in a fragment rendered by BOTH the mobile and the desktop tree. They
  * used to live only in the desktop one, below the `isMobile` early return —
  * so on a phone there was no Publish, no Sign, and no way to reach them: the
  * mobile app bar's own "More actions" button was a comment reading
  * `future: open more menu`. An inspector could complete the entire
  * walkthrough on the device they carry and then not finish it.
  */
 const finishActionsEl = (
 <>
 {/* ⚠️ SHARED — `useBlocker` arms for BOTH layouts, so the release must mount for both. Desktop-only, a dirty inspection refused to navigate with nothing on screen to release it, and the back chevron stayed dead for the rest of the session. See editor-mobile-dialog-mount.spec.ts. */}
 <UnsavedChangesBlocker
 open={blocker.state === "blocked"}
 onStay={cancelLeave}
 onLeave={confirmLeave}
 />
 {/* Inspection settings sheet */}
 <InspectionSettingsSheet
 open={state.settingsOpen}
 onClose={() => state.setSettingsOpen(false)}
 inspectionId={String(state.inspection.id)}
 // Template schema drives the whole editor state (frozen at mount in useInspection),
 // so a template change requires a full route reload — this also fixes the same
 // staleness for mid-inspection template switches, not just the empty case.
 onTemplateApplied={() => window.location.reload()}
 />
 {/* Publish confirmation modal */}
 <PublishModal
 open={state.showPublishModal}
 progress={{ rated: state.progress.rated, total: state.progress.total, pct: state.progress.pct }}
 status={state.inspection.status as string}
 publishError={publishError} isSubmitting={publishBusy} {...isn.modalProps}
 isAmendment={loaderData.nextPublishIsAmendment}
 onClose={() => { setPublishError(null); state.setShowPublishModal(false); }}
 onPublish={publishNow}
 autoSign={autoSign}
 onAutoSignToggle={handleAutoSignToggle}
 />
 {/* Inspector sign modal */}
 <SignModal
 open={signModalOpen}
 onSubmit={handleSignSubmit}
 onCancel={() => setSignModalOpen(false)}
 failed={Boolean(signFetcher.data && !(signFetcher.data as { ok: boolean }).ok)}
 />
 {/* Publish gate modal */}
 <PublishGateModal
  open={showPublishGate}
  readiness={publishReadiness}
  onClose={() => setShowPublishGate(false)}
  onProceed={() => {
   // IA-7 warning mode — user acknowledged the soft gaps.
   setPublishError(null);
   setShowPublishGate(false);
   state.setShowPublishModal(true);
  }}
  onOpenDetails={() => { setShowPublishGate(false); state.setActiveView("property"); }}
  onJump={(b: PublishBlockingDefect) => {
   state.selectSectionById(b.sectionId);
   state.setActiveItemId(b.itemId);
   setShowPublishGate(false);
   setTimeout(() => {
    const sel = b.missing[0] === 'trade' ? 'select' : 'input[type="text"]';
    const el = document.querySelector<HTMLElement>(`[data-defect-id="${b.cannedId}"] ${sel}`);
    if (el) el.focus();
   }, 100);
  }}
 />
 </>
 );
 /* Every media overlay the editor owns, rendered by BOTH returns. They used to
  * live only in the desktop branch, below the `if (isMobile)` early return — so
  * on a phone the lightbox every thumbnail tap targets, the annotator and both
  * croppers were mounted nowhere, and the tap was dead. Same move as `finishActionsEl`. */
 const mediaOverlaysEl = (
 <>
 {addMediaOverlaysEl}
 {ratingPrompt}
 {presence.status === "expired" && <SessionExpiredScreen />}
 {/* In-app capture screen — stays open across shots; every frame is queued
  * as it is taken. Falls back to the OS camera input if the browser refuses
  * getUserMedia, so a refusal never leaves the inspector without a camera. */}
 <FieldCamera
 open={state.cameraOpen}
 onClose={() => { state.setCameraOpen(false); state.setCameraItemId(null); if (!nativeCameraFallbackRef.current) clearPhotoTarget(); nativeCameraFallbackRef.current = false; }}
 onCapture={handleCameraFrame}
 onUnavailable={() => { nativeCameraFallbackRef.current = true; cameraInputRef.current?.click(); }}
 defectName={armedDefectName ?? undefined} onTargetChange={setCameraTarget} onMarkUp={handleAnnotateShot}
 />
 {/* Photo studio overlay */}
 <PhotoAnnotator
 open={photoStudioOpen}
 photoUrl={photoStudioUrl}
 photoIndex={photoStudioIndex}
 totalPhotos={photoStudioTotal}
 sectionName={state.currentSection?.title || state.currentSection?.name || ""}
 initialAnnotationsJson={null}
 target="item" subject={(state.activeItem?.label || state.activeItem?.name || state.currentSectionItems.find(i => i.id === state.cameraItemId)?.label) as string | undefined}
 isCover={!!photoStudioKey && (state.inspection.coverPhotoId as string | null) === photoStudioKey}
 onSetCover={photoStudioKey ? () => {
  const isCover = (state.inspection.coverPhotoId as string | null) === photoStudioKey;
  coverFetcher.submit(
   { intent: "set-cover", coverPhotoId: isCover ? "" : photoStudioKey },
   { method: "post" },
  );
 } : undefined}
 onSave={({ blob, nodesJson }) => {
  const itemId = state.activeItemId ?? state.cameraItemId;
  if (itemId && photoStudioIndex != null) {
   const sectionId = state.currentSection?.id;
   // #181 — the Y.Doc owns results.data: bake the annotation JPEG to R2 + mirror
   // the returned annotatedKey into the doc, through the media queue.
   // performPhotoAnnotationSave returns false only in the brief pre-connect
   // window before the doc is live; fall back to the online annotate relay then.
   if (!performPhotoAnnotationSave({ itemId, photoIndex: photoStudioIndex, sectionId }, blob, nodesJson)) {
    const fd = new FormData();
    fd.append("intent", "annotate");
    fd.append("itemId", itemId);
    fd.append("photoIndex", String(photoStudioIndex));
    fd.append("nodes", nodesJson);
    if (sectionId) fd.append("sectionId", sectionId);
    fd.append("image", new File([blob], "annotated.jpg", { type: "image/jpeg" }));
    coverFetcher.submit(fd, { method: "post", encType: "multipart/form-data" });
   }
  }
  setPhotoStudioOpen(false);
 }}
 onClose={() => setPhotoStudioOpen(false)}
 />
 {/* Task 8 — unified MediaViewer for an item's photo strip (tap a thumbnail
  * to open; the bottom toolbar routes cover/annotate/revert/delete to the
  * per-photo endpoints; crop opens the PhotoCropper, rotate/caption are no-ops). */}
 <MediaViewer
 photos={viewer.index !== null ? itemGalleryPhotos(viewer.itemId) : []}
 index={viewer.index}
 onClose={() => setViewer((v) => ({ ...v, index: null }))}
 onAction={onViewerAction}
 streamCustomerSubdomain={streamCustomerSubdomain}
 inspectionId={String(state.inspection.id)}
 />
 <DefectPhotoOverlays
 ops={defectPhotoOps}
 inspectionId={String(state.inspection.id)}
 streamCustomerSubdomain={streamCustomerSubdomain}
 sectionName={state.currentSection?.title || state.currentSection?.name || ""}
 />
 {/* Plan 7 — poster-frame picker for a video entry (opened by the "Poster
  * frame" toolbar action). Fails closed when the Stream subdomain is absent. */}
 {posterTarget && (
 <PosterPicker
  inspectionId={String(state.inspection.id)}
  streamUid={posterTarget.streamUid}
  durationSec={posterTarget.durationSec}
  posterPct={posterTarget.posterPct}
  streamCustomerSubdomain={streamCustomerSubdomain}
  onClose={() => setPosterTarget(null)}
 />
 )}
 {/* Plan 4 (Task 8) — per-photo crop overlay. Cropping ALWAYS re-derives from
  * the ORIGINAL key. A re-crop that would discard an existing annotation warns
  * first (no native window.confirm). */}
 {photoCropTarget && (
 <PhotoCropper
  sourceUrl={fullResUrl(photoCropTarget.sourceUrl)}
  allowFree
  title={m.editor_route_crop_photo()}
  saveLabel={m.editor_route_save_crop()}
  onCancel={() => setPhotoCropTarget(null)}
  onSave={(blob, crop) => {
   const target = photoCropTarget;
   setPhotoCropTarget(null);
   const run = () => performPhotoCropSave(target, blob, crop);
   if (target.hasAnnotation) setRecropWarn({ run });
   else run();
  }}
 />
 )}
 {/* Plan 4 — re-crop warning modal (annotation will be discarded). */}
 <RecropWarningModal
 open={Boolean(recropWarn)}
 onCancel={() => setRecropWarn(null)}
 onConfirm={() => { const r = recropWarn?.run; setRecropWarn(null); r?.(); }}
 />
 {/* Media Studio — gallery "Set as cover" crop overlay */}
 {galleryCropSource && (
 <CoverCropper
  sourceUrl={fullResUrl(galleryCropSource.url)}
  sourceKey={galleryCropSource.key}
  initialCrop={
   sessionCoverCrop?.key === galleryCropSource.key
    ? sessionCoverCrop.crop
    : coverCropFor(state.inspection as Record<string, unknown>, galleryCropSource.key)
  }
  onCancel={() => setGalleryCropSource(null)}
  onSave={(blob, c) => {
   const crop = { aspect: c.aspect, orientation: c.orientation, ...c.pixels };
   setSessionCoverCrop({ key: galleryCropSource.key, crop });
   const fd = new FormData();
   fd.append("intent", "crop-cover");
   fd.append("sourceKey", galleryCropSource.key);
   fd.append("crop", JSON.stringify(crop));
   fd.append("image", new File([blob], "cover.jpg", { type: "image/jpeg" }));
   coverFetcher.submit(fd, { method: "post", encType: "multipart/form-data" });
   setGalleryCropSource(null);
  }}
 />
 )}
 </>
 );

 if (isMobile) {
 return (
 <MobileDrillShell
 level={urlNav.level} detailsOpen={state.activeView === "property"}
 inspectionId={String(state.inspection.id)} connection={presence.status}
 inspectionTitle={(state.inspection.propertyAddress as string) || m.editor_mobile_eyebrow_inspection()}
 sectionTitle={state.currentSection?.title ?? ""}
 itemLabel={((state.activeItem?.label || state.activeItem?.name) as string | undefined) ?? m.editor_route_select_an_item()}
 onBack={() => {
  // The overview is a destination the URL does not know about, so it needs
  // its own step out, or Back from it leaves the inspection entirely.
  if (state.activeView === "property") { state.setActiveView("items"); return; }
  urlNav.goUp();
 }}
 onMore={() => setMobileDrawer("actions")}
 onOpenSearch={() => setMobileDrawer("search")}
 onOpenPreview={() => setMobileDrawer("preview")}
 onNext={urlNav.goNext && (() => { state.setActiveView("items"); urlNav.goNext?.(); })} nextLabel={urlNav.nextLabel}
 percentComplete={state.progress.pct}
 onCapture={() => { clearPhotoTarget(); state.setCameraItemId(state.activeItemId); state.setCameraOpen(true); }}
 overlays={<>
  {photoInputsEl}
  {mediaOverlaysEl}
  <MobileBottomDrawer open={mobileDrawer === "search"} onClose={() => setMobileDrawer(null)} title={m.editor_mobile_search()}>
  <MobileReportSearch
   sections={state.sections} ratingLevels={state.ratingLevels} defectCategories={loaderData.defectCategories}
   getResult={(itemId, sectionId) => state.getResult(itemId, sectionId)}
   onJump={(sectionId, itemId) => { setMobileDrawer(null); urlNav.goToItemIn(sectionId, itemId); }}
  />
  </MobileBottomDrawer>
  <MobileBottomDrawer open={mobileDrawer === "preview"} onClose={() => setMobileDrawer(null)} title={m.editor_route_drawer_preview()}>
  {sideRailEl}
  </MobileBottomDrawer>
  <MobileBottomDrawer open={mobileDrawer === "theme"} onClose={() => setMobileDrawer(null)} title={m.nav_theme_label()}>
  <div className="p-4"><ThemeSegmentControl /></div>
  </MobileBottomDrawer>
  <MobileFinishDrawer
  open={mobileDrawer === "actions"}
  onClose={() => setMobileDrawer(null)}
  finish={{ inspectionId: String(state.inspection.id), address: (state.inspection.propertyAddress as string) || m.editor_mobile_eyebrow_inspection(), rated: state.progress.rated, total: state.progress.total, findings: state.sections.reduce((n, sec) => n + state.sectionDefectCount(sec.id), 0), status: state.inspection.status as string, isAmendment: loaderData.nextPublishIsAmendment, autoSign, onAutoSignToggle: handleAutoSignToggle, publishError, isSubmitting: publishBusy, publishOk: !!publishFetcher.data?.ok, onPublish: publishNow, ...isn.modalProps, onFill: (b, patch) => findings.setDefectFields(b.sectionId, b.itemId, b.cannedId, patch), onOpen: (b) => urlNav.goToItemIn(b.sectionId, b.itemId), onOpenDetails: () => state.setActiveView("property") }}
  onSign={() => setSignModalOpen(true)}
  onOpenSettings={() => state.setSettingsOpen(true)}
  onFinishFieldwork={(state.inspection.status as string) !== "completed" ? handleFinishFieldwork : null}
  finishingFieldwork={completeBusy}
  onOpenTheme={() => setMobileDrawer("theme")}
  onPreviewReport={loaderData.tenantSlug ? () => window.open(`/report-view/${loaderData.tenantSlug}/${state.inspection.id}`, "_blank", "noopener") : null}
  onPreviewSummary={loaderData.tenantSlug && (state.inspection as Record<string, unknown>).propertyType !== "commercial" ? () => window.open(`/report-view/${loaderData.tenantSlug}/${state.inspection.id}?summary=1`, "_blank", "noopener") : null} />
  {finishActionsEl}
 </>}
 >
 {revisionBannerEl}
 {/* `activeView === "property"` is checked FIRST, exactly as the desktop tree
     checks it: choosing "Inspection Details" leaves whichever level the URL
     is on, so testing the level first would keep showing that screen and the
     overview would be unreachable from a phone. The empty-template CTA still
     wins over both: an inspection with no sections has no details to show. */}
 {emptyTemplateEl ?? (state.activeView === "property" ? propertyOverviewEl : urlNav.level === "item" ? itemEditorEl : urlNav.level === "items" ? itemListEl : <>
  <InspectionHero timeZone={loaderData.displayTimeZone} inspectionId={String(state.inspection.id)} address={(state.inspection.propertyAddress as string) || ""} date={String(state.inspection.date ?? "")}
   city={state.inspection.addressCity as string | null | undefined} yearBuilt={state.inspection.yearBuilt as number | null | undefined} />
  <InspectionProgressCard rated={state.progress.rated} total={state.progress.total} photos={inspectionPhotoCount}
   findings={state.sections.reduce((n, sec) => n + state.sectionDefectCount(sec.id), 0)}
   upNext={urlNav.nextItemLabel ? `${urlNav.nextLabel} › ${urlNav.nextItemLabel}` : urlNav.nextLabel} />
  {sectionRailEl}</>)}
 </MobileDrillShell>
 );
 }

 return (
 <div
  /* Desktop editor minimum design width 1024px (iPad landscape fits without
     scroll; real phones/small tablets never reach here — the isMobile branch
     above owns <768px). Below 1024 the whole editor scrolls horizontally
     instead of squeezing the fixed-width rails; the fixed header/footer stay
     pinned to the viewport and always cover the visible area. */
  className="flex h-screen bg-ih-bg-card overflow-x-auto"
 >
 {photoInputsEl}

 {/* SpeedMode overlay */}
 {state.speedMode && speedItem && (
 <SpeedMode
 item={{
 id: speedItem.id,
 label: speedItem.label,
 type: "rich",
 }}
 sectionTitle={speedItem.sectionName}
 result={state.getResult(speedItem.id)}
 onRating={(rating) => {
 const levelIdx = state.ratingLevels.findIndex(
 (l) => l.id === rating,
 );
 if (levelIdx >= 0) speedRate(levelIdx);
 }}
 onPrev={speedPrev}
 onNext={speedNext}
 onExit={() => state.setSpeedMode(false)}
 currentIndex={state.speedCurrent}
 totalCount={state.speedQueue.length}
 onNextItem={speedNext}
 onPrevItem={speedPrev}
 onJumpTo={(sectionId, itemId) => {
 state.selectSectionById(sectionId);
 state.setActiveItemId(itemId);
 state.setSpeedMode(false);
 }}
 ratingLevels={state.ratingLevels}
 sections={state.sections as Array<{ id: string; title?: string; name?: string; items?: Array<{ id: string; label?: string; name?: string }> }>}
 />
 )}

 {/* Keyboard cheatsheet overlay */}
 {state.showCheatsheet && <KeyboardHud onClose={() => state.setShowCheatsheet(false)} />}

 {mediaOverlaysEl}

 {/* D8 — structural delete confirmation modal (section OR item; NEVER window.confirm). */}
 <StructureDeleteModal
  open={Boolean(structure.deletePending)}
  title={structure.deletePending?.title ?? ""}
  noun={structure.deletePending?.kind ?? "section"}
  impact={structure.deletePending?.impact ?? { items: 0, ratings: 0, notes: 0, photos: 0 }}
  onCancel={structure.cancelDelete}
  onConfirm={structure.confirmDelete}
 />

 {/* D8 — "Add section" title prompt. */}
 <AddSectionPromptModal
  open={structure.addSectionPromptOpen}
  value={structure.addSectionTitle}
  onChange={structure.setAddSectionTitle}
  onConfirm={structure.submitAddSection}
  onCancel={structure.closeAddSectionPrompt}
 />

 <AddGroupInstanceHost
   groups={statutoryGroups}
   groupId={addingToGroup}
   saving={instanceSubmit.busy}
   onClose={() => setAddingToGroup(null)}
   onSave={(group, fields) => {
     instanceSubmit.submit(
       {
         intent: "add-statutory-instance",
         groupId: group.id,
         index: String(group.capacity),
         fields: JSON.stringify(fields),
       },
       { method: "post" },
     );
     setAddingToGroup(null);
   }}
 />

 {/* D8 — "Add item" type-picker. */}
 <AddItemTypeModal
  open={Boolean(structure.addItemPending)}
  onConfirm={structure.submitAddItem}
  onCancel={structure.closeAddItemPrompt}
 />

 {/* D8 — save structure to template / as new template. */}
 <SaveTemplateModal
  mode={structure.saveTemplatePending?.mode ?? null}
  name={structure.saveTemplateName}
  onChangeName={structure.setSaveTemplateName}
  onConfirm={structure.submitSaveTemplate}
  onCancel={structure.closeSaveTemplate}
 />





 {/* #181 — Version history panel (collab Phase 4). Only reachable when the
     collabEditing flag is on (the trigger button is gated in EditorHeader).
     Live convergence for ALL clients (incl. the initiator) is now driven by the
     DO's MSG_RESTORE control frame (Task 12b): each client drops its local Y.Doc
     + IndexedDB and resyncs. The onRestored revalidate below is belt-and-braces —
     it refreshes loader data for the non-collab projection path. */}
 <VersionHistoryPanel
 open={versionHistoryOpen}
 onClose={() => setVersionHistoryOpen(false)}
 inspectionId={String(loaderData.inspection.id)}
 onRestored={() => { revalidator.revalidate(); }}
 doc={collab?.doc ?? null}
 currentResults={state.results as unknown as ResultsProjection}
 />


 {finishActionsEl}

 {/* Comment library drawer */}
 <CommentLibraryDrawer
 open={state.showCommentLibrary}
 comments={{
 filterMode: comments.filterMode,
 setFilterMode: comments.setFilterMode,
 sort: comments.sort,
 setSort: comments.setSort,
 touchSnippet: comments.touchSnippet,
 }}
 state={{
 activeItem: state.activeItem,
 currentSection: state.currentSection,
 activeItemId: state.activeItemId,
 getResult: state.getResult,
 getRatingLabel: state.getRatingLabel,
 commentLibraryFilter: state.commentLibraryFilter,
 setCommentLibraryFilter: state.setCommentLibraryFilter,
 setCommentLibrarySelectedIdx: state.setCommentLibrarySelectedIdx,
 commentLibrarySearch: state.commentLibrarySearch,
 setCommentLibrarySearch: state.setCommentLibrarySearch,
 commentLibrarySelectedIdx: state.commentLibrarySelectedIdx,
 setShowCommentLibrary: state.setShowCommentLibrary,
 }}
 serverComments={serverComments}
 onInsert={onInsert}
 onClose={() => state.setShowCommentLibrary(false)}
 />

 {/* Section picker modal */}
 <SectionPickerModal
 open={state.sectionPickerOpen}
 sectionPickerQuery={state.sectionPickerQuery}
 setSectionPickerQuery={state.setSectionPickerQuery}
 filteredSectionsForPicker={state.filteredSectionsForPicker}
 sections={state.sections}
 pickSection={state.pickSection}
 closeSectionPicker={state.closeSectionPicker}
 />

 {/* Tag picker modal */}
 <TagPickerModal
  open={tagPickerOpen && Boolean(state.activeItemId)}
  activeItemId={state.activeItemId ?? ""}
  tagsByItem={state.tagsByItem}
  presetTags={PRESET_TAGS}
  onToggle={toggleTag}
  onClose={() => setTagPickerOpen(false)}
 />


 {/* ------------------------------------------------------------ */}
 {/* Fixed top header with progress bar */}
 {/* ------------------------------------------------------------ */}
 <EditorHeader
 state={state}
 tenantSlug={loaderData.tenantSlug}
 setSignModalOpen={setSignModalOpen}
 handlePublishClick={handlePublishClick}
 handleFinishFieldwork={handleFinishFieldwork}
 finishingFieldwork={completeBusy}
 collabEditing={loaderData.collabEditing}
 onOpenVersionHistory={() => setVersionHistoryOpen(true)}
 onChangeTemplate={() => state.setSettingsOpen(true)}
 onSaveAsNewTemplate={() => structure.openSaveTemplate("new")}
 onUpdateSourceTemplate={() => structure.openSaveTemplate("back")}
 canUpdateSourceTemplate={structure.canSaveBack}
 perUnitControls={
  showUnitsSurface ? (
   <div className="flex items-center gap-2">
    {isPerUnit && (
      <BreadcrumbDropdown units={units} activeUnitId={activeUnitId} onSelect={requestScope} />
    )}
    <Button
     variant="secondary"
     size="sm"
     onClick={() => setUnitsManagerOpen(true)}
     className="hidden lg:inline-flex"
     title={m.editor_route_manage_units()}
     icon={
      <svg className="w-3.5 h-3.5 text-ih-fg-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
       <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
      </svg>
     }
    >
     {m.editor_route_units()}
    </Button>
    <Button
     variant="secondary"
     size="sm"
     onClick={() => setCostItemsOpen(true)}
     className="hidden lg:inline-flex"
     title={m.editor_route_cost_items_title()}
     icon={
      <svg className="w-3.5 h-3.5 text-ih-fg-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
       <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.66 0-3 .9-3 2s1.34 2 3 2 3 .9 3 2-1.34 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V6m0 12v-2m0-10a4 4 0 100 8 4 4 0 000-8z" />
      </svg>
     }
    >
     {m.editor_route_cost_items()}
    </Button>
   </div>
  ) : undefined
 }
 />
 {/* Commercial PCA Phase U (Batch C2b) — units management drawer */}
 {showUnitsSurface && (
  <UnitsManager
   open={unitsManagerOpen}
   onClose={() => setUnitsManagerOpen(false)}
   inspectionId={String(state.inspection.id)}
   units={units}
   mode={unitInspectionMode}
   fetcher={unitsFetcher}
   guardedSubmit={submitUnits}
   busy={unitsBusy}
  />
 )}
 {/* Commercial PCA Phase C Task 13b — cost items drawer (Opinion of Cost) */}
 {showUnitsSurface && (
  <CostItemsHost
   open={costItemsOpen}
   onClose={() => setCostItemsOpen(false)}
   inspectionId={String(state.inspection.id)}
  />
 )}
 {/* ------------------------------------------------------------ */}
 {/* 4-column layout below header */}
 {/* ------------------------------------------------------------ */}
 <div className="flex flex-1 pt-14 pb-9 min-w-[1024px]">
 {/* B-22: if no sections, show the empty-template CTA spanning the full body */}
 {emptyTemplateEl ? (
 <div className="flex-1 flex">
  {emptyTemplateEl}
 </div>
 ) : (
 <>
 {/* Column 1: Section Rail (200px) — hidden in fullscreen */}
 {!state.itemFullscreen && sectionRailEl}

 {/* Column 2: Item List (280px, items-only) — hidden in fullscreen */}
 {!state.itemFullscreen && (
 <div className="w-[280px] flex-shrink-0 border-r border-ih-border flex flex-col overflow-hidden relative">
 {/* Filter tabs. Fixed 280px: es-419 "Sin calificar" broke mid-phrase inside its chip, so the STRIP wraps and labels do not. */}
 <div className="flex flex-wrap items-center gap-1 px-3 py-1.5 border-b border-ih-border">
 <SegmentedControl
 ariaLabel={m.editor_route_item_filter()}
 value={state.itemFilter}
 onChange={(v) => state.setItemFilter(v as ItemFilter)}
 options={(["all", "unrated", "issues", "flagged"] as const).map((f) => ({
 value: f,
 label: (
 <span className="whitespace-nowrap">
 {f === "all" ? m.editor_route_filter_all() : f === "unrated" ? m.editor_route_filter_unrated() : f === "issues" ? m.editor_route_filter_issues() : m.editor_route_filter_flagged()}
 {f !== "all" && (
 <span className="ml-1 text-[10px]">
 {f === "unrated" ? state.filterCounts.unrated : f === "issues" ? state.filterCounts.issues : state.filterCounts.flagged}
 </span>
 )}
 </span>
 ),
 }))}
 />
 {formProgress && (
 <span className="ml-auto text-[11px] text-ih-fg-3 whitespace-nowrap">
 {m.statutory_form_completeness({ answered: String(formProgress.answered), total: String(formProgress.total) })}
 </span>
 )}
 {/* Batch mode toggle — object-scoped action, lives with the items it selects
     (moved out of the global header). */}
 <IconButton
 onClick={() => {
  if (state.batchMode) {
  state.setBatchMode(false);
  state.setBatchSelected({});
  } else {
  state.setBatchMode(true);
  }
 }}
 selected={state.batchMode}
 size="sm"
 className="ml-auto"
 title={state.batchMode ? m.editor_route_exit_batch_mode() : m.editor_route_batch_mode()}
 aria-label={state.batchMode ? m.editor_route_exit_batch_mode() : m.editor_route_batch_select_items()}
 >
 <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
 <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
 </svg>
 </IconButton>
 </div>
 {itemListEl}
 </div>
 )}

 {/* Column 3: Item Editor (flex-1, focal) or Inspection Details overview — always rendered */}
 <div className="flex-1 min-w-0 relative flex flex-col border-t-2 border-ih-primary">
 {/* Fullscreen toggle — object-scoped action (focuses the item editor); pinned
     to the pane top-right, outside the scroll area. Hidden in the property
     overview. Serves as the exit affordance while in fullscreen too. */}
 {state.activeView !== "property" && (
  <div className="absolute top-2.5 right-2.5 z-10">
  <FullscreenToggle active={state.itemFullscreen} onToggle={() => state.setItemFullscreen(!state.itemFullscreen)} />
  </div>
 )}
 <main className="flex-1 overflow-y-auto p-6">
 {revisionBannerEl}
 {state.activeView === "property" ? propertyOverviewEl : itemEditorEl}
 </main>
 </div>

 {/* Column 4: SideRail — hidden in fullscreen; collapsible otherwise */}
 {!state.itemFullscreen && (
  state.sideRailCollapsed ? (
  <div className="w-8 flex-shrink-0 border-l border-ih-border flex flex-col items-center pt-3">
   <IconButton
   aria-label={m.editor_route_expand_photo_rail()}
   onClick={() => state.setSideRailCollapsed(false)}
   size="sm"
   title={m.editor_route_expand_photo_rail()}
   >
   <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
   </svg>
   </IconButton>
  </div>
  ) : (
  <div className="relative flex-shrink-0">
   <IconButton
   aria-label={m.editor_route_collapse_photo_rail()}
   onClick={() => state.setSideRailCollapsed(true)}
   size="sm"
   className="absolute top-3 left-1 z-10 w-6 h-6"
   title={m.editor_route_collapse_photo_rail()}
   >
   <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
   </svg>
   </IconButton>
   {sideRailEl}
  </div>
  )
 )}
 </>
 )}
 </div>

 {/* ------------------------------------------------------------ */}
 {/* Batch Action Bar — spans full editor width, shown when items are selected */}
 {/* ------------------------------------------------------------ */}
 {state.batchMode && state.selectedBatchCount > 0 && (
 <BatchActionBar
  count={state.selectedBatchCount}
  ratingLevels={state.ratingLevels.slice(0, 5)}
  getRatingColor={state.getRatingColor}
  onSelectAll={() => state.batchSelectAll()}
  onClear={() => state.setBatchSelected({})}
  onSetRating={(levelId) => {
   const sectionId = state.currentSection?.id || "";
   const selectedIds = state.currentSectionItems.filter(item => state.batchSelected[item.id]).map(item => item.id);
   const prior = capturePriorRatings(selectedIds, (id) => {
    const r = state.getResult(id, sectionId);
    return (r?.rating as string | null) ?? null;
   });
   const count = findings.batchSetRating(sectionId, state.currentSectionItems, state.batchSelected, levelId);
   if (!count) return;
   const label = state.ratingLevels.find((l) => l.id === levelId)?.label ?? levelId;
   pushToast({
    message: m.editor_route_batch_rated({ count, s: count === 1 ? '' : 's', label }),
    actionLabel: m.common_undo(),
    durationMs: 6000,
    onAction: () => {
     for (const { itemId, prior: p } of prior) {
      findings.setRating(sectionId, itemId, p);
     }
    },
   });
  }}
  onExit={() => { state.setBatchMode(false); state.setBatchSelected({}); }}
 />
 )}

 {/* ------------------------------------------------------------ */}
 {/* Footer Bar */}
 {/* ------------------------------------------------------------ */}
 <FooterBar connected={presence.connected} status={presence.status} roster={presence.roster} />

 {/* ------------------------------------------------------------ */}
 {/* Inspector Tools Dock (FAB) */}
 {/* ------------------------------------------------------------ */}
 <InspectorToolsDock
 onToggleSpeedMode={toggleSpeedMode}
 onCamera={(itemId) => {
 state.setCameraItemId(itemId || state.activeItemId || null);
 state.setCameraOpen(true);
 }}
 onPhotoStudio={() => {
 if (!state.activeItemId) return;
 const result = state.getResult(state.activeItemId);
 const photos = (result?.photos as string[]) || [];
 if (photos.length > 0) {
  openPhotoStudio({
   url: `/api/inspections/${state.inspection.id}/photo?key=${encodeURIComponent(photos[0])}`,
   key: photos[0],
   index: 1,
   total: photos.length,
  });
 } else {
  openPhotoStudio({ url: null, key: null, index: 0, total: 0 });
 }
 }}
 onToggleCheatsheet={() =>
 state.setShowCheatsheet(!state.showCheatsheet)
 }
 activeItemId={state.activeItemId || undefined}
 hidden={state.speedMode}
 />
 </div>
 );
}
