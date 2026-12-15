import { useState } from "react";
import { LimitationsPanel } from "../editor-shared/LimitationsPanel";
import { MobileBottomDrawer } from "~/components/MobileBottomDrawer";
import type { CustomLimitation } from "~/lib/limitations";
import { m } from "~/paraglide/messages";

export interface ItemReasonSheetProps {
  entries: ReadonlyArray<CustomLimitation>;
  required: boolean;
  label: string;
  phone: boolean;
  onAdd: (title: string) => void;
  onToggle: (id: string, included: boolean) => void;
}

export function ItemReasonSheet({
  entries,
  required,
  label,
  phone,
  onAdd,
  onToggle,
}: ItemReasonSheetProps) {
  // Closed until tapped: the sheet used to pop up by itself on Not Inspected (first real inspection, 2026-12-14).
  const [open, setOpen] = useState(false);

  const recorded = entries.some((e) => e.included !== false);
  const needsReason = required && !recorded;

  if (!required && entries.length === 0) {
    return null;
  }

  if (!phone || !needsReason) {
    const panel = <LimitationsPanel entries={entries} required={required} onAdd={onAdd} onToggle={onToggle} />;
    if (!phone) return panel;
    // On a phone the recorded limitations fold into one line the inspector opens when he needs them.
    return (
      <details data-testid="limitations-fold" className="rounded-lg border border-ih-border">
        <summary className="min-h-11 flex items-center px-3 text-[15px] font-bold text-ih-fg-2 cursor-pointer">
          {m.editor_item_tab_limitations()} ({entries.filter((e) => e.included !== false).length})
        </summary>
        <div className="px-3 pb-3">{panel}</div>
      </details>
    );
  }

  return (
    <>
      <button
        type="button"
        data-testid="item-reason-bar"
        onClick={() => setOpen(true)}
        className="fixed inset-x-0 bottom-32 z-30 min-h-12 flex items-center gap-2 border-t border-ih-watch/40 bg-ih-watch-bg px-4 text-left text-[15px] font-bold text-ih-watch-fg"
      >
        <span className="flex-1">{m.editor_ni_reason_needed()}</span>
        {m.editor_ni_reason_add()}
      </button>
      {open && (
        <MobileBottomDrawer
          open
          onClose={() => setOpen(false)}
          title={m.editor_ni_reason_title({ label })}
          heightFraction={0.6}
        >
          <div className="p-4">
            <LimitationsPanel
              entries={[]}
              required
              onAdd={(t) => {
                onAdd(t);
                setOpen(false);
              }}
              onToggle={() => {}}
            />
          </div>
        </MobileBottomDrawer>
      )}
    </>
  );
}
