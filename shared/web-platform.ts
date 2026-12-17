/**
 * Shared browser platform modules. Seeding, bundling externals, and Vite
 * aliases consume this list so their module identities cannot drift.
 *
 * DSH 0.3.0 module-table reality:
 * - `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client` are provided
 *   by the `@deepseek-ai/dsh-client-ui-react` immediately row (React 19.3);
 *   the shell bundles no React copy, and a plugin leaves them to the table.
 * - `@deepseek-ai/cordis` is the loader runtime instance.
 * - `@deepseek-ai/dsh-client-store` stays statically linked in the shell.
 * - `@deepseek-ai/dsh-client-ui-slots`, `-ui-primitives`, and `-ui-dockkit` are
 *   dynamic plugin packages with `immediately: true` in 0.2.3+; they remain
 *   module-table ids, so a value import stays external (type-only imports are
 *   erased and never reach the loader).
 *
 * Keep this list to ids the running shell actually answers; the bundle purity
 * gate in `tsdown.client.ts` rejects any other `@deepseek-ai/*` value import.
 * @module dsh-ocgo-usage/web-platform
 */

/** The module specifiers the shell shares into the frozen module table. */
export const PLATFORM_MODULES = [
  'react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
] as const

/** One platform module specifier (a seed-table key). */
export type PlatformModule = (typeof PLATFORM_MODULES)[number]
