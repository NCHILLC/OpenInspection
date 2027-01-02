/**
 * The React key ItemEditor must be rendered with. Its local state (a custom-defect draft, the open tab,
 * photo selection, defect search) belongs to ONE item: rendered unkeyed, moving to the next item kept it,
 * and a draft or bulk photo action then landed on that item (#163). A new key starts the next item clean.
 */
export function itemEditorKey(sectionId: string | undefined, itemId: string | undefined): string {
    return `${sectionId ?? ""}:${itemId ?? ""}`;
}
