import type { automations, inspections } from '../../lib/db/schema';

/**
 * Why a queued row of this rule must not go out, or null when it may.
 *
 * Read at send time, not only when the row is queued: switching a rule off
 * has to stop the rows it already queued too, or a delayed email still goes
 * out after the owner turned it off.
 *
 * An inspection with a Reference Number is an ISN order (the number names it,
 * see services/isn/report-link-sync.ts). ISN emails the client and the agents
 * for those, so OI sends them nothing; rules addressed to the inspector or
 * staff still run. Owner decision 2026-12-18, NCHILLC/OpenInspection#184.
 */
export function ruleHoldReason(
    rule: Pick<typeof automations.$inferSelect, 'active' | 'recipientKind'>,
    inspection: Pick<typeof inspections.$inferSelect, 'referenceNumber'>,
): string | null {
    if (!rule.active) return 'rule switched off';
    const toContacts = rule.recipientKind === 'role' || rule.recipientKind === 'all';
    if (toContacts && inspection.referenceNumber?.trim()) return 'ISN order: ISN emails clients and agents';
    return null;
}
