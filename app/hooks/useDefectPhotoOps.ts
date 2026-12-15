import { useState, useCallback } from "react";
import type * as Y from "yjs";
import { resolvePhotoDisplayKey } from "~/components/media-studio/photo-display-key";
import type { MediaAction } from "~/components/media-studio/MediaViewer";
import type { GalleryPhoto } from "~/lib/inspection-media";
import { findingKey } from "~/hooks/findings/shared";
import type { PhotoCrop } from "~/components/media-studio/PhotoCropper";
import type { useInspectionState } from "~/hooks/useInspection";
import type { useFindings } from "~/hooks/useFindings";
import { removeDefectPhoto, revertDefectPhoto } from "~/lib/collab/defect-photo-binding";
import { queueDerivative } from "~/lib/collab/queue-derivative";
import type { PhotoEntry } from "../../server/lib/collab/results-doc.types";
import { deletePendingMedia } from "~/lib/collab/media-pending-store";
import { removePendingPhotoEntry } from "~/lib/collab/photo-destination";

export type DefectPhotoTarget = { kind: "canned" | "custom"; id: string };

/**
 * View + annotate + crop for photos pinned to a defect row — the counterpart
 * to usePhotoOps's item-photo viewer, for `tabs.defects[].photos` /
 * `customComments.defects[].photos` instead of the item's own `photos[]`.
 *
 * A separate hook (not folded into usePhotoOps, which is at its file-size
 * cap) because a defect photo's storage location genuinely differs from an
 * item photo's — every mutation here resolves into the targeted defect's own
 * sub-array via defect-photo-binding.ts. MediaViewer / PhotoCropper /
 * PhotoAnnotator are REUSED as-is; only the save/mutate plumbing is new.
 *
 * Crop/annotate upload through the media queue (mirrors item photos under
 * collab), and are no-ops without a live `collabDoc`. The recrop-clobbers-annotation
 * confirm reuses the SAME `setRecropWarn` state/modal item photos already
 * use — it is generic (no item-vs-defect coupling).
 */
