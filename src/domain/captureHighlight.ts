/**
 * K14 — which words in a quick-capture line the parser actually claimed.
 *
 * Rather than restating the capture grammar (dates alone run to a few hundred
 * lines of patterns in three languages), this works by subtraction: whatever
 * survives into the parsed title is ordinary text, and whatever the parser
 * removed along the way was an entity. One rule, and it cannot drift out of step
 * with a grammar it does not contain.
 */

export interface CaptureSpan {
  start: number;
  end: number;
  /** True when the parser consumed this word into a date, tag, priority… */
  entity: boolean;
}

interface Token { text: string; start: number; end: number }

const tokenize = (value: string): Token[] => {
  const tokens: Token[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) tokens.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  return tokens;
};

/**
 * Spans covering `input`, merged so adjacent words of the same kind form one
 * highlight rather than a row of separate boxes.
 *
 * `title` is what the parser made of the same input. When it kept everything —
 * or gave the whole line back because nothing else was left — nothing is marked.
 */
export function captureSpans(input: string, title: string): CaptureSpan[] {
  const inputTokens = tokenize(input);
  if (!inputTokens.length) return [];
  const titleTokens = tokenize(title).map(t => t.text);
  if (titleTokens.length >= inputTokens.length) return [{ start: 0, end: input.length, entity: false }];

  const spans: CaptureSpan[] = [];
  let next = 0;
  for (const token of inputTokens) {
    // Title words appear in the same order they were typed, so a match here can
    // only be the same word — punctuation and repeats included.
    const isTitle = next < titleTokens.length && titleTokens[next] === token.text;
    if (isTitle) next++;
    const last = spans[spans.length - 1];
    // Spans stay edge to edge and cover the gaps as well: the UI mirrors this
    // text under a transparent input, and a dropped space would shift every
    // character after it out of alignment.
    if (last && last.entity === !isTitle) { last.end = token.end; continue; }
    // Whitespace stays with the word before it, so a highlight starts on a
    // letter rather than on the gap in front of it.
    if (last) last.end = token.start;
    spans.push({ start: last ? token.start : 0, end: token.end, entity: !isTitle });
  }
  const last = spans[spans.length - 1];
  if (last && last.end < input.length) last.end = input.length;
  return spans;
}
