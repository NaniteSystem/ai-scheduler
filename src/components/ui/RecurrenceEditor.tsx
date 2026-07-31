import { format } from 'date-fns';
import type { Locale } from 'date-fns';
import { useT, useDateLocale, useLang } from '../../i18n';
import type { RecurrenceFreq, RecurrenceRule } from '../../types';
import { describeRule, normalizeRule, occurrences, parseKey } from '../../domain/recurrenceRule';
import { SelectMenu } from './SelectMenu';
import { formatFullDate } from '../../utils/formats';

type Tr = (key: string, vars?: Record<string, string | number>) => string;

/** 2026-07-26 is a Sunday, so `+ day` maps 0..6 straight onto getDay(). */
const weekdayName = (day: number, locale: Locale, width: 'EEEEEE' | 'EEEE' = 'EEEEEE') =>
  format(new Date(2026, 6, 26 + day), width, { locale });

/** Weekday order for the picker, honouring the user's first-day-of-week. */
const weekOrder = (weekStartsOn: 0 | 1) =>
  weekStartsOn === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];

/**
 * "Every Tue and Thu, until 31 Dec" (D16).
 *
 * `describeRule` returns keys and raw weekday indexes; turning those into a
 * sentence needs the active language, so the joining happens here rather than
 * in the domain layer.
 */
export function formatRule(rule: RecurrenceRule, t: Tr, locale: Locale): string {
  const parts = describeRule(rule);
  const vars: Record<string, string | number> = { ...parts.vars };

  if (parts.weekdays?.length) {
    // Short names deliberately: a full-name list forces a grammatical case the
    // dictionary can't inflect ("Каждые понедельник, вторник…" is wrong Russian).
    const names = parts.weekdays.map(day => weekdayName(day, locale));
    vars.days = names.length > 1
      ? `${names.slice(0, -1).join(', ')} ${t('rrule.and')} ${names[names.length - 1]}`
      : names[0];
  }
  if (vars.ordinal !== undefined && Number(vars.ordinal) > 0) {
    vars.ordinal = t(`rrule.ord${vars.ordinal}`);
  }

  let text = t(parts.key, vars);
  if (parts.untilDate) {
    text = t('rrule.untilSuffix', { rule: text, date: formatFullDate(parseKey(parts.untilDate), locale) });
  } else if (parts.count) {
    text = t('rrule.countSuffix', { rule: text, n: parts.count });
  }
  if (rule.fromCompletion) text = t('rrule.fromCompletionSuffix', { rule: text });
  return text;
}

/** Read-only one-line summary, for task cards and session rows. */
export function RecurrenceSummary({ rule, className }: { rule: RecurrenceRule; className?: string }) {
  const t = useT();
  const locale = useDateLocale();
  return <span className={className}>{formatRule(rule, t, locale)}</span>;
}

interface Props {
  /** null = does not repeat. */
  value: RecurrenceRule | null;
  onChange: (rule: RecurrenceRule | null) => void;
  /** Date the series is measured from — drives the preview and weekly alignment. */
  anchorDate: string;
  weekStartsOn?: 0 | 1;
}

