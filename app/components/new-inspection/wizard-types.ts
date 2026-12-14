export interface WizardTemplate {
  id: string;
  name: string;
  itemCount?: number;
  // A retired template stays in the picker, disabled, with the reason it left:
  // one that simply vanished would read as a lost permission or a broken
  // product. `TemplateCombobox` holds both halves of that.
  retiredAt?: number | null;
  retiredReason?: "superseded" | "uninstalled" | null;
  /** State or country this template is written to, null for none. Decides which
   *  is offered FIRST, never which are available — `app/lib/template-order.ts`. */
  jurisdiction?: string | null;
}

export interface WizardService {
  id: string;
  name: string;
  price?: number | null;
}

export interface WizardTeamMember {
  id: string;
  name: string;
}

/** Agent row returned by the search-agents action intent. */
export interface AgentResult {
  id: string;
  name: string;
  email: string | null;
}

/** Client row returned by the search-clients action intent. Carries a phone the agent search has no use for. */
export interface ClientResult {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
}
