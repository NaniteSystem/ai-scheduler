import { useEffect, useMemo, useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Search, X, Target, Flame, CheckCircle2, Clock, History } from 'lucide-react';
import { useStore } from '../store';
import { useT, useDateLocale } from '../i18n';
import { useBackClose } from '../hooks/useHardwareBack';
import { highlightRanges, matchTask, parseSearchQuery, queryIsEmpty } from '../domain/searchQuery';
import { formatFullDate } from '../utils/formats';

/** Wrap the parts of `text` that matched the query in a highlight (F6). */
function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  const ranges = highlightRanges(text, terms);
  if (!ranges.length) return <>{text}</>;
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  ranges.forEach(([start, end], i) => {
    if (start > cursor) parts.push(text.slice(cursor, start));
    parts.push(
      <mark key={i} className="bg-[var(--primary)]/25 text-[var(--text)] rounded-[3px] px-0.5">
        {text.slice(start, end)}
      </mark>,
    );
    cursor = end;
  });
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}

/** Global search across tasks, goals, habits and sessions. */
export function SearchOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const locale = useDateLocale();
  const [q, setQ] = useState('');
  // Debounced copy of the query (F3): filtering every keystroke across four
  // collections makes typing stutter once the lists get large.
  const [debounced, setDebounced] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const { gtdTasks, goals, habits, sessions, projects, searchHistory, rememberSearch, clearSearchHistory } = useStore();
  useBackClose(open, onClose);

  useEffect(() => {
    if (open) { setQ(''); setDebounced(''); setTimeout(() => inputRef.current?.focus(), 60); }
  }, [open]);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(q), 300);
    return () => clearTimeout(id);
  }, [q]);

  const query = useMemo(() => parseSearchQuery(debounced), [debounced]);
  const active = !queryIsEmpty(query);

  const results = useMemo(() => {
    if (!active) return null;
    const terms = query.terms;
    const hasTerm = (s?: string) => !!s && terms.some(term => s.toLowerCase().includes(term));
    // Goals, habits and sessions have no tags or project, so a query that is
    // only `#tag` or `/project` legitimately returns tasks alone.
    const textOnly = terms.length > 0 && !query.tags.length && !query.projects.length;
    return {
      tasks: gtdTasks
        .filter(x => x.status !== 'trash' && !x.isArchived && matchTask(x, query, projects))
        .slice(0, 8),
      goals: textOnly ? goals.filter(g => hasTerm(g.title) || hasTerm(g.subtitle)).slice(0, 6) : [],
      habits: textOnly ? habits.filter(h => !h.archived && hasTerm(h.title)).slice(0, 6) : [],
      sessions: textOnly
        ? sessions.filter(s => hasTerm(s.title)).sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 8)
        : [],
    };
  }, [query, active, gtdTasks, goals, habits, sessions, projects]);

  if (!open) return null;

  const go = (fn: () => void) => { if (active) rememberSearch(debounced.trim()); fn(); onClose(); };
  const st = () => useStore.getState();
  const empty = results && !results.tasks.length && !results.goals.length && !results.habits.length && !results.sessions.length;

  const section = (label: string, items: React.ReactNode) => (
    <div>
      <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest px-1 mb-1.5">{label}</div>
      <div className="space-y-1">{items}</div>
    </div>
  );
  const row = (key: string, icon: React.ReactNode, title: string, sub: string | undefined, onClick: () => void) => (
    <button key={key} onClick={onClick} className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-[var(--surface-2)] transition-colors">
      <span className="shrink-0">{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-[13px] font-medium text-[var(--text)] truncate">
          <Highlighted text={title} terms={query.terms} />
        </span>
        {sub && <span className="block text-[11px] text-[var(--text-dim)] truncate">{sub}</span>}
      </span>
    </button>
  );

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40 anim-backdrop" onClick={onClose} />
      <div className="fixed inset-x-0 top-0 z-50 px-3 pt-[calc(env(safe-area-inset-top)+12px)] pointer-events-none">
        <div onClick={e => e.stopPropagation()} className="pointer-events-auto mx-auto w-full max-w-[560px] rounded-[24px] bg-[var(--surface)] border border-[var(--border)] overflow-hidden anim-sheet" style={{ boxShadow: 'var(--shadow-lg)' }}>
          <div className="flex items-center gap-3 px-4 h-14 border-b border-[var(--border)]">
            <Search className="w-[18px] h-[18px] text-[var(--text-dim)] shrink-0" />
            <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)} aria-label={t('search.placeholder')}
              onKeyDown={e => { if (e.key === 'Escape') onClose(); }}
              placeholder={t('search.placeholder')}
              className="flex-1 bg-transparent text-[15px] text-[var(--text)] placeholder:text-[var(--text-mute)] focus:outline-none" />
            {q && (
              <button onClick={() => { setQ(''); inputRef.current?.focus(); }} aria-label={t('search.clear')}
                className="w-8 h-8 grid place-items-center rounded-full text-[var(--text-dim)] hover:text-[var(--text)]"><X className="w-4 h-4" /></button>
            )}
            <button onClick={onClose} aria-label={t('common.close')} className="w-8 h-8 grid place-items-center rounded-full text-[var(--text-dim)] hover:text-[var(--text)]"><X className="w-4 h-4" /></button>
          </div>

          {/* Operator hint + recent queries, shown while nothing is typed (F4/F5). */}
          {!active && (
            <div className="p-3 space-y-3">
              <div className="text-[11px] text-[var(--text-dim)] px-1 leading-relaxed">{t('search.hint')}</div>
              {searchHistory.length > 0 && (
                <div>
                  <div className="flex items-center justify-between px-1 mb-1.5">
                    <span className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest">{t('search.recent')}</span>
                    <button onClick={clearSearchHistory} className="text-[10px] font-bold text-[var(--text-dim)] hover:text-red-400">{t('search.clearHistory')}</button>
                  </div>
                  <div className="space-y-1">
                    {searchHistory.map(item => (
                      <button key={item} onClick={() => { setQ(item); setDebounced(item); inputRef.current?.focus(); }}
                        className="w-full flex items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-[var(--surface-2)] transition-colors">
                        <History className="w-4 h-4 text-[var(--text-dim)] shrink-0" />
                        <span className="flex-1 min-w-0 text-[13px] text-[var(--text)] truncate">{item}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {results && (
            <div className="max-h-[60vh] overflow-y-auto p-3 space-y-4">
              {empty && <div className="text-[13px] text-[var(--text-dim)] text-center py-6">{t('search.noResults')}</div>}
              {results.tasks.length > 0 && section(t('search.tasks'), results.tasks.map(x => {
                const project = projects.find(p => p.id === x.projectId);
                const sub = [
                  x.dueDate ? format(parseISO(x.dueDate), 'd MMM', { locale }) : null,
                  project ? `${project.emoji || ''} ${project.title}`.trim() : null,
                  (x.tags || []).map(tag => `#${tag}`).join(' ') || null,
                ].filter(Boolean).join(' · ');
                return row(x.id, <CheckCircle2 className="w-4 h-4 text-[#0d9488]" />, x.title, sub || undefined,
                  () => go(() => { st().setActiveView('inbox'); st().openEditTask(x.id); }));
              }))}
              {results.goals.length > 0 && section(t('search.goals'), results.goals.map(g =>
                row(g.id, <Target className="w-4 h-4" style={{ color: g.color }} />, `${g.emoji} ${g.title}`, g.subtitle,
                  () => go(() => { st().setPendingGoalId(g.id); st().setActiveView('goals'); }))))}
              {results.habits.length > 0 && section(t('search.habits'), results.habits.map(h =>
                row(h.id, <Flame className="w-4 h-4 text-[#e0532f]" />, `${h.emoji} ${h.title}`, undefined,
                  () => go(() => st().setActiveView('habits')))))}
              {results.sessions.length > 0 && section(t('search.sessions'), results.sessions.map(s =>
                row(s.id, <Clock className="w-4 h-4 text-[var(--primary)]" />, s.title,
                  s.date ? formatFullDate(parseISO(s.date), locale) : undefined,
                  () => go(() => st().openSessionModal(s.id)))))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
