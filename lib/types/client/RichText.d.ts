/**
 * Safe message body renderer: React text nodes only, no HTML injection.
 * Supports inline code, bold, mentions, and `#seq` citations; links stay text.
 */
import type { ReactNode } from 'react';
export interface RichTextProps {
    readonly text: string;
    readonly memberNames: readonly string[];
    readonly onJumpSeq?: (seq: number) => void;
    /** Optional search term to highlight inside plain text segments. */
    readonly highlight?: string;
}
/**
 * Render a message body with fenced code blocks, simple paragraphs, and inline
 * formatting. Every string is rendered as React text; raw HTML is never parsed.
 */
export declare function RichText({ text, memberNames, onJumpSeq, highlight }: RichTextProps): ReactNode;
