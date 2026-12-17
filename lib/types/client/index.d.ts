/**
 * Browser half of dsh-agyswarmplus.
 *
 * Registers (a) the Session panel Swarm activity + island glyph + launcher
 * row, and (b) the right-Sidebar Hive tab. Optional surfaces are mounted
 * through nested `ctx.inject` so the plugin still loads if a profile omits
 * the Session panel or right Sidebar; the host routes/tools work regardless.
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis';
/** Only the slot registry and locale service are unconditional requirements. */
export declare const inject: string[];
/** Register the Swarm client surfaces. */
export declare function apply(ctx: ClientContext): void;
