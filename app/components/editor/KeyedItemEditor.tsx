import type { ComponentProps } from "react";
import { ItemEditor } from "./ItemEditor";

/**
 * How a screen renders ItemEditor. Its local state (a custom-defect draft, the open tab, photo selection,
 * defect search) belongs to ONE item: rendered unkeyed, moving to the next item kept it, and a draft or
 * bulk photo action then landed on that item (#163). The key starts each item clean.
 */
export function KeyedItemEditor({ sectionId, ...props }: ComponentProps<typeof ItemEditor> & { sectionId: string | undefined }) {
    return <ItemEditor key={`${sectionId ?? ""}:${props.item?.id ?? ""}`} {...props} />;
}
