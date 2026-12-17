/**
 * Safe message body renderer: React text nodes only, no HTML injection.
 * Supports inline code, bold, mentions, and `#seq` citations; links stay text.
 */
import type { ReactNode } from 'react'
import css from './RichText.module.css'

export interface RichTextProps {
  readonly text: string
  readonly memberNames: readonly string[]
  readonly onJumpSeq?: (seq: number) => void
  /** Optional search term to highlight inside plain text segments. */
  readonly highlight?: string
}

const INLINE_RE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|(?:^|[^\p{L}\p{N}_-])@[\p{L}\p{N}_-]+|#\d+)/gu

function renderInline(text: string, props: RichTextProps, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  // Build a list of mention/citation ranges, then parse markdown only outside.
  // Mentions are matched on the raw line so their offsets stay aligned with
  // the source; markdown parsing never sees a mention's `@` characters.
  const knownNames = new Set(props.memberNames.map(name => name.toLowerCase()))
  const ranges: { start: number; end: number; node: ReactNode }[] = []
  let searchFrom = 0
  // Walk mentions at their exact source positions by re-running a simple regex
  // mirroring tokenizeMentions; this keeps offsets aligned with the raw text.
  const mentionRe = /(^|[^\p{L}\p{N}_-])@([\p{L}\p{N}_-]+)/gu
  for (let match = mentionRe.exec(text); match !== null; match = mentionRe.exec(text)) {
    const prefix = match[1] ?? ''
    const raw = match[2] ?? ''
    const start = match.index + prefix.length
    const end = start + 1 + raw.length
    if (start < searchFrom) continue
    const name = raw.toLowerCase()
    const known = name === 'all' || knownNames.has(name)
    ranges.push({
      start,
      end,
      node: (
        <span
          key={`${keyPrefix}-ment-${start}`}
          className={name === 'all' ? `${css.mention} ${css.broadcast}` : (known ? css.mention : `${css.mention} ${css.unknownMention}`)}
        >
          {text.slice(start, end)}
        </span>
      ),
    })
    searchFrom = end
  }
  // Citations (#123) outside mentions.
  const citationRe = /#(\d+)/gu
  for (let match = citationRe.exec(text); match !== null; match = citationRe.exec(text)) {
    const start = match.index
    const end = start + match[0].length
    if (ranges.some(range => start < range.end && end > range.start)) continue
    const seq = Number(match[1])
    ranges.push({
      start,
      end,
      node: props.onJumpSeq === undefined
        ? <span key={`${keyPrefix}-cite-${start}`} className={css.citation}>{match[0]}</span>
        : (
          <button
            key={`${keyPrefix}-cite-${start}`}
            type="button"
            className={`${css.citation} ${css.citationButton}`}
            onClick={() => { props.onJumpSeq?.(seq) }}
            aria-label={`#${seq}`}
          >
            {match[0]}
          </button>
        ),
    })
  }
  ranges.sort((a, b) => a.start - b.start)
  let cursor = 0
  for (const range of ranges) {
    if (range.start < cursor) continue
    if (range.start > cursor) {
      const chunk = text.slice(cursor, range.start)
      nodes.push(...renderMarkdownPlain(chunk, props, `${keyPrefix}-t${cursor}`))
    }
    nodes.push(range.node)
    cursor = range.end
  }
  if (cursor < text.length) nodes.push(...renderMarkdownPlain(text.slice(cursor), props, `${keyPrefix}-t${cursor}`))
  return nodes
}

/** Parse inline code and bold in a mention-free substring. */
function renderMarkdownPlain(text: string, props: RichTextProps, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let cursor = 0
  const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/gu
  for (let match = re.exec(text); match !== null; match = re.exec(text)) {
    if (match.index > cursor) nodes.push(...renderTextNodes(text.slice(cursor, match.index), props, `${keyPrefix}-p${cursor}`))
    const token = match[0]
    if (token.startsWith('`')) {
      nodes.push(<code key={`${keyPrefix}-code-${match.index}`} className={css.code}>{token.slice(1, -1)}</code>)
    } else {
      nodes.push(<strong key={`${keyPrefix}-strong-${match.index}`}>{renderTextNodes(token.slice(2, -2), props, `${keyPrefix}-b${match.index}`)}</strong>)
    }
    cursor = match.index + token.length
  }
  if (cursor < text.length) nodes.push(...renderTextNodes(text.slice(cursor), props, `${keyPrefix}-p${cursor}`))
  return nodes
}

function renderTextNodes(text: string, props: RichTextProps, keyPrefix: string): ReactNode[] {
  if (text.length === 0) return []
  if (props.highlight === undefined || props.highlight.trim() === '') return [text]
  const lower = text.toLocaleLowerCase()
  const needle = props.highlight.trim().toLocaleLowerCase()
  if (!lower.includes(needle)) return [text]
  const nodes: ReactNode[] = []
  let cursor = 0
  let index = lower.indexOf(needle)
  let key = 0
  while (index !== -1) {
    if (index > cursor) nodes.push(text.slice(cursor, index))
    nodes.push(<mark key={`${keyPrefix}-mark-${key++}`} className={css.mark}>{text.slice(index, index + needle.length)}</mark>)
    cursor = index + needle.length
    index = lower.indexOf(needle, cursor)
  }
  if (cursor < text.length) nodes.push(text.slice(cursor))
  return nodes
}

/**
 * Render a message body with fenced code blocks, simple paragraphs, and inline
 * formatting. Every string is rendered as React text; raw HTML is never parsed.
 */
export function RichText({ text, memberNames, onJumpSeq, highlight }: RichTextProps): ReactNode {
  const props: RichTextProps = { text, memberNames, ...onJumpSeq === undefined ? {} : { onJumpSeq }, ...highlight === undefined ? {} : { highlight } }
  const blocks: ReactNode[] = []
  const fence = /```[^\n]*\n?([\s\S]*?)```/gu
  let cursor = 0
  let key = 0
  for (let match = fence.exec(text); match !== null; match = fence.exec(text)) {
    if (match.index > cursor) {
      blocks.push(...renderParagraphs(text.slice(cursor, match.index), props, `b${key++}`))
    }
    blocks.push(
      <pre key={`code-${key++}`} className={css.codeBlock}>
        <code>{match[1] ?? ''}</code>
      </pre>,
    )
    cursor = match.index + match[0].length
  }
  if (cursor < text.length) blocks.push(...renderParagraphs(text.slice(cursor), props, `b${key++}`))
  if (blocks.length === 0) return <span className={css.body} />
  return <div className={css.body}>{blocks}</div>
}

function renderParagraphs(text: string, props: RichTextProps, keyPrefix: string): ReactNode[] {
  const lines = text.replace(/^\n+|\n+$/gu, '').split('\n')
  const nodes: ReactNode[] = []
  let paragraph: string[] = []
  const flush = (): void => {
    if (paragraph.length === 0) return
    const joined = paragraph.join('\n')
    nodes.push(
      <p key={`${keyPrefix}-p${nodes.length}`} className={css.paragraph}>
        {joined.split('\n').map((line, index) => (
          // eslint-disable-next-line react/no-array-index-key -- stable within a rendered message
          <span key={index}>{index > 0 && <br />}{renderInline(line, props, `${keyPrefix}-${nodes.length}-${index}`)}</span>
        ))}
      </p>,
    )
    paragraph = []
  }
  for (const line of lines) {
    if (line.trim() === '') flush()
    else paragraph.push(line)
  }
  flush()
  return nodes
}
