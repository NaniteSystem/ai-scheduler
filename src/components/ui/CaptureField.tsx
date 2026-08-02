import { useRef, useState } from 'react';
import { captureSpans } from '../../domain/captureHighlight';
import { parseTaskCapture } from '../../utils/taskCapture';

/**
 * K14 — a capture input that shows what the parser understood, in place.
 *
 * The highlight is a mirror of the same text drawn underneath a transparent
 * input. Everything that affects glyph positions — font, padding, letter
 * spacing — comes from the shared `className`, so the two layers cannot drift
 * apart; the mirror scrolls with the input for long lines.
 */
export function CaptureField({
  value, onChange, onKeyDown, className, placeholder, ariaLabel, autoFocus, inputRef,
}: {
  value: string;
  onChange: (value: string) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  className: string;
  placeholder?: string;
  ariaLabel?: string;
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const mirror = useRef<HTMLDivElement>(null);
  const own = useRef<HTMLInputElement>(null);
  const field = inputRef ?? own;
  const [scrollLeft, setScrollLeft] = useState(0);

  const spans = value ? captureSpans(value, parseTaskCapture(value).title) : [];

  return (
    <span className="relative flex-1 min-w-0">
      {/* aria-hidden: the input already carries the text; a screen reader
          reading it twice would be worse than no highlight at all.
          `flex items-center` because a single-line input centres its text
          vertically and a block does not — without it the highlight would sit a
          few pixels above the glyphs it belongs to. */}
      <div ref={mirror} aria-hidden="true"
        className={`${className} pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre text-transparent`}
        style={{ transform: `translateX(${-scrollLeft}px)` }}>
        {spans.map((span, i) => (
          <span key={i} className={span.entity ? 'rounded bg-[var(--primary)]/18 text-[var(--primary)]' : undefined}>
            {value.slice(span.start, span.end)}
          </span>
        ))}
      </div>
      <input
        ref={field}
        value={value}
        autoFocus={autoFocus}
        aria-label={ariaLabel}
        placeholder={placeholder}
        onChange={e => { onChange(e.target.value); setScrollLeft(e.target.scrollLeft); }}
        onScroll={e => setScrollLeft((e.target as HTMLInputElement).scrollLeft)}
        onKeyDown={onKeyDown}
        className={`${className} relative bg-transparent`}
      />
    </span>
  );
}
