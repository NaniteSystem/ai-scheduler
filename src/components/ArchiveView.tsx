import { useState } from 'react';
import { useStore } from '../store';
import { useT, useDateLocale } from '../i18n';
import { TRASH_RETENTION_DAYS, daysUntilPurge } from '../domain/trash';
import { isCompleted, isFinished } from '../domain/taskStatus';
import { Archive, Trash2, CheckCircle2, Search, Clock, RotateCcw, Target, ChevronLeft, XCircle } from 'lucide-react';
import { format } from 'date-fns';

export function ArchiveView({ onBack }: { onBack?: () => void }) {
  const t = useT();
  const locale = useDateLocale();
  const { gtdTasks, goals, processTask, updateGoal, askConfirm, purgeTask, emptyTrash } = useStore();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'done' | 'trash'>('all');
  const trashedCount = gtdTasks.filter(task => task.status === 'trash').length;

  const confirmPurge = (id: string, title: string) => askConfirm({
    title: t('archive.deleteForeverTitle'),
    message: t('archive.deleteForeverMsg', { title }),
    confirmLabel: t('archive.deleteForever'),
    danger: true,
    onConfirm: () => purgeTask(id),
  });
  const confirmEmptyTrash = () => askConfirm({
    title: t('archive.emptyTrashTitle'),
    message: t('archive.emptyTrashMsg', { n: trashedCount }),
    confirmLabel: t('archive.emptyTrash'),
    danger: true,
    onConfirm: emptyTrash,
  });
  const filterLabel: Record<string, string> = { all: t('archive.filterAll'), done: t('archive.filterDone'), trash: t('archive.filterTrash') };
  const statusLabel: Record<string, string> = { done: t('archive.statusDone'), trash: t('archive.statusTrash'), inbox: t('archive.statusInbox') };

  const taskItems = gtdTasks
    .filter(t => t.isArchived || isFinished(t) || t.status === 'trash')
    .filter(t => filter === 'all' || t.status === filter)
    .filter(t => !q || t.title.toLowerCase().includes(q.toLowerCase()))
    .map((task) => ({ kind: 'task' as const, task, date: task.updatedAt || task.completedAt || task.createdAt }));
  const goalItems = goals
    .filter(g => g.status === 'completed')
    .filter(() => filter === 'all' || filter === 'done')
    .filter(g => !q || g.title.toLowerCase().includes(q.toLowerCase()))
    .map((goal) => ({ kind: 'goal' as const, goal, date: goal.completedAt || '' }));
  const filtered = [...taskItems, ...goalItems].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="flex flex-col h-full bg-[var(--bg)] overflow-hidden">
      <div className="px-4 md:px-8 py-5 md:py-6 border-b border-[var(--surface-2)] shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5 md:mb-6">
          <div className="flex items-center gap-3">
            {onBack && <button onClick={onBack} className="w-9 h-9 rounded-xl bg-[var(--surface)] border border-[var(--border)] grid place-items-center text-[var(--text-dim)] hover:text-[var(--text)] shrink-0" aria-label={t('bottomNav.stats')}><ChevronLeft className="w-4 h-4" /></button>}
            <div className="w-10 h-10 rounded-xl bg-[var(--border)] flex items-center justify-center">
              <Archive className="w-5 h-5 text-[var(--text-dim)]" />
            </div>
            <div>
              <h1 className="display text-[22px] md:text-[28px] text-[var(--text)]">{t('archive.title')}</h1>
              <p className="text-[12px] text-[var(--text-dim)]">{t('archive.subtitle')}</p>
            </div>
          </div>
          <div className="flex bg-[var(--surface)] border border-[var(--border)] rounded-xl p-1">
            {['all', 'done', 'trash'].map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f as any)}
                className={`px-4 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-all ${
                  filter === f ? 'bg-[var(--border)] text-[var(--text)] shadow-lg' : 'text-[var(--text-dim)] hover:text-[var(--text-dim)]'
                }`}
              >
                {filterLabel[f]}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-dim)]" />
          <input
            value={q}
            aria-label={t('archive.search')}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('archive.search')}
            className="w-full h-10 pl-10 pr-4 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[13px] text-[var(--text)] focus:outline-none focus:border-[var(--border)] transition-colors"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 md:px-8 pt-6 pb-[calc(env(safe-area-inset-bottom)+128px)] md:pb-6 max-w-5xl mx-auto w-full space-y-3">
        {trashedCount > 0 && filter !== 'done' && (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 flex items-center gap-3">
            <span className="flex-1 min-w-0 text-[12px] text-[var(--text-dim)]">
              {t('archive.retentionNote', { n: TRASH_RETENTION_DAYS })}
            </span>
            <button
              onClick={confirmEmptyTrash}
              className="hit h-9 px-3 rounded-lg border border-red-500/30 bg-red-500/10 text-red-400 text-[11px] font-bold flex items-center gap-1.5 shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" /> {t('archive.emptyTrash')}
            </button>
          </div>
        )}

        {filtered.map((item) => {
          if (item.kind === 'goal') {
            const goal = item.goal;
            return (
              <div key={`g-${goal.id}`} className="card p-4 group flex items-start gap-4">
                <div className="mt-1 shrink-0 text-emerald-500"><Target className="w-4 h-4" /></div>
                <div className="flex-1 min-w-0">
                  <div className="text-[14px] font-medium text-[var(--text)]">{goal.emoji} {goal.title}</div>
                  <div className="flex items-center gap-3 mt-1.5">
                    {goal.completedAt && <span className="flex items-center gap-1 text-[10px] text-emerald-500/60"><CheckCircle2 className="w-3 h-3" /> {t('archive.done', { d: format(new Date(goal.completedAt), 'MMM d', { locale }) })}</span>}
                    <span className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[11px] font-bold text-[var(--text-dim)] uppercase tracking-wider">{goal.outcome === 'failed' ? t('goals.outcomeFailed') : t('goals.outcomeSuccess')}</span>
                  </div>
                </div>
                <button onClick={() => updateGoal(goal.id, { status: 'active', outcome: undefined, completedAt: undefined })} className="hover-actions h-8 px-3 rounded-lg border border-[var(--border)] text-[10px] font-bold text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-1.5">
                  <RotateCcw className="w-3 h-3" /> {t('archive.restore')}
                </button>
              </div>
            );
          }
          const task = item.task;
          const isTrashed = task.status === 'trash';
          const remaining = isTrashed ? daysUntilPurge(task) : 0;
          return (
          <div key={`t-${task.id}`} className="card p-4 group flex items-start gap-4">
            {/* A20: abandoned is its own outcome — neither a green tick nor a
                deletion, and reading it as either would misreport the history. */}
            <div className={`mt-1 shrink-0 ${isCompleted(task) ? 'text-emerald-500' : task.status === 'cancelled' ? 'text-[var(--text-dim)]' : 'text-red-500'}`}>
              {isCompleted(task) ? <CheckCircle2 className="w-4 h-4" />
                : task.status === 'cancelled' ? <XCircle className="w-4 h-4" />
                : <Trash2 className="w-4 h-4" />}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[14px] font-medium text-[var(--text)]">{task.title}</div>
              <div className="flex items-center flex-wrap gap-3 mt-1.5">
                <span className="flex items-center gap-1 text-[10px] text-[var(--text-dim)]">
                  <Clock className="w-3 h-3" /> {t('archive.created', { d: format(new Date(task.createdAt), 'MMM d, HH:mm', { locale }) })}
                </span>
                {task.completedAt && (
                  <span className="flex items-center gap-1 text-[10px] text-emerald-500/60">
                    <CheckCircle2 className="w-3 h-3" /> {t('archive.done', { d: format(new Date(task.completedAt), 'MMM d', { locale }) })}
                  </span>
                )}
                <span className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[11px] font-bold text-[var(--text-dim)] uppercase tracking-wider">
                  {statusLabel[task.status] || task.status}
                </span>
                {isTrashed && (
                  <span className="text-[10px] text-amber-500/80">
                    {remaining === 0 ? t('archive.purgeToday') : t('archive.purgeIn', { n: remaining })}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => processTask(task.id, 'inbox')}
                className="hover-actions hit h-9 px-3 rounded-lg border border-[var(--border)] text-[10px] font-bold text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-1.5"
              >
                <RotateCcw className="w-3 h-3" /> {t('archive.restore')}
              </button>
              {isTrashed && (
                <button
                  onClick={() => confirmPurge(task.id, task.title)}
                  aria-label={t('archive.deleteForever')}
                  className="hover-actions hit w-9 h-9 rounded-lg border border-red-500/30 text-red-400 hover:bg-red-500/10 grid place-items-center"
                >
                  <XCircle className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        );})}

        {filtered.length === 0 && (
          <div className="py-24 text-center">
            <div className="text-4xl mb-4 opacity-20">📜</div>
            <p className="text-[var(--text-dim)] text-[13px]">{t('archive.empty')}</p>
          </div>
        )}
      </div>
    </div>
  );
}
