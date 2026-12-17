/**
 * Per-role model settings.
 *
 * Each Swarm role either inherits the lead's current session model or names
 * one route from DSH's own live catalog (`modelController`). The plugin keeps
 * no provider/model list of its own: providers come from `catalog.groups` and
 * the `inherited` route in the Host response. Changes are validated by the
 * Host against the same catalog and only affect the next `swarm_start`.
 */
import { type ReactNode } from 'react';
import type { SwarmSessionStore } from './data-source.ts';
import type { SwarmT } from './locales.ts';
export interface SettingsViewProps {
    readonly sessionId: string;
    readonly store: SwarmSessionStore;
    readonly t: SwarmT;
    readonly locale: string;
}
/** Settings tab body: DSH catalog-backed per-role model selection. */
export declare function SettingsView({ sessionId, store, t, locale, }: SettingsViewProps): ReactNode;
