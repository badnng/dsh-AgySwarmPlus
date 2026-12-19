import type { PostIntent, TeamOptions, TeamPreset } from './shared/protocol.ts';
export declare function shouldNotify(intent: PostIntent | undefined, channel: string, policy?: TeamOptions['communication']): boolean;
/** Only match explicit user requests. Never scan worker tasks, tool results or quoted documents. */
export declare function namedPreset(text: string, presets: TeamPreset[]): string | undefined;
