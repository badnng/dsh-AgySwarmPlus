/**
 * Graph view: who mentions whom.
 *
 * Pill nodes (ellipse up to 16 nodes, wrapped rows above that) are overlaid as
 * real HTML buttons on top of an SVG edge layer. Edge counts, @all badges,
 * unaddressed rings and replay prefixes come from the pure shared graph math;
 * this view only lays out, draws, and steps through that state. A loaded
 * message window can be widened to the complete graph via `fetchGraph`, and
 * late snapshot messages are appended onto a loaded full graph by sequence.
 */
import { type ReactNode } from 'react';
import type { GraphViewProps } from '../view-types.ts';
/** Mention-weight graph with replay, full-history loading, and live updates. */
export declare function GraphView({ members, messages, head, windowStart, sessionId, t, focusMember, onSelectMember, onJumpSeq, fetchGraph, }: GraphViewProps): ReactNode;
