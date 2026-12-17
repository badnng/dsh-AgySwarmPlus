/**
 * Model-facing tools registered by the dsh-agyswarmplus Host plugin:
 * `swarm_start`, `swarm_post`, `swarm_read`, `swarm_update`, `swarm_stop`.
 *
 * The tools are thin validated adapters over {@link SwarmService}; all
 * authorization (lead-only start/update/stop, current-swarm membership) and
 * state handling lives in the service. Each tool returns one compact JSON
 * string so the model receives a stable, parseable record.
 */
import { defineTool } from '@deepseek-ai/dsh-tools';
import { SwarmService } from './service.ts';
/**
 * Build the seven swarm tools for one service instance.
 * Registration happens in `apply` through `ctx.effect(() => ctx.tools.register(tool))`.
 */
export declare function makeSwarmTools(service: SwarmService): ReturnType<typeof defineTool>[];
