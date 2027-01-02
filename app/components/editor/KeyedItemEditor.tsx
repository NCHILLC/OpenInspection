import type { ComponentProps } from "react";
import { ItemEditor } from "./ItemEditor";

/**
 * How a screen renders ItemEditor. Its local state (a custom-defect draft, the open tab, photo selection,
 * defect search) belongs to ONE item: rendered unkeyed, moving to the next item kept it, and a draft or
 * bulk photo action then landed on that item (#163). The key starts each item clean. A multi-unit
 * inspection shows the same section and item ids in every unit, so the unit is part of the key (#267).
 */
export function KeyedItemEditor({
    sectionId,
    unitId,
    ...props
}: ComponentProps<typeof ItemEditor> & { sectionId: string | undefined; unitId?: string | null }) {
    return <ItemEditor key={`${unitId ?? ""}:${sectionId ?? ""}:${props.item?.id ?? ""}`} {...props} />;
}