export function RecurrenceEditor({ value, onChange, anchorDate, weekStartsOn = 1 }: Props) {
  const t = useT();
  const locale = useDateLocale();
  const lang = useLang();
  const rule = value;

  const patch = (next: Partial<RecurrenceRule>) => {
    if (!rule) return;
    onChange(normalizeRule({ ...rule, ...next }));
  };

  const setFreq = (freq: RecurrenceFreq) => {
    if (!rule) return;
    // Weekday sets and monthly ordinals mean nothing outside their own frequency;
    // carrying them across would silently resurrect a rule the user abandoned.
    const cleaned: RecurrenceRule = { freq, interval: rule.interval, until: rule.until, count: rule.count };
    if (rule.fromCompletion) cleaned.fromCompletion = true;
    if (rule.skipWeekends) cleaned.skipWeekends = true;
    if (freq === 'monthly') cleaned.monthlyMode = 'monthday';
    onChange(normalizeRule(cleaned));
  };

  const toggleWeekday = (day: number) => {
    if (!rule) return;
    const current = new Set(rule.byWeekday ?? []);
    if (current.has(day)) current.delete(day); else current.add(day);
    // An empty set is not a valid weekly rule — it would produce no dates at all.
    patch({ byWeekday: current.size ? [...current] : undefined });
  };

  const endsMode: 'never' | 'on' | 'after' = rule?.until ? 'on' : rule?.count ? 'after' : 'never';
  const setEndsMode = (mode: 'never' | 'on' | 'after') => {
    if (!rule) return;
    if (mode === 'never') { const { until, count, ...rest } = rule; onChange(normalizeRule(rest)); return; }
    if (mode === 'on') {
      const { count, ...rest } = rule;
      const fallback = occurrences(rule, anchorDate, 12).at(-1) ?? anchorDate;
      onChange(normalizeRule({ ...rest, until: rule.until ?? fallback }));
      return;
    }
    const { until, ...rest } = rule;
    onChange(normalizeRule({ ...rest, count: rule.count ?? 10 }));
  };

  const intervalUnitKey = rule
    ? { daily: 'rec.intervalDays', weekly: 'rec.intervalWeeks', monthly: 'rec.intervalMonths', yearly: 'rec.intervalYears' }[rule.freq]
    : 'rec.intervalDays';

  const preview = rule ? occurrences(rule, anchorDate, 5) : [];

  const label = (text: string) => (
    <label className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{text}</label>
  );
  const field = 'w-full h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[12px] text-[var(--text)] px-2';

  return (
    <div className="space-y-3">
      <div>
        {label(t('rec.title'))}
        <SelectMenu
          value={rule ? rule.freq : ''}
          onChange={(v) => v ? setFreq(v as RecurrenceFreq) : onChange(null)}
          ariaLabel={t('rec.title')}
          options={[
            { value: '', label: t('rec.none') },
            { value: 'daily', label: t('rec.freqDaily') },
            { value: 'weekly', label: t('rec.freqWeekly') },
            { value: 'monthly', label: t('rec.freqMonthly') },
            { value: 'yearly', label: t('rec.freqYearly') },
          ]}
        />
      </div>

      {rule && (
        <>
          {/* D16: what the current settings actually mean, in one sentence. */}
          <div className="rounded-lg bg-[var(--primary)]/8 border border-[var(--primary)]/20 px-3 py-2 text-[12px] text-[var(--text)]">
            {formatRule(rule, t, locale)}
          </div>

          {/* D6: arbitrary interval */}
          <div className="flex items-end gap-2">
            <div className="flex-1">
              {label(t('rec.interval'))}
              <input type="number" min={1} max={999} value={rule.interval}
                onChange={e => patch({ interval: Number(e.target.value) || 1 })}
                aria-label={t('rec.interval')} className={field} />
            </div>
            <span className="text-[12px] text-[var(--text-dim)] pb-2.5">{t(intervalUnitKey)}</span>
          </div>

          {/* D2: weekday selection */}
          {rule.freq === 'weekly' && (
            <div>
              {label(t('rec.weekdays'))}
              <div className="flex gap-1">
                {weekOrder(weekStartsOn).map(day => {
                  const on = rule.byWeekday?.includes(day) ?? false;
                  return (
                    <button key={day} type="button" onClick={() => toggleWeekday(day)}
                      role="checkbox" aria-checked={on} aria-label={weekdayName(day, locale, 'EEEE')}
                      className={`hity flex-1 h-9 rounded-lg text-[11px] font-bold border transition-colors ${on
                        ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                        : 'bg-[var(--surface-2)] text-[var(--text-dim)] border-[var(--border)]'}`}>
                      {weekdayName(day, locale)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* D3 / D4: by day-of-month or by nth weekday */}
          {rule.freq === 'monthly' && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                {label(t('rec.monthlyMode'))}
                <SelectMenu value={rule.monthlyMode ?? 'monthday'}
                  onChange={(v) => patch({
                    monthlyMode: v as 'monthday' | 'weekday',
                    ...(v === 'weekday' && !rule.byWeekday?.length
                      ? { byWeekday: [parseKey(anchorDate).getDay()], weekdayOrdinal: rule.weekdayOrdinal ?? 1 }
                      : {}),
                  })}
                  ariaLabel={t('rec.monthlyMode')}
                  options={[
                    { value: 'monthday', label: t('rec.monthlyByDate') },
                    { value: 'weekday', label: t('rec.monthlyByWeekday') },
                  ]} />
              </div>
              {rule.monthlyMode === 'weekday' && (
                <>
                  <div>
                    {label(t('rec.ordinal'))}
                    <SelectMenu value={String(rule.weekdayOrdinal ?? 1)}
                      onChange={(v) => patch({ weekdayOrdinal: Number(v) })}
                      ariaLabel={t('rec.ordinal')}
                      options={[
                        { value: '1', label: t('rrule.ord1') },
                        { value: '2', label: t('rrule.ord2') },
                        { value: '3', label: t('rrule.ord3') },
                        { value: '4', label: t('rrule.ord4') },
                        { value: '-1', label: t('rec.ordLast') },
                      ]} />
                  </div>
                  <div className="col-span-2">
                    {label(t('rec.weekdays'))}
                    <div className="flex gap-1">
                      {weekOrder(weekStartsOn).map(day => {
                        const on = (rule.byWeekday?.[0] ?? parseKey(anchorDate).getDay()) === day;
                        return (
                          <button key={day} type="button" onClick={() => patch({ byWeekday: [day] })}
                            role="radio" aria-checked={on} aria-label={weekdayName(day, locale, 'EEEE')}
                            className={`hity flex-1 h-9 rounded-lg text-[11px] font-bold border transition-colors ${on
                              ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                              : 'bg-[var(--surface-2)] text-[var(--text-dim)] border-[var(--border)]'}`}>
                            {weekdayName(day, locale)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* D9 / D10: how the series ends */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              {label(t('rec.ends'))}
              <SelectMenu value={endsMode} onChange={(v) => setEndsMode(v as 'never' | 'on' | 'after')}
                ariaLabel={t('rec.ends')}
                options={[
                  { value: 'never', label: t('rec.endsNever') },
                  { value: 'on', label: t('rec.endsOn') },
                  { value: 'after', label: t('rec.endsAfter') },
                ]} />
            </div>
            {endsMode === 'on' && (
              <div>
                {label(t('rec.endDate'))}
                <input type="date" value={rule.until ?? ''} min={anchorDate}
                  onChange={e => patch({ until: e.target.value || undefined })}
                  aria-label={t('rec.endDate')} className={field} />
              </div>
            )}
            {endsMode === 'after' && (
              <div>
                {label(t('rec.occurrences'))}
                <input type="number" min={1} max={999} value={rule.count ?? 10}
                  onChange={e => patch({ count: Math.max(1, Number(e.target.value) || 1) })}
                  aria-label={t('rec.occurrences')} className={field} />
              </div>
            )}
          </div>

          {/* D8 / D15 */}
          <div className="space-y-2">
            {([
              { id: 'fromCompletion', on: !!rule.fromCompletion, l: t('rec.fromCompletion'), sub: t('rec.fromCompletionHint') },
              { id: 'skipWeekends', on: !!rule.skipWeekends, l: t('rec.skipWeekends'), sub: t('rec.skipWeekendsHint') },
            ] as const).map(row => (
              <button key={row.id} type="button" role="switch" aria-checked={row.on}
                onClick={() => patch({ [row.id]: !row.on } as Partial<RecurrenceRule>)}
                className="w-full flex items-start gap-2.5 text-left">
                <span className={`mt-0.5 w-9 h-5 rounded-full p-0.5 shrink-0 transition-colors ${row.on ? 'bg-[var(--primary)]' : 'bg-[var(--surface-2)] border border-[var(--border)]'}`}>
                  <span aria-hidden="true" className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${row.on ? 'translate-x-4' : ''}`} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[12px] text-[var(--text)] font-medium">{row.l}</span>
                  <span className="block text-[10.5px] text-[var(--text-dim)] leading-snug">{row.sub}</span>
                </span>
              </button>
            ))}
          </div>

          {/* D14: prove the rule does what the user meant before they save it. */}
          <div>
            {label(t('rec.preview'))}
            {preview.length === 0
              ? <div className="text-[11px] text-amber-500">{t('rec.previewEmpty')}</div>
              : <div className="flex flex-wrap gap-1.5">
                  {preview.map(date => (
                    <span key={date} className="px-2 py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text-dim)] mono">
                      {format(parseKey(date), lang === 'ja' ? 'M/d (EEEEEE)' : 'd MMM, EEEEEE', { locale })}
                    </span>
                  ))}
                </div>}
          </div>
        </>
      )}
    </div>
  );
}
