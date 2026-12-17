/**
 * Pixel bee artwork, drawn independently for dsh-agyswarmplus from a 22×18 integer
 * grid. The palette is derived from a stable hash of the member name so the
 * same worker reads as the same bee in Board, Members, Overview, and Graph.
 *
 * Reduced motion stops on the first frame. Canvas pixels are painted directly
 * and rendered with `image-rendering: pixelated`, so scaling stays crisp.
 */
import { type CSSProperties, type ReactNode } from 'react';
/** Mutable state of one bee, mapped from a member status. */
export type BeeMood = 'working' | 'waiting' | 'done' | 'failed' | 'stopped' | 'coordinator';
/** Stable hue for a member name; the coordinator is always warm gold. */
export declare function beeHue(name: string): number;
/** Mid-tone display color for a member name. */
export declare function beeColor(name: string): string;
export interface BeeProps {
    readonly name: string;
    readonly mood?: BeeMood;
    /** Rendered CSS width in px; the drawing is a 22×18 pixel grid. */
    readonly width?: number;
    /** Rendered CSS height in px. */
    readonly height?: number;
    readonly label?: string;
    readonly className?: string;
}
/** Two-frame pixel bee avatar. */
export declare function Bee({ name, mood, width, height, label, className }: BeeProps): ReactNode;
/** Bee mood derived from a member status. */
export declare function moodOf(status: string, isCoordinator?: boolean): BeeMood;
declare const TILE_SIZES: {
    readonly sm: {
        readonly tile: 44;
        readonly width: 32;
        readonly height: 26;
    };
    readonly md: {
        readonly tile: 50;
        readonly width: 44;
        readonly height: 36;
    };
    readonly lg: {
        readonly tile: 72;
        readonly width: 66;
        readonly height: 54;
    };
};
export interface BeeTileProps {
    readonly name: string;
    readonly mood?: BeeMood;
    readonly size?: keyof typeof TILE_SIZES;
    readonly showStatus?: boolean;
    readonly status?: string;
    readonly className?: string;
    readonly title?: string;
}
/** Tinted square tile behind one bee. */
export declare function BeeTile({ name, mood, size, showStatus, status, className, title }: BeeTileProps): ReactNode;
/** Inline style helper for name-colored accents (e.g. member chips or graph dots). */
export declare function beeColorStyle(name: string): CSSProperties;
export {};