export function useDefectPhotoOps(ctx: {
  state: ReturnType<typeof useInspectionState>;
  findings: ReturnType<typeof useFindings>;
  collabDoc: Y.Doc | null;
  activeUnitId: string | null;
  pendingPhotoUrl?: (id: string) => string | undefined;
  setRecropWarn: (v: { run: () => void } | null) => void;
  drain: () => void;
}) {
  const { state, findings, collabDoc, activeUnitId, setRecropWarn, pendingPhotoUrl, drain } = ctx;

  const [viewer, setViewer] = useState<{ itemId: string; target: DefectPhotoTarget; index: number | null }>({
    itemId: "", target: { kind: "canned", id: "" }, index: null,
  });
  const [cropTarget, setCropTarget] = useState<{
    itemId: string; target: DefectPhotoTarget; photoIndex: number; sourceUrl: string; sectionId?: string; hasAnnotation: boolean;
  } | null>(null);
  const [studio, setStudio] = useState<{
    itemId: string; target: DefectPhotoTarget; photoIndex: number; url: string; sectionId?: string; name?: string;
  } | null>(null);

  const getDefectPhotos = useCallback(
    (itemId: string, target: DefectPhotoTarget): PhotoEntry[] => {
      const r = findings.getResult(itemId, state.sectionIdForItem(itemId) ?? undefined);
      if (target.kind === "canned") {
        const rows = ((r.tabs as { defects?: Array<{ cannedId: string; photos?: PhotoEntry[] }> } | undefined)?.defects) ?? [];
        return rows.find((d) => d.cannedId === target.id)?.photos ?? [];
      }
      const rows = ((r.customComments as { defects?: Array<{ id: string; photos?: PhotoEntry[] }> } | undefined)?.defects) ?? [];
      return rows.find((d) => d.id === target.id)?.photos ?? [];
    },
    [findings, state.sectionIdForItem],
  );

  /** Map the viewed defect's photos[] → GalleryPhoto[] for MediaViewer. */
  const galleryPhotos = useCallback(
    (itemId: string, target: DefectPhotoTarget): GalleryPhoto[] =>
      getDefectPhotos(itemId, target).map((p, i) => {
        const dk = resolvePhotoDisplayKey(p);
        const local = p.pendingId ? pendingPhotoUrl?.(p.pendingId) : undefined;
        return {
          key: dk || p.pendingId || "",
          url: local || (dk ? `/api/inspections/${state.inspection.id}/photo?key=${encodeURIComponent(dk)}` : ""),
          pendingPlaceholder: !!p.pendingId && !local && !dk,
          label: "",
          itemId,
          photoIndex: i,
          annotated: !!p.annotatedKey,
          originalKey: p.key,
          croppedKey: p.croppedKey,
          // Read by the camera's edit badge: nothing to annotate until the
          // drain has swapped the real key in.
          pending: !!p.pendingId,
        };
      }),
    [getDefectPhotos, state.inspection.id, pendingPhotoUrl],
  );

  const onOpenDefectPhoto = useCallback((itemId: string, target: DefectPhotoTarget, index: number) => {
    setViewer({ itemId, target, index });
  }, []);

  /** Resolve the composite finding key the viewed item's defect lives under. */
  const resolveFindingKey = useCallback(
    (itemId: string, sectionId?: string): string | null => {
      const sid = sectionId ?? state.sectionIdForItem(itemId);
      return sid ? findingKey(activeUnitId, sid, itemId) : null;
    },
    [state.sectionIdForItem, activeUnitId],
  );

  /** Route the MediaViewer toolbar for a defect photo. Cover/caption/rotate
   *  are not wired for defect photos (same TODO status as item photos). */
  const onAction = useCallback(
    (action: MediaAction, photo: GalleryPhoto) => {
      const { itemId, target } = viewer;
      const idx = photo.photoIndex;
      if (idx == null) return;
      const sectionId = state.currentSection?.id;
      if (action === "annotate") {
        const baseKey = photo.croppedKey || photo.originalKey || photo.key;
        setStudio({
          itemId, target, photoIndex: idx, sectionId,
          url: `/api/inspections/${state.inspection.id}/photo?key=${encodeURIComponent(baseKey)}`,
        });
        return;
      }
      if (action === "crop") {
        const originalKey = photo.originalKey || photo.key;
        setCropTarget({
          itemId, target, photoIndex: idx, sectionId, hasAnnotation: !!photo.annotated,
          sourceUrl: `/api/inspections/${state.inspection.id}/photo?key=${encodeURIComponent(originalKey)}`,
        });
        return;
      }
      const fk = resolveFindingKey(itemId, sectionId);
      if (!collabDoc || !fk) return;
      // Still uploading or refused: no key yet, so the gallery key IS the pending id.
      if (action === "delete" && photo.pending && !photo.originalKey) {
        removePendingPhotoEntry(collabDoc, photo.key);
        void deletePendingMedia(photo.key);
        return;
      }
      const key = photo.originalKey || photo.key;
      if (action === "revert") revertDefectPhoto(collabDoc, fk, target, key);
      if (action === "delete") removeDefectPhoto(collabDoc, fk, target, key);
    },
    [viewer, state.inspection.id, state.currentSection, collabDoc, resolveFindingKey],
  );

  /** Bake + persist a cropped defect photo derivative. */
  const performCropSave = useCallback(
    (blob: Blob, crop: PhotoCrop) => {
      const t = cropTarget;
      if (!t || !collabDoc) return;
      const { itemId, target, photoIndex, sectionId } = t;
      const fk = resolveFindingKey(itemId, sectionId);
      if (!fk) return;
      const photoKey = getDefectPhotos(itemId, target)[photoIndex]?.key;
      if (!photoKey) return;
      const cropTransform = { aspect: crop.aspect, orientation: crop.orientation, ...crop.pixels };
      void queueDerivative(collabDoc, {
        inspectionId: String(state.inspection.id), findingKey: fk, defectTarget: target, kind: "crop", blob, photoKey, crop: cropTransform,
      }, () => findings.whenReady(drain));
    },
    [cropTarget, collabDoc, state.inspection.id, resolveFindingKey, getDefectPhotos, findings.whenReady, drain],
  );

  const saveCrop = useCallback(
    (blob: Blob, crop: PhotoCrop) => {
      const t = cropTarget;
      setCropTarget(null);
      if (!t) return;
      if (t.hasAnnotation) setRecropWarn({ run: () => performCropSave(blob, crop) });
      else performCropSave(blob, crop);
    },
    [cropTarget, setRecropWarn, performCropSave],
  );

  /** Bake + persist an annotated defect photo derivative. */
  const saveAnnotation = useCallback(
    ({ blob, nodesJson }: { blob: Blob; nodesJson: string }) => {
      const t = studio;
      setStudio(null);
      if (!t || !collabDoc) return;
      const { itemId, target, photoIndex, sectionId } = t;
      const fk = resolveFindingKey(itemId, sectionId);
      if (!fk) return;
      const photoKey = getDefectPhotos(itemId, target)[photoIndex]?.key;
      if (!photoKey) return;
      void queueDerivative(collabDoc, {
        inspectionId: String(state.inspection.id), findingKey: fk, defectTarget: target, kind: "annotate", blob, photoKey, nodesJson,
      }, () => findings.whenReady(drain));
    },
    [studio, collabDoc, state.inspection.id, resolveFindingKey, getDefectPhotos, setStudio, findings.whenReady, drain],
  );

  return {
    viewer, setViewer, onOpenDefectPhoto, galleryPhotos, onAction,
    cropTarget, setCropTarget, saveCrop,
    studio, setStudio, saveAnnotation,
  };
}
