/**
 * Raw dev diagnostics: only the plugin's sanitized snapshot metadata, the
 * sanitized event stream, and a copyable JSON view. No credentials, env vars,
 * absolute paths, or other sessions are ever present here; the Host strips
 * them before the snapshot reaches the browser.
 */
import { type ReactNode } from 'react';
import type { RawViewProps } from '../view-types.ts';
/** Raw diagnostics for the current swarm (dev-gated by the Host). */
export declare function RawView({ t, locale, snapshot, messages, hostDevMode, }: RawViewProps): ReactNode;
