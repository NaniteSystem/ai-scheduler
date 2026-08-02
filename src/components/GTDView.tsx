import { useState, useEffect, useRef } from 'react';
import { useBackClose } from '../hooks/useHardwareBack';
import { motion, AnimatePresence } from 'framer-motion';
import { hapticSuccess, hapticTick } from '../utils/haptics';
import { parseTaskCapture } from '../utils/taskCapture';
import { collectWeekStats, requestWeeklyReview, type WeeklyReviewText } from '../ai/weeklyReview';
import { requestInboxTriage, type TriageSuggestion } from '../ai/inboxTriage';
import { nextDueDate, useStore } from '../store';
import { useT, useDateLocale } from '../i18n';
import type { GTDTask, GTDStatus, Priority, SwipeAction, TaskContext, RecurrenceRule } from '../types';
import { Drawer } from './ui/Drawer';
import { CaptureField } from './ui/CaptureField';
import { SelectMenu } from './ui/SelectMenu';
import { ensureWebNotifPermission } from '../utils/timerNotifications';
import {
  Inbox, Zap, Folder, Cloud, Trash2, Plus, Search,
  X, Check, Clock, ChevronRight, ChevronDown, ChevronLeft, Edit2,
  Wifi, Phone, Home, ShoppingCart,
  Timer, Hourglass, Minus, Circle, CheckCircle2, Calendar, Play,
  SlidersHorizontal, MoreHorizontal, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Pin, ArrowUpRight, Link2, Ban, MessageSquare,
  Sun, Sparkles, Layers, Target, Repeat, Bell, AlertTriangle, CalendarClock, Copy, ClipboardCopy, Share2, XCircle, Archive, Hourglass as HourglassIcon
} from 'lucide-react';
import { addDays, format, isToday, isTomorrow, parseISO } from 'date-fns';
import { createId } from '../domain/id';
import { fmtDur } from '../utils/duration';
import { formatTime } from '../utils/formats';
import { todayKey } from '../utils/today';
import { hasTodayFocus } from '../domain/taskFocus';
import { REMINDER_OFFSETS } from '../domain/reminders';
import { matchTask, parseSearchQuery } from '../domain/searchQuery';
import { blocking, moveSubtask, openBlockers, wouldCreateCycle } from '../domain/taskLinks';
import { taskRule } from '../domain/taskTransitions';
import { taskToText } from '../domain/taskShare';
import { clampText, deadlineState, isDeferred, NOTES_MAX, textLength, TITLE_MAX } from '../domain/taskFields';
import { ASSIGNABLE_STATUSES, isFinished, isOpen } from '../domain/taskStatus';
import { fromLegacyPattern } from '../domain/recurrenceRule';
import { RecurrenceEditor, RecurrenceSummary } from './ui/RecurrenceEditor';

const PRIORITY_CONFIG = {
  1: { label: 'P1', color: '#ef4444', bg: '#ef444420', dot: 'bg-red-500' },
  2: { label: 'P2', color: '#f97316', bg: '#f9731620', dot: 'bg-orange-500' },
  3: { label: 'P3', color: '#3b82f6', bg: '#3b82f620', dot: 'bg-blue-500' },
  4: { label: 'P4', color: 'var(--text-mute)', bg: 'var(--text-mute)10', dot: 'bg-[var(--text-mute)]' },
};

// label/desc values are i18n keys — translate at render with t(...)
/** How each swipe action introduces itself behind the card (K18). */
const SWIPE_LOOK: Record<SwipeAction, { icon: any; label: string; tone: string }> = {
  complete: { icon: CheckCircle2, label: 'gtd.proc.done', tone: 'text-emerald-400' },
  delete: { icon: Trash2, label: 'gtd.proc.trash', tone: 'text-red-400' },
  today: { icon: Sun, label: 'gtd.swipe.today', tone: 'text-amber-400' },
  tomorrow: { icon: Calendar, label: 'gtd.swipe.tomorrow', tone: 'text-sky-400' },
  someday: { icon: Archive, label: 'gtd.swipe.someday', tone: 'text-slate-400' },
  // Never drawn: an unbound direction does not trigger, so its background never shows.
  none: { icon: CheckCircle2, label: 'gtd.swipe.none', tone: 'text-[var(--text-dim)]' },
};

const CONTEXT_CONFIG: Record<string, { icon: any; label: string; color: string }> = {
  '@home':     { icon: Home,         label: 'gtd.ctx.@home',     color: '#10b981' },
  '@work':     { icon: Layers,       label: 'gtd.ctx.@work',     color: '#3b82f6' },
  '@phone':    { icon: Phone,        label: 'gtd.ctx.@phone',    color: '#f59e0b' },
  '@computer': { icon: Wifi,         label: 'gtd.ctx.@computer', color: '#8b5cf6' },
  '@errand':   { icon: ShoppingCart, label: 'gtd.ctx.@errand',   color: '#f97316' },
  '@anywhere': { icon: Target,       label: 'gtd.ctx.@anywhere', color: 'var(--text-mute)' },
};

const ENERGY_CONFIG = {
  deep:    { label: 'gtd.energy.deep',    icon: '🧠', color: '#8b5cf6' },
  medium:  { label: 'gtd.energy.medium',  icon: '⚡', color: '#3b82f6' },
  shallow: { label: 'gtd.energy.shallow', icon: '☕', color: '#f59e0b' },
  any:     { label: 'gtd.energy.any',     icon: '✓',  color: 'var(--text-mute)' },
};

const STATUS_CONFIG: Record<GTDStatus | string, { label: string; icon: any; color: string; desc: string }> = {
  inbox:         { label: 'gtd.status.inbox',         icon: Inbox,      color: '#22c55e', desc: 'gtd.status.inboxDesc' },
  'next-action': { label: 'gtd.status.next-action',   icon: Zap,        color: '#eab308', desc: 'gtd.status.next-actionDesc' },
  other:         { label: 'gtd.status.other',         icon: Layers,     color: '#64748b', desc: 'gtd.status.otherDesc' },
  scheduled:     { label: 'gtd.status.scheduled',     icon: Calendar,   color: '#3b82f6', desc: 'gtd.status.scheduledDesc' },
  'someday-maybe':{ label: 'gtd.status.someday-maybe', icon: Cloud,      color: '#64748b', desc: 'gtd.status.someday-maybeDesc' },
  doing:         { label: 'gtd.status.doing',         icon: Play,       color: '#f97316', desc: 'gtd.status.doingDesc' },
  done:          { label: 'gtd.status.done',          icon: CheckCircle2,color: '#22c55e', desc: 'gtd.status.doneDesc' },
  cancelled:     { label: 'gtd.status.cancelled',     icon: XCircle,    color: '#94a3b8', desc: 'gtd.status.cancelledDesc' },
  trash:         { label: 'gtd.status.trash',         icon: Trash2,     color: '#ef4444', desc: 'gtd.status.trashDesc' },
};

// ─── Due-date helpers (date-only strings; avoids isPast() marking today as overdue) ──
const todayStr = () => todayKey();
export const isOverdue = (t: GTDTask) => !!t.dueDate && t.dueDate < todayStr();
const dueTodayOrOverdue = (t: GTDTask) => !!t.dueDate && t.dueDate <= todayStr();

/**
 * Q6 — a tick that draws itself.
 *
 * Swapping one icon for another reads as a state that was always there; the
 * stroke animation reads as something the user just did. The circle is static
 * so only the mark moves.
 */
function DrawnCheck() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 text-emerald-500" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
      <circle cx="12" cy="12" r="10" strokeWidth="2" opacity="0.35" />
      <motion.path
        d="M7.5 12.5l3 3 6-6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.28, ease: 'easeOut' }}
      />
    </svg>
  );
}

// ─── Task Card ───────────────────────────────────────────────────────────────
function TaskCard({ task, compact: forceCompact = false, selecting = false, selected = false, onSelect }: { task: GTDTask; compact?: boolean; selecting?: boolean; selected?: boolean; onSelect?: () => void }) {
  // M8: the compact rendering already existed for the "recently completed"
  // strip; the density setting now chooses it for the whole list as well.
  const compact = forceCompact || useStore(s => s.uiPrefs.density) === 'compact';
  const tr = useT();
  const locale = useDateLocale();
  const { processTask, deleteTask, toggleTodayFocus, openEditTask, openTimerLauncher, setDoingTask, scheduleFromTask, lang, projects, tagMeta, gtdTasks: allTasks } = useStore();
  const tagColors = new Map(tagMeta.map(t => [t.name, t.color]));
  const cardBlockers = openBlockers(task, allTasks);
  const [expanded, setExpanded] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  useBackClose(moreOpen, () => setMoreOpen(false));
  const [completing, setCompleting] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const completeTimer = useRef<number | null>(null);
  const p = PRIORITY_CONFIG[task.priority] || PRIORITY_CONFIG[4];
  const ctx = task.context ? CONTEXT_CONFIG[task.context] : null;
  const isDue = isOverdue(task) && isOpen(task);
  const isTodayDue = task.dueDate && isToday(parseISO(task.dueDate));
  const isTomorrowDue = task.dueDate && isTomorrow(parseISO(task.dueDate));
  const isFocusedToday = hasTodayFocus(task);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const shareText = () => taskToText(task, projects);
  const confirmCopy = () => {
    setCopied(true);
    hapticTick();
    window.setTimeout(() => setCopied(false), 1600);
  };
  const copyTask = async () => {
    const text = shareText();
    try {
      await navigator.clipboard.writeText(text);
      confirmCopy();
    } catch {
      // Clipboard access can be refused (insecure origin, denied permission).
      // A silent no-op would look like the button is broken.
      const field = document.createElement('textarea');
      field.value = text;
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      field.select();
      try { document.execCommand('copy'); confirmCopy(); } catch { /* nothing more to try */ }
      field.remove();
    }
  };
  const shareTask = async () => {
    try { await navigator.share({ title: task.title, text: shareText() }); }
    catch { /* the user dismissed the sheet — not an error */ }
  };
  const cardRule = taskRule(task);
  const cardToday = todayKey();
  const cardDeadline = deadlineState(task, cardToday);
  const cardDeferred = isDeferred(task, cardToday);
  const nextRepeat = cardRule ? nextDueDate(task.dueDate || task.scheduledDate || task.createdAt.slice(0, 10), cardRule) : null;
  const projectTitle = projects.find(project => project.id === task.projectId)?.title || task.project;

  // ── Mobile swipe: right = complete, left = delete ──
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const axis = useRef<'h' | 'v' | null>(null);
  const SWIPE_TRIGGER = 80;
  // Touch-only gesture (touch events don't fire for mouse); axis lock below keeps vertical scroll intact.
  const swipeRight = useStore(s => s.uiPrefs.swipeRight);
  const swipeLeft = useStore(s => s.uiPrefs.swipeLeft);
  // A card with both directions unbound should not drag at all — a gesture that
  // moves and then does nothing reads as a broken one.
  const swipeEnabled = !compact && !selecting && !isFinished(task)
    && !(swipeRight === 'none' && swipeLeft === 'none');

  useEffect(() => {
    if (!moreOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  useEffect(() => {
    return () => {
      if (completeTimer.current) window.clearTimeout(completeTimer.current);
    };
  }, []);

  const runMoreAction = (fn: () => void) => {
    fn();
    setMoreOpen(false);
  };

  const runComplete = () => {
    setCompleting(true);
    hapticSuccess();
    if (completeTimer.current) window.clearTimeout(completeTimer.current);
    completeTimer.current = window.setTimeout(() => {
      processTask(task.id, 'done');
      completeTimer.current = null;
    }, 380);
  };

  const completeTask = () => {
    if (task.status === 'done' || completing) return;
    // G18: finishing something that is still waiting on other work is usually a
    // mistake, but not always — warn and let the person decide rather than block.
    const blockers = openBlockers(task, useStore.getState().gtdTasks);
    if (blockers.length) {
      useStore.getState().askConfirm({
        title: tr('gtd.blockedWarnTitle'),
        message: tr('gtd.blockedWarnMsg', {
          n: blockers.length,
          titles: blockers.slice(0, 3).map(b => b.title).join(', '),
        }),
        confirmLabel: tr('gtd.blockedWarnConfirm'),
        onConfirm: runComplete,
      });
      return;
    }
    runComplete();
  };

  const onTouchStart = (e: React.TouchEvent) => {
    if (!swipeEnabled) return;
    start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    axis.current = null;
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (!swipeEnabled || !start.current) return;
    const ddx = e.touches[0].clientX - start.current.x;
    const ddy = e.touches[0].clientY - start.current.y;
    if (axis.current === null) axis.current = Math.abs(ddx) > Math.abs(ddy) + 4 ? 'h' : 'v';
    if (axis.current !== 'h') return;
    setDx(Math.max(-130, Math.min(130, ddx)));
  };
  // K18: what a swipe does is a preference, not a law of the app.
  const runSwipe = (action: SwipeAction) => {
    const shift = (days: number) => {
      hapticTick();
      processTask(task.id, 'next-action', { dueDate: format(addDays(new Date(), days), 'yyyy-MM-dd') });
    };
    if (action === 'complete') completeTask();
    else if (action === 'delete') { hapticTick(); deleteTask(task.id); }
    else if (action === 'today') shift(0);
    else if (action === 'tomorrow') shift(1);
    else if (action === 'someday') { hapticTick(); processTask(task.id, 'someday-maybe'); }
  };
  const onTouchEnd = () => {
    if (axis.current === 'h') {
      if (dx > SWIPE_TRIGGER) runSwipe(swipeRight);
      else if (dx < -SWIPE_TRIGGER) runSwipe(swipeLeft);
    }
    start.current = null; axis.current = null; setDx(0);
  };

  return (
   <div className="relative rounded-[18px] overflow-visible" data-no-tab-swipe>
    {/* Swipe reveal backgrounds */}
    {dx !== 0 && (
      <div className="absolute inset-0 flex items-center justify-between px-5 pointer-events-none">
        <span className={`flex items-center gap-1.5 text-[12px] font-bold ${SWIPE_LOOK[swipeRight].tone} transition-opacity ${dx > 0 ? 'opacity-100' : 'opacity-0'}`}>
          {(() => { const Ic = SWIPE_LOOK[swipeRight].icon; return <Ic className="w-5 h-5" />; })()}
          {tr(SWIPE_LOOK[swipeRight].label)}
        </span>
        <span className={`flex items-center gap-1.5 text-[12px] font-bold ${SWIPE_LOOK[swipeLeft].tone} transition-opacity ${dx < 0 ? 'opacity-100' : 'opacity-0'}`}>
          {tr(SWIPE_LOOK[swipeLeft].label)}
          {(() => { const Ic = SWIPE_LOOK[swipeLeft].icon; return <Ic className="w-5 h-5" />; })()}
        </span>
      </div>
    )}
    <div
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      style={{ transform: `translateX(${dx}px)`, transition: dx === 0 ? 'transform .2s ease, opacity .18s ease, box-shadow .18s ease' : 'none', opacity: completing ? 0.2 : 1 }}
      className={`group relative border rounded-[18px] ${
        isFinished(task)
          ? 'border-[var(--border)] bg-[var(--surface)] opacity-70'
          : isDue
          ? 'border-red-500/30 bg-red-500/5 hover:border-red-500/50'
          : completing
          ? 'border-emerald-500/40 bg-emerald-500/10 shadow-lg shadow-emerald-500/10'
          : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border)]'
      }`}
    >
      <AnimatePresence>
        {copied && (
          <motion.div key="copied" role="status" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="absolute top-2 right-2 z-30 rounded-lg bg-[var(--text)] text-[var(--bg)] text-[10px] font-bold px-2 py-1 pointer-events-none">
            {tr('gtd.copied')}
          </motion.div>
        )}
      </AnimatePresence>
      {completing && (
        <div className="absolute inset-0 pointer-events-none grid place-items-center overflow-hidden rounded-[18px]">
          <motion.div
            initial={{ scale: 0.3, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 480, damping: 16 }}
            className="w-14 h-14 rounded-full bg-emerald-500/15 border border-emerald-500/30 grid place-items-center text-emerald-500"
          >
            <motion.span initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ delay: 0.08, type: 'spring', stiffness: 500, damping: 15 }}>
              <Check className="w-6 h-6" />
            </motion.span>
          </motion.div>
          <motion.div
            initial={{ scale: 0.2, opacity: 0.5 }}
            animate={{ scale: 2.4, opacity: 0 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            className="absolute w-14 h-14 rounded-full border-2 border-emerald-500/40"
          />
        </div>
      )}
      <div className={`flex items-start gap-3 ${compact ? 'p-3' : 'p-4'}`}>
        {/* Checkbox */}
        {/* role="checkbox" + aria-checked so screen readers announce the state
            change on toggle, not just the button's name (N3). */}
        {selecting ? (
          <button onClick={onSelect} role="checkbox" aria-checked={selected}
            className="mt-0.5 shrink-0 transition-transform hover:scale-110" aria-label={tr('gtd.selectTask')}>
            {selected ? <CheckCircle2 className="w-4 h-4 text-[var(--primary)]" /> : <Circle className="w-4 h-4 text-[var(--border)]" />}
          </button>
        ) : (
          <button
            onClick={isFinished(task) ? () => processTask(task.id, 'next-action') : completeTask}
            role="checkbox"
            aria-checked={task.status === 'done'}
            className="mt-0.5 shrink-0 transition-transform hover:scale-110"
            aria-label={task.title}
          >
            {task.status === 'done'
              ? <DrawnCheck />
              : task.status === 'cancelled'
              ? <XCircle className="w-4 h-4 text-[var(--text-dim)]" />
              : <Circle className="w-4 h-4 text-[var(--border)] group-hover:text-[#555]" />
            }
          </button>
        )}

        {/* Content */}
        <div className="flex-1 min-w-0">
          <div className="flex items-start gap-2 flex-wrap">
            {/* Priority dot */}
            <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${p.dot}`} />

            {/* Title */}
            <button onClick={() => openEditTask(task.id)} className={`text-left text-[13px] font-medium flex-1 hover:underline underline-offset-2 ${isFinished(task) ? 'line-through text-[var(--text-dim)]' : 'text-[var(--text)]'}`}>
              {task.title}
            </button>

            {isFocusedToday && <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />}
          </div>

          {/* Meta row */}
          <div className="flex flex-wrap items-center gap-2 mt-2">
            {/* Duration */}
            {task.durationMinutes && (
              <span className="flex items-center gap-1 text-[10px] text-[var(--text-dim)]">
                <Clock className="w-3 h-3" />{fmtDur(task.durationMinutes, lang)}
              </span>
            )}
            {/* Due date */}
            {task.dueDate && (
              <span className={`flex items-center gap-1 text-[10px] font-medium ${
                isDue ? 'text-red-400' : isTodayDue ? 'text-amber-400' : isTomorrowDue ? 'text-blue-400' : 'text-[var(--text-dim)]'
              }`}>
                <Calendar className="w-3 h-3" />
                {isTodayDue ? tr('common.today') : isTomorrowDue ? tr('common.tomorrow') : format(parseISO(task.dueDate), 'MMM d', { locale })}
              </span>
            )}
            {/* A20: in progress is a state worth seeing from the list. */}
            {task.status === 'doing' && (
              <span className="flex items-center gap-1 text-[10px] font-bold text-orange-500 bg-orange-500/10 px-1.5 py-0.5 rounded-md">
                <Play className="w-3 h-3" />{tr('gtd.status.doing')}
              </span>
            )}
            {task.status === 'cancelled' && (
              <span className="flex items-center gap-1 text-[10px] font-bold text-[var(--text-dim)] bg-[var(--surface-2)] px-1.5 py-0.5 rounded-md">
                <XCircle className="w-3 h-3" />{tr('gtd.status.cancelled')}
              </span>
            )}
            {/* A16: the hard deadline, loud only once it is close or missed —
                a date three months out is information, not an alarm. */}
            {cardDeadline !== 'none' && cardDeadline !== 'later' && (
              <span className={`flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                cardDeadline === 'overdue' ? 'text-red-400 bg-red-500/10' : cardDeadline === 'today' ? 'text-red-400 bg-red-500/10' : 'text-amber-500 bg-amber-500/10'
              }`}>
                <AlertTriangle className="w-3 h-3" />
                {tr(cardDeadline === 'overdue' ? 'gtd.deadlinePassed' : 'gtd.deadlineBy', { d: format(parseISO(task.deadline!), 'MMM d', { locale }) })}
              </span>
            )}
            {/* A15: says why the task is quiet, instead of it just being absent. */}
            {cardDeferred && (
              <span className="flex items-center gap-1 text-[10px] text-[var(--text-dim)] bg-[var(--surface-2)] px-1.5 py-0.5 rounded-md">
                <HourglassIcon className="w-3 h-3" />{tr('gtd.startsOn', { d: format(parseISO(task.startDate!), 'MMM d', { locale }) })}
              </span>
            )}
            {/* Context */}
            {ctx && (
              <span className="flex items-center gap-1 text-[10px]" style={{ color: ctx.color }}>
                <ctx.icon className="w-3 h-3" />{tr(ctx.label)}
              </span>
            )}
            {/* Energy */}
            {task.energyLevel && task.energyLevel !== 'any' && (
              <span className="text-[10px]" style={{ color: ENERGY_CONFIG[task.energyLevel].color }}>
                {ENERGY_CONFIG[task.energyLevel].icon} {tr(ENERGY_CONFIG[task.energyLevel].label)}
              </span>
            )}
            {/* Recurring */}
            {cardBlockers.length > 0 && (
              <span className="flex items-center gap-1 text-[10px] font-bold text-amber-500 bg-amber-500/10 px-1.5 py-0.5 rounded-md">
                <Ban className="w-3 h-3" />{tr('gtd.blockedBadge')}
              </span>
            )}
            {task.pinned && (
              <span className="flex items-center gap-1 text-[10px] font-bold text-[var(--primary)] bg-[var(--primary)]/10 px-1.5 py-0.5 rounded-md">
                <Pin className="w-3 h-3" />{tr('gtd.pinned')}
              </span>
            )}
            {cardRule && (
              <span className="flex items-center gap-1 text-[10px] text-[var(--primary)]" title={tr('gtd.repeat')}>
                <Repeat className="w-3 h-3" /><RecurrenceSummary rule={cardRule} />
              </span>
            )}
            {nextRepeat && (
              <span className="flex items-center gap-1 text-[10px] text-[var(--text-dim)]">
                <ChevronRight className="w-3 h-3" />{tr('gtd.nextRepeat', { d: format(parseISO(nextRepeat), 'MMM d', { locale }) })}
              </span>
            )}
            {task.scheduledDate && (
              <span className="flex items-center gap-1 text-[10px] text-blue-400">
                <Calendar className="w-3 h-3" />{tr('gtd.scheduledFor', { d: format(parseISO(task.scheduledDate), 'MMM d', { locale }) })}
              </span>
            )}
            {projectTitle && (
              <span className="flex items-center gap-1 text-[10px] text-purple-400">
                <Folder className="w-3 h-3" />{projectTitle}
              </span>
            )}
            {/* Reminder */}
            {task.remindAt && (
              <span className="flex items-center gap-1 text-[10px] text-sky-400">
                <Bell className="w-3 h-3" />{format(parseISO(task.remindAt), 'MMM d', { locale })}, {formatTime(parseISO(task.remindAt).getHours() * 60 + parseISO(task.remindAt).getMinutes())}
              </span>
            )}
            {/* Q35: the relative reminders (C3) had no mark of any kind, so a
                task with three of them looked like a task with none. */}
            {!task.remindAt && !!task.reminders?.length && (
              <span className="flex items-center gap-1 text-[10px] text-sky-400" title={tr('gtd.reminders')}>
                <Bell className="w-3 h-3" />{task.reminders.length > 1 ? `×${task.reminders.length}` : offsetLabel(task.reminders[0], tr)}
              </span>
            )}
            {/* Tags — coloured when the tag has an entry in the registry (E12) */}
            {(task.tags || []).map(tag => {
              const color = tagColors.get(tag.toLowerCase());
              return (
                <span key={tag} className="px-1.5 py-0.5 rounded-md text-[11px]"
                  style={color
                    ? { background: `${color}22`, color }
                    : { background: 'var(--surface-2)', color: 'var(--text-dim)' }}>
                  #{tag}
                </span>
              );
            })}
            {/* Subtasks */}
            {(task.subtasks?.length || 0) > 0 && (
              <button onClick={() => setExpanded(!expanded)} className="flex items-center gap-1 text-[10px] text-[var(--text-dim)] hover:text-[var(--text)]">
                {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                {task.subtasks!.filter(s => s.done).length}/{task.subtasks!.length}
              </button>
            )}
          </div>

          {/* Subtasks expanded */}
          {expanded && (task.subtasks || []).map(st => (
            <div key={st.id} className="flex items-center gap-2 mt-1.5 ml-1">
              <button onClick={() => useStore.getState().toggleSubtask(task.id, st.id)}>
                {st.done
                  ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  : <Circle className="w-3.5 h-3.5 text-[var(--border)]" />}
              </button>
              <span className={`text-[11px] ${st.done ? 'line-through text-[var(--text-dim)]' : 'text-[var(--text)]'}`}>{st.title}</span>
            </div>
          ))}

          {/* Notes preview */}
          {task.notes && !compact && (
            <p className="text-[11px] text-[var(--text-dim)] mt-2 leading-snug line-clamp-2">{task.notes}</p>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1">
          {!isFinished(task) && task.status !== 'inbox' && (
            <button
              // A20: "Do" now records that the work started, not just opens the
              // focus panel — otherwise the status could only be set by hand.
              onClick={() => { if (task.status !== 'doing') processTask(task.id, 'doing'); setDoingTask(task.id); }}
              title={tr('gtd.startDoing')}
              className="h-7 px-2.5 rounded-lg bg-emerald-500/10 text-emerald-400 text-[10px] font-bold flex items-center gap-1 hover:bg-emerald-500/20 transition-colors opacity-100"
            >
              <Play className="w-3 h-3" />{tr('gtd.do')}
            </button>
          )}
          <button
            onClick={() => toggleTodayFocus(task.id)}
            title={tr('gtd.focusToday')}
            className={`w-8 h-8 rounded-lg grid place-items-center transition-colors ${isFocusedToday ? 'text-amber-400 bg-amber-500/10' : 'text-[var(--text-dim)] hover:text-amber-400 hover:bg-[var(--surface-2)]'}`}
          >
            <Sun className="w-3.5 h-3.5" />
          </button>
          <div ref={moreRef} className="relative">
            <button
              onClick={() => setMoreOpen(v => !v)}
              aria-label={tr('gtd.moreActions')}
              className="w-8 h-8 rounded-lg grid place-items-center text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {moreOpen && (
              <div className="absolute right-0 bottom-9 z-[420] w-52 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1.5" style={{ boxShadow: 'var(--shadow-md)' }}>
                {/* Quick priority (Todoist-style) */}
                <div className="flex gap-1 px-1.5 py-1.5">
                  {([1, 2, 3, 4] as Priority[]).map(pr => (
                    <button key={pr} onClick={() => runMoreAction(() => useStore.getState().updateTask(task.id, { priority: pr }))}
                      aria-label={`${tr('gtd.priority')} ${pr}`} aria-pressed={task.priority === pr}
                      className={`flex-1 h-8 rounded-lg text-[11px] font-bold transition-colors ${task.priority === pr ? 'ring-1 ring-inset' : 'hover:opacity-80'}`}
                      style={{ color: PRIORITY_CONFIG[pr].color, background: PRIORITY_CONFIG[pr].bg, ...(task.priority === pr ? { boxShadow: `inset 0 0 0 1.5px ${PRIORITY_CONFIG[pr].color}` } : {}) }}>
                      {PRIORITY_CONFIG[pr].label}
                    </button>
                  ))}
                </div>
                <button onClick={() => runMoreAction(() => openEditTask(task.id))} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-2"><Edit2 className="w-3.5 h-3.5" />{tr('gtd.editTask')}</button>
                <button onClick={() => runMoreAction(() => useStore.getState().duplicateTask(task.id))} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-2"><Copy className="w-3.5 h-3.5" />{tr('gtd.duplicate')}</button>
                {/* Q29/Q30 */}
                <button onClick={() => runMoreAction(copyTask)} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-2"><ClipboardCopy className="w-3.5 h-3.5" />{tr('gtd.copyText')}</button>
                {/* Q31 — only where the platform can actually share. */}
                {canShare && (
                  <button onClick={() => runMoreAction(shareTask)} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-2"><Share2 className="w-3.5 h-3.5" />{tr('gtd.share')}</button>
                )}
                {/* A20: start and abandon, the two status moves with no other home. */}
                {task.status !== 'doing' && !isFinished(task) && (
                  <button onClick={() => runMoreAction(() => processTask(task.id, 'doing'))} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-2"><Play className="w-3.5 h-3.5" />{tr('gtd.markDoing')}</button>
                )}
                {task.status === 'cancelled'
                  ? <button onClick={() => runMoreAction(() => processTask(task.id, 'next-action'))} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-2"><Zap className="w-3.5 h-3.5" />{tr('gtd.uncancel')}</button>
                  : <button onClick={() => runMoreAction(() => processTask(task.id, 'cancelled'))} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-[var(--text-dim)] hover:bg-[var(--surface-2)] flex items-center gap-2"><XCircle className="w-3.5 h-3.5" />{tr('gtd.cancelTask')}</button>}
                <button onClick={() => runMoreAction(() => useStore.getState().togglePinned(task.id))} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-2"><Pin className="w-3.5 h-3.5" />{tr(task.pinned ? 'gtd.unpin' : 'gtd.pin')}</button>
                {task.status !== 'inbox' && <button onClick={() => runMoreAction(() => processTask(task.id, 'inbox'))} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-2"><Inbox className="w-3.5 h-3.5" />{tr('gtd.moveInbox')}</button>}
                {task.status !== 'next-action' && <button onClick={() => runMoreAction(() => processTask(task.id, 'next-action', { dueDate: undefined, todayFocusDate: undefined, isTodayFocus: undefined }))} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-2"><Zap className="w-3.5 h-3.5" />{tr('gtd.moveNext')}</button>}
                {task.status !== 'someday-maybe' && <button onClick={() => runMoreAction(() => processTask(task.id, 'someday-maybe'))} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-2"><Layers className="w-3.5 h-3.5" />{tr('gtd.moveOther')}</button>}
                <button onClick={() => runMoreAction(() => processTask(task.id, 'next-action', { dueDate: format(addDays(new Date(), 1), 'yyyy-MM-dd'), scheduledDate: undefined, todayFocusDate: undefined, isTodayFocus: undefined }))} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-2"><CalendarClock className="w-3.5 h-3.5" />{tr('gtd.postponeTomorrow')}</button>
                <button onClick={() => runMoreAction(() => processTask(task.id, 'next-action', { dueDate: format(addDays(new Date(), 7), 'yyyy-MM-dd'), scheduledDate: undefined, todayFocusDate: undefined, isTodayFocus: undefined }))} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-2"><Calendar className="w-3.5 h-3.5" />{tr('gtd.nextWeek')}</button>
                <button onClick={() => runMoreAction(() => openTimerLauncher({ linkType: 'task', linkId: task.id, label: task.title }))} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] flex items-center gap-2"><Timer className="w-3.5 h-3.5" />{tr('gtd.pomodoro')}</button>
                <button onClick={() => runMoreAction(() => deleteTask(task.id))} className="w-full h-9 px-3 rounded-lg text-left text-[12px] font-semibold text-red-400 hover:bg-red-500/10 flex items-center gap-2"><Trash2 className="w-3.5 h-3.5" />{tr('common.delete')}</button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Processing bar for inbox */}
      {task.status === 'inbox' && (
        <div className="px-4 pb-3 border-t border-[var(--surface-2)] mt-1 pt-3">
          <div className="text-[11px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-2">{tr('gtd.whatIsIt')}</div>
          <div className="flex flex-wrap gap-1.5">
            <button onClick={() => processTask(task.id, 'next-action', { dueDate: undefined, todayFocusDate: undefined, isTodayFocus: undefined })} className="h-7 px-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[10px] font-bold hover:bg-amber-500/20 transition-colors">{tr('gtd.proc.nextAction')}</button>
            <button onClick={() => processTask(task.id, 'someday-maybe')} className="h-7 px-3 rounded-lg bg-slate-500/10 border border-slate-500/30 text-slate-400 text-[10px] font-bold hover:bg-slate-500/20 transition-colors">{tr('gtd.proc.other')}</button>
            <button onClick={() => { processTask(task.id, 'next-action', { dueDate: undefined, todayFocusDate: undefined, isTodayFocus: undefined }); scheduleFromTask(task.title, task.durationMinutes || 60, task.id); }} className="h-7 px-3 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-400 text-[10px] font-bold hover:bg-blue-500/20 transition-colors">{tr('gtd.proc.schedule')}</button>
            <button onClick={() => processTask(task.id, 'done')} className="h-7 px-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold hover:bg-emerald-500/20 transition-colors">{tr('gtd.proc.done')}</button>
            <button onClick={() => deleteTask(task.id)} className="h-7 px-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-[10px] hover:bg-red-500/20 transition-colors">{tr('gtd.proc.trash')}</button>
          </div>
        </div>
      )}
    </div>
   </div>
  );
}

// ─── Quick Capture Bar ────────────────────────────────────────────────────────
function QuickCaptureBar({ onAdd }: { onAdd?: () => void }) {
  const tr = useT();
  const [input, setInput] = useState('');
  const [hint, setHint] = useState('');

  const handleChange = (val: string) => {
    setInput(val);
    const parsed = parseTaskCapture(val);
    const hints: string[] = [];
    if (parsed.priority) hints.push(`P${parsed.priority}`);
    if (parsed.context) hints.push(parsed.context);
    if (parsed.durationMinutes) hints.push(`${parsed.durationMinutes}m`);
    if (parsed.tags?.length) hints.push(parsed.tags.map(t => `#${t}`).join(' '));
    if (parsed.dueDate) {
      const today = format(new Date(), 'yyyy-MM-dd');
      const tomorrow = format(new Date(Date.now() + 86400000), 'yyyy-MM-dd');
      hints.push(parsed.dueDate === today ? tr('common.today') : parsed.dueDate === tomorrow ? tr('common.tomorrow') : parsed.dueDate);
    }
    if (parsed.remindAt) hints.push(`⏰ ${parsed.remindAt.slice(11, 16)}`);
    if (parsed.recurring) hints.push(tr('gtd.repeat' + parsed.recurring.charAt(0).toUpperCase() + parsed.recurring.slice(1)));
    setHint(hints.join(' · '));
  };

  const submit = () => {
    if (!input.trim()) return;
    const parsed = parseTaskCapture(input);
    const store = useStore.getState();
    const newId = store.captureTask(parsed.title, parsed.durationMinutes);
    if (parsed.priority || parsed.context || parsed.tags?.length || parsed.dueDate || parsed.remindAt || parsed.recurring) {
      store.updateTask(newId, {
        priority: parsed.priority || 3,
        context: parsed.context,
        tags: parsed.tags || [],
        dueDate: parsed.dueDate,
        remindAt: parsed.remindAt,
        recurrenceRule: parsed.recurring ? fromLegacyPattern(parsed.recurring) : undefined,
      });
    }
    setInput('');
    setHint('');
    onAdd?.();
  };

  return (
    <div className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] overflow-hidden" style={{ boxShadow: 'var(--shadow-sm)' }}>
      <div className="flex items-center gap-3 px-4 py-3">
        <Plus className="w-4 h-4 text-[var(--text-dim)] shrink-0" />
        <CaptureField
          value={input}
          onChange={handleChange}
          onKeyDown={e => { if (e.key === 'Enter') submit(); }}
          ariaLabel={tr('gtd.captureLabel')}
          placeholder={tr('gtd.capturePlaceholder')}
          className="w-full text-[13px] text-[var(--text)] placeholder:text-[var(--text-dim)] focus:outline-none"
        />
        {input && <button onClick={submit} className="h-7 px-3 rounded-lg bg-[var(--primary)] text-white text-[11px] font-bold hover:opacity-90">{tr('common.add')}</button>}
      </div>
      {hint && (
        <div className="px-4 pb-2.5 flex items-center gap-2">
          <Sparkles className="w-3 h-3 text-[var(--primary)]" />
          <span className="text-[10px] text-[var(--primary)]">{tr('gtd.parsed',{hint})}</span>
        </div>
      )}
      {!input && (
        <div className="px-4 pb-2.5 flex gap-2 flex-wrap">
          {['p1', 'p2', '@phone', '@computer', '#work', '30m'].map(h => (
            <button key={h} onClick={() => handleChange(input + ' ' + h)} className="px-2 py-0.5 rounded-md bg-[var(--surface-2)] text-[11px] text-[var(--text-dim)] hover:text-[var(--text-dim)] border border-[var(--border)]">{h}</button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Edit Task Drawer ──────────────────────────────────────────────────────────
// Thin wrapper keeps a stable hook count; the form (with its useState calls) only
// mounts when there's a task, so its hooks always run unconditionally.
function EditTaskModal() {
  const gtdEditTaskId = useStore(s => s.gtdEditTaskId);
  const task = useStore(s => s.gtdTasks.find(t => t.id === gtdEditTaskId));
  if (!task) return null;
  return <EditTaskForm key={task.id} task={task} />;
}

/** "15 min before" / "1 h before" / "2 d before" — the largest whole unit reads best. */
function offsetLabel(minutes: number, tr: (k: string, v?: Record<string, string | number>) => string): string {
  if (minutes === 0) return tr('rem.atTime');
  if (minutes % (24 * 60) === 0) return tr('rem.day', { n: minutes / (24 * 60) });
  if (minutes % 60 === 0) return tr('rem.hour', { n: minutes / 60 });
  return tr('rem.min', { n: minutes });
}

/** Render text with bare URLs turned into real links (G15). */
function LinkedText({ text, className }: { text: string; className?: string }) {
  // Trailing punctuation is excluded so "see https://x.com." doesn't swallow the full stop.
  const parts = text.split(/(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/g);
  return (
    <span className={className}>
      {parts.map((part, i) => /^https?:\/\//.test(part)
        ? <a key={i} href={part} target="_blank" rel="noreferrer noopener"
            className="text-[var(--primary)] underline underline-offset-2 break-all">{part}</a>
        : <span key={i}>{part}</span>)}
    </span>
  );
}

/** Blockers and related tasks for one task (G17/G19). */
function TaskLinksEditor({ task }: { task: GTDTask }) {
  const tr = useT();
  const { gtdTasks, addBlocker, removeBlocker, toggleRelated, openEditTask } = useStore();
  const [picking, setPicking] = useState<'blocker' | 'related' | null>(null);

  const blockers = (task.blockedBy ?? [])
    .map(id => gtdTasks.find(t => t.id === id))
    .filter((t): t is GTDTask => !!t);
  const blocks = blocking(task.id, gtdTasks);
  const related = (task.relatedIds ?? [])
    .map(id => gtdTasks.find(t => t.id === id))
    .filter((t): t is GTDTask => !!t);

  // Candidates exclude this task, whatever is already linked, and anything that
  // would close a dependency loop.
  const candidates = gtdTasks.filter(t =>
    t.id !== task.id && t.status !== 'trash' && !t.isArchived
    && (picking === 'blocker'
      ? !task.blockedBy?.includes(t.id) && !wouldCreateCycle(gtdTasks, task.id, t.id)
      : !task.relatedIds?.includes(t.id)));

  const chip = (item: GTDTask, onRemove: () => void, tone: string) => (
    <span key={item.id} className={`inline-flex items-center gap-1 h-7 pl-2 pr-1 rounded-lg text-[11px] max-w-full ${tone}`}>
      <button onClick={() => openEditTask(item.id)} className="truncate max-w-[160px]">{item.title}</button>
      <button onClick={onRemove} aria-label={tr('common.delete')} className="shrink-0 opacity-70 hover:opacity-100"><X className="w-3 h-3" /></button>
    </span>
  );

  const label = (text: string) => (
    <label className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{text}</label>
  );

  return (
    <div className="space-y-3">
      <div>
        {label(tr('gtd.blockedBy'))}
        <div className="flex flex-wrap gap-1.5 mb-1.5">
          {blockers.map(item => chip(item, () => removeBlocker(task.id, item.id),
            isFinished(item) ? 'bg-[var(--surface-2)] text-[var(--text-dim)] line-through' : 'bg-amber-500/12 text-amber-500'))}
        </div>
        <button onClick={() => setPicking(picking === 'blocker' ? null : 'blocker')}
          className="h-7 px-2.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text-dim)] hover:text-[var(--text)] flex items-center gap-1.5">
          <Ban className="w-3 h-3" />{tr('gtd.addBlocker')}
        </button>
      </div>

      {blocks.length > 0 && (
        <div>
          {label(tr('gtd.blocking'))}
          <div className="flex flex-wrap gap-1.5">
            {blocks.map(item => (
              <button key={item.id} onClick={() => openEditTask(item.id)}
                className="h-7 px-2 rounded-lg bg-[var(--surface-2)] text-[11px] text-[var(--text-dim)] truncate max-w-[180px]">
                {item.title}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        {label(tr('gtd.related'))}
        <div className="flex flex-wrap gap-1.5 mb-1.5">
          {related.map(item => chip(item, () => toggleRelated(task.id, item.id), 'bg-[var(--primary)]/12 text-[var(--primary)]'))}
        </div>
        <button onClick={() => setPicking(picking === 'related' ? null : 'related')}
          className="h-7 px-2.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text-dim)] hover:text-[var(--text)] flex items-center gap-1.5">
          <Link2 className="w-3 h-3" />{tr('gtd.addRelated')}
        </button>
      </div>

      {picking && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-1.5 max-h-48 overflow-y-auto">
          {candidates.length === 0
            ? <div className="text-[11px] text-[var(--text-dim)] px-2 py-1.5">{tr('gtd.noCandidates')}</div>
            : candidates.slice(0, 40).map(item => (
                <button key={item.id}
                  onClick={() => {
                    if (picking === 'blocker') addBlocker(task.id, item.id);
                    else toggleRelated(task.id, item.id);
                    setPicking(null);
                  }}
                  className="w-full h-8 px-2 rounded-lg text-left text-[12px] text-[var(--text)] hover:bg-[var(--surface)] truncate">
                  {item.title}
                </button>
              ))}
        </div>
      )}
    </div>
  );
}

/** Dated comments on a task (G9/G10). */
function TaskComments({ task }: { task: GTDTask }) {
  const tr = useT();
  const locale = useDateLocale();
  const { addComment, updateComment, deleteComment } = useStore();
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  const comments = task.comments ?? [];
  const post = () => { if (draft.trim()) { addComment(task.id, draft); setDraft(''); } };

  return (
    <div>
      <label className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider mb-2 flex items-center gap-1.5">
        <MessageSquare className="w-3 h-3" />{tr('gtd.comments')}{comments.length > 0 && ` (${comments.length})`}
      </label>
      <div className="space-y-2 mb-2">
        {comments.map(comment => (
          <div key={comment.id} className="rounded-lg bg-[var(--surface-2)] border border-[var(--border)] p-2.5">
            {editingId === comment.id ? (
              <div className="flex gap-1.5">
                <input value={editText} autoFocus onChange={e => setEditText(e.target.value)} aria-label={tr('gtd.editComment')}
                  onKeyDown={e => {
                    if (e.key === 'Enter') { updateComment(task.id, comment.id, editText); setEditingId(null); }
                    if (e.key === 'Escape') setEditingId(null);
                  }}
                  className="flex-1 h-7 rounded-md bg-[var(--surface)] border border-[var(--border)] text-[11px] text-[var(--text)] px-2 focus:outline-none" />
                <button onClick={() => { updateComment(task.id, comment.id, editText); setEditingId(null); }}
                  className="h-7 px-2 rounded-md bg-[var(--primary)] text-white text-[10px] font-bold">{tr('common.save')}</button>
              </div>
            ) : (
              <>
                <LinkedText text={comment.text} className="block text-[12px] text-[var(--text)] leading-relaxed break-words" />
                <div className="flex items-center gap-2 mt-1.5">
                  <span className="text-[10px] text-[var(--text-dim)]">
                    {format(parseISO(comment.createdAt), 'd MMM, HH:mm', { locale })}
                    {comment.updatedAt && ` · ${tr('gtd.commentEdited')}`}
                  </span>
                  <button onClick={() => { setEditingId(comment.id); setEditText(comment.text); }}
                    className="ml-auto text-[10px] font-bold text-[var(--text-dim)] hover:text-[var(--text)]">{tr('gtd.editTask')}</button>
                  <button onClick={() => deleteComment(task.id, comment.id)} aria-label={tr('gtd.commentDelete')}
                    className="text-[var(--text-dim)] hover:text-red-400"><Trash2 className="w-3 h-3" /></button>
                </div>
              </>
            )}
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <input value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => e.key === 'Enter' && post()}
          placeholder={tr('gtd.addComment')} aria-label={tr('gtd.addComment')}
          className="flex-1 h-8 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text)] px-2 focus:outline-none placeholder:text-[var(--text-dim)]" />
        <button onClick={post} disabled={!draft.trim()} aria-label={tr('gtd.addComment')}
          className="h-8 px-2.5 rounded-lg bg-[var(--border)] text-[var(--text-dim)] hover:text-[var(--text)] disabled:opacity-40"><Plus className="w-3.5 h-3.5" /></button>
      </div>
    </div>
  );
}

/** The editable shape of a task — also what an autosaved draft stores (A27). */
function taskFormValues(task: GTDTask) {
  return {
    title: task.title, notes: task.notes || '', dueDate: task.dueDate || '',
    startDate: task.startDate || '', deadline: task.deadline || '', priority: task.priority,
    context: (task.context || '') as TaskContext | '', duration: task.durationMinutes || 0,
    energy: task.energyLevel as string || 'any', status: task.status,
    subtasks: task.subtasks || [], projectId: task.projectId || '', scheduledDate: task.scheduledDate || '',
    recurrenceRule: taskRule(task) ?? null,
    remindAt: task.remindAt ? task.remindAt.slice(0, 16) : '', dueTime: task.dueTime || '',
    reminders: task.reminders || [], tagsStr: (task.tags || []).map(t => `#${t}`).join(' '),
  };
}
type TaskFormValues = ReturnType<typeof taskFormValues>;

function EditTaskForm({ task }: { task: GTDTask }) {
  const tr = useT();
  const { updateTask, processTask, closeEditTask, projects, lang, schedulePrefs, taskDrafts, saveTaskDraft, clearTaskDraft } = useStore();
  const weekStartsOn = schedulePrefs.weekStartsOn ?? 1;

  const saved = taskFormValues(task);
  const savedKey = JSON.stringify(saved);
  // A27: a draft from a previous visit wins over the stored task, so text typed
  // before the app was closed is still there. A draft that no longer differs
  // from the task (someone else edited it in the meantime) is ignored.
  const restored = useRef((() => {
    const raw = taskDrafts[task.id];
    if (!raw || raw === savedKey) return null;
    try {
      const parsed = JSON.parse(raw) as TaskFormValues;
      return parsed && typeof parsed.title === 'string' ? parsed : null;
    } catch { return null; }
  })());
  const start = restored.current ?? saved;

  const [title, setTitle] = useState(start.title);
  const [notes, setNotes] = useState(start.notes);
  const [dueDate, setDueDate] = useState(start.dueDate);
  const [startDate, setStartDate] = useState(start.startDate);
  const [deadline, setDeadline] = useState(start.deadline);
  const [priority, setPriority] = useState<Priority>(start.priority);
  const [context, setContext] = useState<TaskContext | ''>(start.context);
  const [duration, setDuration] = useState(start.duration);
  const [energy, setEnergy] = useState<string>(start.energy);
  const [status, setStatus] = useState<GTDStatus>(start.status);
  const [newSub, setNewSub] = useState('');
  const [subtasks, setSubtasks] = useState(start.subtasks);
  const [projectId, setProjectId] = useState(start.projectId);
  const [scheduledDate, setScheduledDate] = useState(start.scheduledDate);
  const [recurrenceRule, setRecurrenceRule] = useState<RecurrenceRule | null>(start.recurrenceRule);
  const [remindAt, setRemindAt] = useState(start.remindAt);
  const [dueTime, setDueTime] = useState(start.dueTime);
  const [reminders, setReminders] = useState<number[]>(start.reminders);
  const [tagsStr, setTagsStr] = useState(start.tagsStr);
  const [isPrivate, setIsPrivate] = useState(!!task.private);
  const [draftNotice, setDraftNotice] = useState(!!restored.current);
  const selectedProject = projects.find(project => project.id === projectId);
  const projectHelpId = `task-project-help-${task.id}`;
  const titleLength = textLength(title);
  const titleEmpty = !title.trim();
  const initialDraft = useRef(savedKey);
  const draftKey = JSON.stringify({ title, notes, dueDate, startDate, deadline, priority, context, duration, energy, status, subtasks, projectId, scheduledDate, recurrenceRule, remindAt, dueTime, reminders, tagsStr });
  const dirty = draftKey !== initialDraft.current;

  // Autosave. The confirm dialog below still governs a deliberate discard; this
  // covers everything that never asks — a killed app, a back gesture, a reload.
  useEffect(() => {
    if (dirty) saveTaskDraft(task.id, draftKey);
    else clearTaskDraft(task.id);
  }, [draftKey, dirty, task.id, saveTaskDraft, clearTaskDraft]);

  const discardDraft = () => {
    const values = taskFormValues(task);
    setTitle(values.title); setNotes(values.notes); setDueDate(values.dueDate);
    setStartDate(values.startDate); setDeadline(values.deadline); setPriority(values.priority);
    setContext(values.context); setDuration(values.duration); setEnergy(values.energy);
    setStatus(values.status); setSubtasks(values.subtasks); setProjectId(values.projectId);
    setScheduledDate(values.scheduledDate); setRecurrenceRule(values.recurrenceRule);
    setRemindAt(values.remindAt); setDueTime(values.dueTime); setReminders(values.reminders);
    setTagsStr(values.tagsStr);
    setDraftNotice(false);
    clearTaskDraft(task.id);
  };

  // Closing keeps the draft, so there is nothing to warn about on the way out.
  // Abandoning the edit is the explicit "discard" button in the draft banner.
  const requestClose = () => closeEditTask();

  const save = () => {
    if (titleEmpty) return;
    updateTask(task.id, {
      title: clampText(title.trim(), TITLE_MAX),
      notes: clampText(notes, NOTES_MAX),
      dueDate: dueDate || undefined,
      startDate: startDate || undefined,
      deadline: deadline || undefined,
      priority,
      context: context as TaskContext || undefined,
      durationMinutes: duration || undefined,
      energyLevel: energy as any,
      projectId: projectId || undefined,
      project: undefined,
      scheduledDate: scheduledDate || undefined,
      subtasks,
      recurrenceRule: recurrenceRule || undefined,
      recurring: undefined,
      recurFromCompletion: undefined,
      remindAt: remindAt || undefined,
      dueTime: dueDate && dueTime ? dueTime : undefined,
      reminders: dueDate && reminders.length ? reminders : undefined,
      tags: tagsStr.split(/[\s,]+/).map(s => s.replace(/^#/, '').trim()).filter(Boolean),
      private: isPrivate || undefined,
    });
    if (status !== task.status) processTask(task.id, status);
    clearTaskDraft(task.id);
    closeEditTask();
  };

  const addSub = () => {
    if (!newSub.trim()) return;
    setSubtasks(s => [...s, { id: createId('subtask'), title: newSub.trim(), done: false }]);
    setNewSub('');
  };

  return (
    <Drawer open={true} onClose={requestClose} width="lg" title={tr('gtd.editTask')} subtitle={task.title} noPadding>

        <div className="p-5 space-y-4">
          {/* A27: says where the typing went, and offers the way back out. */}
          {(draftNotice || dirty) && (
            <div role="status" className="flex items-center justify-between gap-2 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] px-3 py-2">
              <span className="text-[11px] text-[var(--text-dim)]">{draftNotice ? tr('gtd.draftRestored') : tr('gtd.draftSaved')}</span>
              <button onClick={discardDraft} className="text-[11px] font-bold text-[var(--text-dim)] hover:text-red-400 shrink-0">{tr('gtd.discardChanges')}</button>
            </div>
          )}
          <input value={title} onChange={e => setTitle(clampText(e.target.value, TITLE_MAX))} maxLength={TITLE_MAX}
            aria-label={tr('gtd.taskTitle')} aria-invalid={titleEmpty} aria-describedby={`task-title-help-${task.id}`}
            className={`w-full bg-transparent text-[var(--text)] text-[16px] font-semibold focus:outline-none border-b pb-2 ${titleEmpty ? 'border-red-400' : 'border-[var(--border)]'}`}
            placeholder={tr('gtd.taskTitle')} />
          <div id={`task-title-help-${task.id}`} className="flex items-center justify-between gap-2 -mt-3">
            {/* A28: the reason Save is disabled has to be visible, not guessed at. */}
            <span className="text-[11px] text-red-400">{titleEmpty ? tr('gtd.titleRequired') : ''}</span>
            {/* A29: the counter appears only once the limit is in sight. */}
            {titleLength >= TITLE_MAX - 40 && (
              <span className={`text-[10px] mono shrink-0 ${titleLength >= TITLE_MAX ? 'text-red-400' : 'text-[var(--text-dim)]'}`}>{titleLength}/{TITLE_MAX}</span>
            )}
          </div>

          {/* Row 1: Priority + Status */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{tr('gtd.priority')}</label>
              <div className="flex gap-1.5">
                {([1,2,3,4] as Priority[]).map(p => (
                  <button key={p} onClick={() => setPriority(p)} aria-label={`${tr('gtd.priority')} ${p}`} aria-pressed={priority===p} className={`h-7 px-2.5 rounded-lg text-[11px] font-bold border transition-all ${priority===p ? 'border-transparent' : 'border-[var(--border)] text-[var(--text-dim)] hover:text-[var(--text)]'}`} style={priority===p?{background:PRIORITY_CONFIG[p].bg,color:PRIORITY_CONFIG[p].color,borderColor:PRIORITY_CONFIG[p].color+'50'}:{}}>
                    {PRIORITY_CONFIG[p].label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{tr('gtd.statusLabel')}</label>
              <SelectMenu value={status} onChange={(v) => setStatus(v as GTDStatus)} size="sm" ariaLabel={tr('gtd.statusLabel')}
                options={ASSIGNABLE_STATUSES.map(value => ({
                  value,
                  label: tr(value === 'someday-maybe' ? 'gtd.status.other' : STATUS_CONFIG[value].label),
                }))} />
            </div>
          </div>

          {/* Row 2: Due Date + Duration + Context */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor={`task-due-${task.id}`} className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{tr('gtd.dueDate')}</label>
              <input id={`task-due-${task.id}`} type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} className="w-full h-8 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text)] px-2 focus:outline-none" />
              <div className="flex gap-1 mt-1.5 flex-wrap">
                {([[tr('common.today'), 0], [tr('common.tomorrow'), 1], [tr('gtd.nextWeek'), 7]] as [string, number][]).map(([label, off]) => {
                  const d = new Date(); d.setDate(d.getDate() + off);
                  const key = format(d, 'yyyy-MM-dd');
                  const a = dueDate === key;
                  return <button key={off} type="button" onClick={() => setDueDate(a ? '' : key)}
                    className={`h-6 px-2 rounded-md text-[10px] font-bold transition-colors ${a ? 'bg-[var(--primary)]/15 text-[var(--primary)]' : 'bg-[var(--surface-2)] text-[var(--text-dim)] hover:text-[var(--text)]'}`}>{label}</button>;
                })}
              </div>
              {/* A14: an hour is optional — "due Friday" must stay expressible. */}
              {dueDate && (
                <input type="time" value={dueTime} onChange={e => setDueTime(e.target.value)}
                  aria-label={tr('gtd.dueTime')}
                  className="w-full h-8 mt-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text)] px-2 focus:outline-none" />
              )}
            </div>
            <div>
              <label htmlFor={`task-duration-${task.id}`} className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{tr('gtd.durationMin')}</label>
              <input id={`task-duration-${task.id}`} type="number" value={duration||''} onChange={e => setDuration(Number(e.target.value))} placeholder="30" className="w-full h-8 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text)] px-2 focus:outline-none" />
              {/* Read-only: the timer owns this number, so an editable field
                  would only let the estimate and the record drift apart. */}
              {!!task.actualMinutes && (
                <div className="text-[10px] text-[var(--text-dim)] mt-1">
                  {tr('gtd.actualTime')}: <span className="mono text-[var(--text)]">{fmtDur(task.actualMinutes, lang)}</span>
                </div>
              )}
            </div>
            <div>
              <label className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{tr('gtd.context')}</label>
              <SelectMenu value={context} onChange={(v) => setContext(v as TaskContext)} ariaLabel={tr('gtd.context')}
                options={[{ value: '', label: tr('gtd.none') }, ...Object.entries(CONTEXT_CONFIG).map(([k,v]) => ({ value: k, label: tr(v.label) }))]} />
            </div>
          </div>

          {/* Project + Scheduled date */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{tr('gtd.projectName')}</label>
              <SelectMenu value={projectId} onChange={setProjectId}
                ariaLabel={tr('gtd.projectSelection', { project: selectedProject?.title || tr('gtd.noProject') })}
                ariaDescribedBy={projectHelpId}
                options={[
                  { value: '', label: tr('gtd.noProject') },
                  ...projects.filter(project => project.status === 'active' || project.id === projectId).map(project => ({
                    value: project.id,
                    label: project.status === 'archived' ? tr('gtd.archivedProject', { project: project.title }) : project.title,
                  })),
                ]} />
              <p id={projectHelpId} className="mt-1.5 text-[10px] leading-relaxed text-[var(--text-dim)]">
                {selectedProject?.status === 'archived' ? tr('gtd.archivedProjectHint') : tr('gtd.projectAssignmentHint')}
              </p>
            </div>
            <div>
              <label htmlFor={`task-scheduled-${task.id}`} className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{tr('gtd.scheduledDate')}</label>
              <input id={`task-scheduled-${task.id}`} type="date" value={scheduledDate} onChange={e => setScheduledDate(e.target.value)} className="w-full h-8 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text)] px-2 focus:outline-none" />
            </div>
          </div>

          {/* A15 start date + A16 hard deadline — both optional, both distinct
              from the due date the task is planned for. */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`task-start-${task.id}`} className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{tr('gtd.startDate')}</label>
              <input id={`task-start-${task.id}`} type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="w-full h-8 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text)] px-2 focus:outline-none" />
              <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--text-dim)]">{tr('gtd.startDateHint')}</p>
            </div>
            <div>
              <label htmlFor={`task-deadline-${task.id}`} className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{tr('gtd.deadline')}</label>
              <input id={`task-deadline-${task.id}`} type="date" value={deadline} onChange={e => setDeadline(e.target.value)} className="w-full h-8 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text)] px-2 focus:outline-none" />
              <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--text-dim)]">
                {deadline && dueDate && deadline < dueDate ? tr('gtd.deadlineBeforeDue') : tr('gtd.deadlineHint')}
              </p>
            </div>
          </div>

          {/* Tags */}
          <div>
            <label htmlFor={`task-tags-${task.id}`} className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{tr('gtd.tags')}</label>
            <input id={`task-tags-${task.id}`} value={tagsStr} onChange={e => setTagsStr(e.target.value)} placeholder={tr('gtd.tagsPlaceholder')} className="w-full h-8 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text)] px-2 focus:outline-none placeholder:text-[var(--text-dim)]" />
          </div>

          {/* I13 — a task that should not appear on the home screen. */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[12px] font-medium text-[var(--text)]">{tr('gtd.private')}</div>
              <p className="text-[10px] text-[var(--text-dim)] leading-relaxed mt-0.5">{tr('gtd.privateHint')}</p>
            </div>
            <button type="button" role="switch" aria-checked={isPrivate} aria-label={tr('gtd.private')}
              onClick={() => setIsPrivate(v => !v)}
              className={`hit w-12 h-7 rounded-full p-0.5 transition-colors shrink-0 ${isPrivate ? 'bg-[var(--primary)]' : 'bg-[var(--surface-2)] border border-[var(--border)]'}`}>
              <span aria-hidden="true" className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${isPrivate ? 'translate-x-5' : ''}`} />
            </button>
          </div>

          {/* Energy */}
          <div>
            <div>
              <label className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{tr('gtd.energyLevel')}</label>
              <div className="flex gap-1.5 flex-wrap">
                {Object.entries(ENERGY_CONFIG).map(([k,v]) => (
                  <button key={k} onClick={() => setEnergy(k)} className={`h-7 px-2.5 rounded-lg text-[10px] border transition-all ${energy===k?'bg-[var(--primary)]/20 border-[var(--primary)]/50 text-[var(--primary)]':'border-[var(--border)] text-[var(--text-dim)] hover:text-[var(--text)]'}`}>
                    {v.icon} {tr(v.label)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Repeat */}
          <RecurrenceEditor
            value={recurrenceRule}
            onChange={setRecurrenceRule}
            anchorDate={dueDate || scheduledDate || task.createdAt.slice(0, 10)}
            weekStartsOn={weekStartsOn}
          />

          {/* Reminders — several relative offsets plus one absolute (C2/C3) */}
          <div>
            <label className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{tr('gtd.reminders')}</label>
            {!dueDate
              ? <div className="text-[11px] text-[var(--text-dim)]">{tr('rem.needsDate')}</div>
              : <div className="flex gap-1.5 flex-wrap">
                  {REMINDER_OFFSETS.map(offset => {
                    const on = reminders.includes(offset);
                    return (
                      <button key={offset} type="button" role="checkbox" aria-checked={on}
                        onClick={() => setReminders(list => on ? list.filter(x => x !== offset) : [...list, offset].sort((a, b) => a - b))}
                        className={`h-7 px-2.5 rounded-lg text-[10px] font-bold border transition-colors ${on
                          ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                          : 'bg-[var(--surface-2)] text-[var(--text-dim)] border-[var(--border)]'}`}>
                        {offsetLabel(offset, tr)}
                      </button>
                    );
                  })}
                </div>}
            <div className="mt-2">
              <label className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider mb-1.5 flex items-center justify-between">
                {tr('gtd.reminder')}
                {remindAt && <button onClick={() => setRemindAt('')} className="text-[9px] text-[var(--text-dim)] hover:text-red-400 normal-case">{tr('gtd.reminderClear')}</button>}
              </label>
              <input type="datetime-local" value={remindAt} onChange={e => setRemindAt(e.target.value)}
                aria-label={tr('gtd.reminder')}
                className="w-full h-8 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text)] px-2 focus:outline-none" />
            </div>
          </div>

          {/* Subtasks */}
          <div>
            <label className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-2">{tr('gtd.subtasks')}</label>
            <div className="space-y-1.5 mb-2">
              {subtasks.map((st, i) => (
                <div key={st.id} className="flex items-center gap-1.5">
                  <button onClick={() => setSubtasks(s => s.map((x,j) => j===i ? {...x,done:!x.done} : x))}
                    role="checkbox" aria-checked={st.done} aria-label={st.title}>
                    {st.done ? <CheckCircle2 className="w-4 h-4 text-emerald-500" /> : <Circle className="w-4 h-4 text-[var(--border)]" />}
                  </button>
                  <span className={`flex-1 min-w-0 truncate text-[12px] ${st.done?'line-through text-[var(--text-dim)]':'text-[var(--text)]'}`}>{st.title}</span>
                  <button onClick={() => setSubtasks(s => moveSubtask(s, i, i - 1))} disabled={i === 0}
                    aria-label={tr('gtd.moveUp')} className="text-[var(--border)] hover:text-[var(--text)] disabled:opacity-30 shrink-0">
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button onClick={() => setSubtasks(s => moveSubtask(s, i, i + 1))} disabled={i === subtasks.length - 1}
                    aria-label={tr('gtd.moveDown')} className="text-[var(--border)] hover:text-[var(--text)] disabled:opacity-30 shrink-0">
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button onClick={() => { save(); useStore.getState().promoteSubtask(task.id, st.id); }}
                    aria-label={tr('gtd.promoteSubtask')} title={tr('gtd.promoteSubtask')}
                    className="text-[var(--border)] hover:text-[var(--primary)] shrink-0">
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => setSubtasks(s => s.filter((_,j) => j!==i))} aria-label={tr('common.delete')} className="shrink-0"><X className="w-3 h-3 text-[var(--border)] hover:text-red-400" /></button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input value={newSub} onChange={e => setNewSub(e.target.value)} onKeyDown={e => e.key==='Enter'&&addSub()} aria-label={tr('gtd.addSubtask')} placeholder={tr('gtd.addSubtask')} className="flex-1 h-7 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text)] px-2 focus:outline-none" />
              <button onClick={addSub} aria-label={tr('gtd.addSubtask')} className="h-7 px-2 rounded-lg bg-[var(--border)] text-[var(--text-dim)] hover:text-[var(--text)]"><Plus className="w-3.5 h-3.5" /></button>
            </div>
          </div>

          {/* Notes */}
          <div>
            <label htmlFor={`task-notes-${task.id}`} className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider block mb-1.5">{tr('gtd.notes')}</label>
            <textarea id={`task-notes-${task.id}`} value={notes} onChange={e => setNotes(clampText(e.target.value, NOTES_MAX))} maxLength={NOTES_MAX} rows={3} placeholder={tr('gtd.notesPlaceholder')} className="w-full rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text)] px-3 py-2 focus:outline-none resize-none placeholder:text-[var(--text-dim)]" />
            {textLength(notes) >= NOTES_MAX - 200 && (
              <div className={`text-[10px] mono text-right mt-1 ${textLength(notes) >= NOTES_MAX ? 'text-red-400' : 'text-[var(--text-dim)]'}`}>{textLength(notes)}/{NOTES_MAX}</div>
            )}
            {/* G15: URLs in the note are clickable rather than dead text. */}
            {notes && <LinkedText text={notes} className="mt-1.5 block text-[11px] text-[var(--text-dim)] leading-relaxed break-words" />}
          </div>

          <TaskLinksEditor task={task} />
          <TaskComments task={task} />
        </div>

        <div className="mt-4 pt-4 border-t border-[var(--surface-2)] flex gap-2">
          <button onClick={requestClose} className="flex-1 h-10 rounded-xl border border-[var(--border)] text-[12px] text-[var(--text-dim)] hover:bg-[var(--surface-2)]">{tr('common.cancel')}</button>
          <button onClick={save} disabled={titleEmpty} className="flex-1 h-10 rounded-xl bg-[var(--primary)] text-white text-[12px] font-bold disabled:opacity-40 disabled:cursor-not-allowed">{tr('gtd.saveChanges')}</button>
        </div>
    </Drawer>
  );
}

// ─── Weekly Review Modal ─────────────────────────────────────────────────────
// ─── AI inbox triage modal ──────────────────────────────────────────────────
function InboxTriageModal({ open, onClose, inboxTasks }: { open: boolean; onClose: () => void; inboxTasks: GTDTask[] }) {
  const tr = useT();
  const dfLocale = useDateLocale();
  const { goals, lang, updateTask, processTask } = useStore();
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [suggestions, setSuggestions] = useState<TriageSuggestion[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  useBackClose(open, onClose);

  const load = async () => {
    setState('loading');
    try {
      const res = await requestInboxTriage(inboxTasks, goals, lang);
      setSuggestions(res);
      setChecked(Object.fromEntries(res.map(s => [s.id, true])));
      setState('ready');
    } catch {
      setState('error');
    }
  };
  useEffect(() => { if (open) load(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null;

  const statusLabel = (s: TriageSuggestion['status']) => tr('gtd.status.' + s);
  const apply = () => {
    for (const s of suggestions) {
      if (!checked[s.id]) continue;
      updateTask(s.id, {
        priority: s.priority,
        dueDate: s.dueDate,
        scheduledDate: s.status === 'scheduled' ? s.dueDate : undefined,
      });
      processTask(s.id, s.status);
    }
    hapticSuccess();
    onClose();
  };
  const appliedCount = suggestions.filter(s => checked[s.id]).length;

  return (
    <Drawer open={true} onClose={onClose} width="lg" title={tr('it.title')} subtitle={tr('it.subtitle', { n: inboxTasks.length })}>
      {state === 'loading' && <div className="text-[13px] text-[var(--text-dim)] text-center py-10 animate-pulse">{tr('it.loading')}</div>}
      {state === 'error' && (
        <div className="text-center py-8">
          <div className="text-[13px] text-[var(--text-dim)] mb-3">{tr('wr.error')}</div>
          <button onClick={load} className="h-9 px-4 rounded-xl border border-[var(--border)] text-[12px] font-bold text-[var(--text)]">{tr('gw.retry')}</button>
        </div>
      )}
      {state === 'ready' && (
        <>
          <div className="space-y-2 mb-4">
            {suggestions.map(s => {
              const task = inboxTasks.find(t => t.id === s.id);
              if (!task) return null;
              const goal = s.goalId ? goals.find(g => g.id === s.goalId) : undefined;
              const on = !!checked[s.id];
              return (
                <button key={s.id} onClick={() => setChecked(c => ({ ...c, [s.id]: !on }))}
                  className={`w-full text-left rounded-xl border p-3 transition-colors ${on ? 'border-[var(--primary)]/40 bg-[var(--primary)]/[.05]' : 'border-[var(--border)] bg-[var(--surface)] opacity-55'}`}>
                  <div className="flex items-start gap-2.5">
                    <div className={`w-5 h-5 rounded-md border grid place-items-center shrink-0 mt-0.5 ${on ? 'bg-[var(--primary)] border-[var(--primary)]' : 'border-[var(--border)]'}`}>
                      {on && <Check className="w-3.5 h-3.5 text-white" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-bold text-[var(--text)] leading-tight">{task.title}</div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px] font-bold">
                        <span className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[var(--text)]">P{s.priority}</span>
                        <span className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[var(--text)]">{statusLabel(s.status)}</span>
                        {s.dueDate && <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-500">{format(parseISO(s.dueDate), 'd MMM', { locale: dfLocale })}</span>}
                        {goal && <span className="px-1.5 py-0.5 rounded" style={{ background: `${goal.color}1a`, color: goal.color }}>{goal.emoji} {goal.title}</span>}
                      </div>
                      {s.reason && <div className="text-[11px] text-[var(--text-dim)] mt-1.5 leading-snug">{s.reason}</div>}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
          <button onClick={apply} disabled={appliedCount === 0}
            className="w-full h-11 rounded-xl bg-[var(--primary)] text-white text-[13px] font-bold disabled:opacity-40">
            {tr('it.apply', { n: appliedCount })}
          </button>
        </>
      )}
    </Drawer>
  );
}

function WeeklyReviewModal() {
  const tr = useT();
  const { weeklyReviewOpen, closeWeeklyReview, gtdTasks, sessions, habits, goals, lang } = useStore();
  const [step, setStep] = useState(0);
  const setGTDFilter = useStore(s => s.setGTDFilter);
  const [ai, setAi] = useState<{ state: 'idle' | 'loading' | 'error' } | { state: 'done'; review: WeeklyReviewText }>({ state: 'idle' });
  if (!weeklyReviewOpen) return null;

  const runAiReview = async () => {
    setAi({ state: 'loading' });
    try {
      const review = await requestWeeklyReview(collectWeekStats(sessions, gtdTasks, habits, goals), lang, useStore.getState().userProfile);
      setAi({ state: 'done', review });
    } catch {
      setAi({ state: 'error' });
    }
  };

  const steps = [
    { title: tr('gtd.review1t'), desc: tr('gtd.review1d'), filter: 'inbox', done: gtdTasks.filter(t=>t.status==='inbox').length === 0 },
    { title: tr('gtd.review2t'), desc: tr('gtd.review2d'), filter: 'next-action', done: false },
    { title: tr('gtd.review3t'), desc: tr('gtd.review3d'), filter: 'scheduled', done: false },
    { title: tr('gtd.review5t'), desc: tr('gtd.review5d'), filter: 'other', done: false },
    { title: tr('gtd.review6t'), desc: tr('gtd.review6d'), filter: 'today', done: false },
  ];

  const goToStepModule = (filterId: string) => {
    setGTDFilter(filterId);
    closeWeeklyReview();
    setStep(0);
  };

  return (
    <Drawer open={true} onClose={closeWeeklyReview} width="lg" title={tr('gtd.weeklyReview')} subtitle={tr('gtd.reviewStep',{n:step+1,total:steps.length})}>
      {/* AI week summary */}
      <div className="mb-5 rounded-2xl border border-[var(--primary)]/25 bg-[var(--primary)]/[.06] p-4">
        {ai.state === 'idle' && (
          <button onClick={runAiReview} className="w-full h-10 rounded-xl bg-[var(--primary)] text-white text-[12px] font-bold flex items-center justify-center gap-1.5">
            <Sparkles className="w-4 h-4" />{tr('wr.aiButton')}
          </button>
        )}
        {ai.state === 'loading' && <div className="text-[12px] text-[var(--text-dim)] text-center py-2 animate-pulse">{tr('wr.loading')}</div>}
        {ai.state === 'error' && (
          <div className="text-center py-1">
            <div className="text-[12px] text-[var(--text-dim)] mb-2">{tr('wr.error')}</div>
            <button onClick={runAiReview} className="h-8 px-3 rounded-lg border border-[var(--border)] text-[11px] font-bold text-[var(--text)]">{tr('gw.retry')}</button>
          </div>
        )}
        {ai.state === 'done' && (
          <div className="space-y-3">
            <p className="text-[13px] text-[var(--text)] leading-relaxed">{ai.review.summary}</p>
            {([['wr.wins', ai.review.wins, 'text-emerald-500'], ['wr.concerns', ai.review.concerns, 'text-amber-500'], ['wr.suggestions', ai.review.suggestions, 'text-[var(--primary)]']] as const).map(([key, items, color]) => items.length > 0 && (
              <div key={key}>
                <div className={`text-[10px] font-bold uppercase tracking-wider mb-1 ${color}`}>{tr(key)}</div>
                <ul className="space-y-1">{items.map((x, i) => <li key={i} className="text-[12px] text-[var(--text)] leading-snug flex gap-1.5"><span className="text-[var(--text-dim)]">·</span>{x}</li>)}</ul>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="space-y-1 mb-5">{steps.map((_s, i) => <div key={i} className={`h-1 rounded-full ${i <= step ? 'bg-emerald-500' : 'bg-[var(--border)]'}`} style={{width: `${100/steps.length}%`}}/>)}</div>
      <div className="space-y-3">
        {steps.map((s, i) => (
          <div key={i} className={`flex items-start gap-3 p-4 rounded-xl border transition-all ${i === step ? 'border-emerald-500/30 bg-emerald-500/5' : i < step ? 'border-[var(--border)] opacity-40' : 'border-[var(--surface-2)] opacity-60'}`}>
            <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${i < step ? 'bg-emerald-500 border-emerald-500' : i === step ? 'border-emerald-500' : 'border-[var(--border)]'}`}>
              {i < step && <Check className="w-3 h-3 text-black" />}
            </div>
            <div className="flex-1">
              <div className="font-semibold text-[var(--text)] text-[13px]">{s.title}</div>
              <div className="text-[11px] text-[var(--text-dim)] mt-0.5">{s.desc}</div>
              {s.done && i === step && <div className="text-[10px] text-emerald-400 mt-1">{tr('gtd.alreadyClear')}</div>}
            </div>
            {i === step && (
              <div className="flex gap-2 shrink-0">
                <button onClick={() => goToStepModule(s.filter)} className="h-8 px-3 rounded-lg border border-emerald-500/40 text-emerald-400 text-[11px] font-bold hover:bg-emerald-500/10 transition-colors">{tr('gtd.open')}</button>
                <button onClick={() => {
                  if (step < steps.length - 1) setStep(step + 1);
                  else { closeWeeklyReview(); setStep(0); }
                }} className="h-8 px-4 rounded-lg bg-emerald-500 text-black text-[11px] font-bold">
                  {step === steps.length - 1 ? tr('gtd.reviewDone') : tr('gtd.next')}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </Drawer>
  );
}

// ─── Main GTD View (Content Only) ───────────────────────────────────────────
// Sorted task lists live on the second level. The first level is Inbox triage.
const SORTED_TABS: { id: string; label: string; icon: any; color: string }[] = [
  { id: 'inbox',         label: 'gtd.status.inbox',        icon: Inbox,      color: '#22c55e' },
  { id: 'today',         label: 'gtd.todayBucket',        icon: Sun,         color: '#f59e0b' },
  { id: 'upcoming',      label: 'gtd.upcoming',           icon: CalendarClock,color: '#8b5cf6' },
  { id: 'next-action',   label: 'gtd.status.next-action', icon: Zap,         color: '#eab308' },
  { id: 'scheduled',     label: 'gtd.status.scheduled',   icon: Calendar,    color: '#3b82f6' },
  { id: 'other',         label: 'gtd.status.other',       icon: Layers,      color: '#64748b' },
  { id: 'done',          label: 'gtd.status.done',        icon: CheckCircle2,color: '#22c55e' },
];

type TriageDestination = 'today' | 'other' | 'next-action' | 'inbox' | 'scheduled';

const SWIPE_HINT_KEY = 'nebulla-swipe-hint-dismissed';

/** How many task cards to mount at once (K21/T2); more arrive as you scroll. */
const LIST_PAGE = 60;

export function GTDView({ onBack }: { onBack?: () => void }) {
  const tr = useT();
  const dfLocale = useDateLocale();
  const [swipeHintVisible, setSwipeHintVisible] = useState(() => {
    try { return !localStorage.getItem(SWIPE_HINT_KEY); } catch { return false; }
  });
  const dismissSwipeHint = () => {
    setSwipeHintVisible(false);
    try { localStorage.setItem(SWIPE_HINT_KEY, '1'); } catch { /* private mode */ }
  };
  const {
    gtdTasks, projects, gtdFilter, setGTDFilter, activeContext, setActiveContext,
    searchQuery, setSearchQuery, openWeeklyReview, listPrefs, setListPrefs,
    processTask, deleteTask, toggleTodayFocus, scheduleFromTask, updateTask,
  } = useStore();
  const sortBy = listPrefs.sortBy;
  const sortDir = listPrefs.sortDir;
  const setSortBy = (value: typeof sortBy) => setListPrefs({ sortBy: value });
  const setSortDir = (update: (current: typeof sortDir) => typeof sortDir) =>
    setListPrefs({ sortDir: update(listPrefs.sortDir) });
  const [priorityFilter, setPriorityFilter] = useState<'all' | Priority>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const allTags = Array.from(new Set(gtdTasks.filter(t => isOpen(t)).flatMap(t => t.tags || []))).sort();
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showDeferred, setShowDeferred] = useState(false);
  // Q19: long lists are easy to fall down and tedious to climb back up.
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [visibleCount, setVisibleCount] = useState(LIST_PAGE);
  const moreRef = useRef<HTMLDivElement>(null);
  // Only count what actually narrows the list, so the badge never claims a
  // filter is on when the view is showing everything.
  const activeFilterCount = [
    activeContext !== 'all',
    priorityFilter !== 'all',
    tagFilter !== 'all',
    !!searchQuery,
  ].filter(Boolean).length;
  useBackClose(filtersOpen, () => setFiltersOpen(false));
  useBackClose(selecting, () => { setSelecting(false); setSelectedIds([]); });
  // A task manager starts with a recognisable list, not a gesture tutorial.
  // Inbox is the default destination used by Todoist, Reminders and To Do.
  const [viewMode, setViewMode] = useState<'inbox' | 'lists'>('lists');
  const tabsRef = useRef<HTMLDivElement>(null);
  const viewSwipeStart = useRef<{ x: number; y: number } | null>(null);
  const viewSwipeAxis = useRef<'h' | 'v' | null>(null);
  const [viewSwipeDx, setViewSwipeDx] = useState(0);
  const triageStart = useRef<{ x: number; y: number } | null>(null);
  const triageAxis = useRef<'h' | 'v' | null>(null);
  const [triageDx, setTriageDx] = useState(0);
  const [triageDy, setTriageDy] = useState(0);
  const [triageFx, setTriageFx] = useState<{ destination: TriageDestination; x: number; y: number; color: string } | null>(null);
  const triageFxTimer = useRef<number | null>(null);
  const [aiTriageOpen, setAiTriageOpen] = useState(false);

  const allContexts = ['all', ...Object.keys(CONTEXT_CONFIG)];
  const selectedCount = selectedIds.length;
  const currentBucketIndex = Math.max(0, SORTED_TABS.findIndex(b => b.id === gtdFilter));
  const rawTasks = gtdTasks
    .filter(t => t.status === 'inbox' && !t.processedAt && !t.isArchived)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const triageTask = rawTasks[0];
  const otherStatuses: GTDStatus[] = ['someday-maybe'];
  const todayDate = todayKey();
  const upcomingEnd = format(addDays(new Date(), 7), 'yyyy-MM-dd');
  // A15: a task that becomes actionable inside the window belongs in the
  // look-ahead list even without a due date — its start date is its date.
  const upcomingKey = (t: GTDTask) => t.scheduledDate || t.dueDate || t.startDate;
  const deferredCount = gtdTasks.filter(t => isOpen(t) && isDeferred(t, todayDate)).length;
  const triageFxColors: Record<TriageDestination, string> = {
    today: '#f59e0b',
    other: '#64748b',
    'next-action': '#eab308',
    inbox: '#10b981',
    scheduled: '#3b82f6',
  };

  // Count helper for the bucket tabs
  const bucketCount = (id: string) => {
    const activeTasks = gtdTasks
      .filter(t => isOpen(t))
      // A15: a task waiting for its start date is not work you can pick up now,
      // so it must not inflate the badge on Today or Next either.
      .filter(t => !isDeferred(t, todayDate));
    if (id === 'today') return activeTasks.filter(t => t.status !== 'scheduled' && (hasTodayFocus(t, todayDate) || dueTodayOrOverdue(t) || t.status === 'doing')).length;
    if (id === 'upcoming') return activeTasks.filter(t => { const date = upcomingKey(t); return !!date && date >= todayDate && date <= upcomingEnd; }).length;
    if (id === 'other') return activeTasks.filter(t => otherStatuses.includes(t.status)).length;
    if (id === 'next-action') return activeTasks.filter(t => t.status === 'next-action' && !hasTodayFocus(t, todayDate) && !dueTodayOrOverdue(t)).length;
    return activeTasks.filter(t => t.status === id).length;
  };

  // ── Filtered tasks ────────────────────────────────────────────────────────
  const filtered = gtdTasks
    .filter(t => (t.status !== 'trash' && !isFinished(t)) || gtdFilter === 'done' || gtdFilter === 'trash')
    .filter(t => {
      if (gtdFilter === 'today') return t.status !== 'scheduled' && (hasTodayFocus(t, todayDate) || dueTodayOrOverdue(t) || t.status === 'doing');
      if (gtdFilter === 'upcoming') { const date = upcomingKey(t); return !!date && date >= todayDate && date <= upcomingEnd; }
      // A20: the Completed tab is where finished work goes — abandoned included,
      // otherwise cancelling a task would make it vanish from every list at once.
      if (gtdFilter === 'done') return isFinished(t);
      if (gtdFilter === 'other') return otherStatuses.includes(t.status);
      if (gtdFilter === 'next-action') return t.status === 'next-action' && !hasTodayFocus(t, todayDate) && !dueTodayOrOverdue(t);
      return t.status === gtdFilter;
    })
    // A15: deferred tasks stay out of the action lists until their start date.
    // They stay visible in Upcoming (which is for looking ahead), in search, and
    // behind the "show deferred" switch — hidden is not the same as lost.
    .filter(t => gtdFilter === 'upcoming' || showDeferred || !!searchQuery || !isDeferred(t, todayDate))
    .filter(t => gtdFilter === 'today' || activeContext === 'all' || t.context === activeContext)
    .filter(t => gtdFilter === 'today' || priorityFilter === 'all' || t.priority === priorityFilter)
    .filter(t => gtdFilter === 'today' || tagFilter === 'all' || (t.tags || []).includes(tagFilter))
    .filter(t => !searchQuery || matchTask(t, parseSearchQuery(searchQuery), projects))
    .sort((a, b) => {
      if (gtdFilter === 'scheduled' || gtdFilter === 'upcoming') {
        // Upcoming view groups by date — always chronological (Things-style)
        const ad = a.scheduledDate || a.dueDate || '9999', bd = b.scheduledDate || b.dueDate || '9999';
        if (ad !== bd) return ad.localeCompare(bd);
        return a.priority - b.priority;
      }
      // E13: pinned tasks sit above everything, regardless of the sort in force.
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      const dir = sortDir === 'desc' ? -1 : 1;
      if (sortBy === 'priority') return (a.priority - b.priority) * dir;
      if (sortBy === 'name') return a.title.localeCompare(b.title) * dir;
      if (sortBy === 'due') {
        // Undated tasks stay at the bottom in both directions: they are not
        // "the furthest away", they simply have no date to order by.
        if (!a.dueDate) return 1; if (!b.dueDate) return -1;
        return a.dueDate.localeCompare(b.dueDate) * dir;
      }
      return b.createdAt.localeCompare(a.createdAt) * dir;
    });

  // Date-group headers for the Scheduled (upcoming) list
  const taskDateKey = (t: GTDTask) => upcomingKey(t) || '';
  const dateGroupLabel = (key: string): string => {
    if (!key) return tr('gtd.noDate');
    const d = parseISO(key);
    if (isToday(d)) return tr('common.today');
    if (isTomorrow(d)) return tr('common.tomorrow');
    if (key < todayStr()) return tr('gtd.overdueLabel');
    return format(d, 'EEEE, MMM d', { locale: dfLocale });
  };

  const projectGroups = Array.from(filtered.reduce((acc, task) => {
    const name = projects.find(project => project.id === task.projectId)?.title || task.project?.trim() || tr('gtd.noProject');
    const current = acc.get(name) || { total: 0, next: 0, scheduled: 0 };
    current.total += 1;
    if (task.status === 'next-action') current.next += 1;
    if (task.status === 'scheduled') current.scheduled += 1;
    acc.set(name, current);
    return acc;
  }, new Map<string, { total: number; next: number; scheduled: number }>()).entries());

  // B14: in the day lists, overdue items are pulled to the top as their own
  // group; everywhere else the chosen sort stays untouched.
  const overdueSplit = (gtdFilter === 'today' || gtdFilter === 'next-action') && filtered.some(t => isOverdue(t)) && filtered.some(t => !isOverdue(t));
  const overdueInList = filtered.filter(t => isOverdue(t));
  const listed = overdueSplit ? [...overdueInList, ...filtered.filter(t => !isOverdue(t))] : filtered;
  // K21/T2: a backlog of a thousand tasks used to mount a thousand animated
  // cards before the first one could be read. Render a screenful at a time and
  // extend as the end approaches — the list still scrolls as one list, but the
  // work is proportional to what has actually been looked at.
  const shown = listed.slice(0, visibleCount);
  // Grow the rendered slice as its end comes into view, and start over whenever
  // the list itself changes — a new filter should not inherit the old depth.
  useEffect(() => { setVisibleCount(LIST_PAGE); }, [gtdFilter, searchQuery, activeContext, priorityFilter, tagFilter, viewMode]);
  useEffect(() => {
    const sentinel = moreRef.current;
    if (!sentinel) return;
    const io = new IntersectionObserver(
      entries => { if (entries.some(e => e.isIntersecting)) setVisibleCount(n => n + LIST_PAGE); },
      { root: scrollRef.current, rootMargin: '600px 0px' },
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, [visibleCount, listed.length]);
  const doneTasks = gtdTasks.filter(t => t.status === 'done');
  const todayFocusTasks = gtdTasks.filter(t => hasTodayFocus(t, todayDate) && isOpen(t));
  const inboxCount = gtdTasks.filter(t => t.status === 'inbox').length;
  const nextCount = gtdTasks.filter(t => t.status === 'next-action').length;
  const statusConf = STATUS_CONFIG[gtdFilter as GTDStatus] || STATUS_CONFIG.other;
  const toggleSelected = (id: string) => setSelectedIds(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]);
  const selectedTaskIds = selectedIds.filter(id => gtdTasks.some(t => t.id === id && t.status !== 'trash'));
  const clearSelection = () => setSelectedIds([]);
  const runBulk = (action: 'done' | 'next-action' | 'today' | 'tomorrow' | 'trash') => {
    selectedTaskIds.forEach(id => {
      if (action === 'today') toggleTodayFocus(id);
      else if (action === 'tomorrow') processTask(id, 'next-action', { dueDate: format(addDays(new Date(), 1), 'yyyy-MM-dd'), scheduledDate: undefined, todayFocusDate: undefined, isTodayFocus: undefined });
      else if (action === 'trash') deleteTask(id);
      else processTask(id, action, action === 'next-action' ? { dueDate: undefined, todayFocusDate: undefined, isTodayFocus: undefined } : undefined);
    });
    clearSelection();
    setSelecting(false);
  };
  // A26. Both keep the selection alive: filing a batch and then re-prioritising
  // the same batch is one thought, not two trips through the checkboxes.
  const bulkSetProject = (value: string) => {
    if (!value) return;
    selectedTaskIds.forEach(id => updateTask(id, { projectId: value === 'none' ? undefined : value, project: undefined }));
  };
  const bulkSetPriority = (value: string) => {
    if (!value) return;
    selectedTaskIds.forEach(id => updateTask(id, { priority: Number(value) as Priority }));
  };
  const goToBucket = (nextIndex: number) => {
    const next = SORTED_TABS[nextIndex];
    if (!next || next.id === gtdFilter) return;
    setGTDFilter(next.id);
    clearSelection();
    setSelecting(false);
  };
  const commitTriageTask = (destination: TriageDestination) => {
    if (!triageTask) return;
    if (destination === 'today') {
      processTask(triageTask.id, 'inbox', { todayFocusDate: todayDate, isTodayFocus: undefined, dueDate: todayDate });
    } else if (destination === 'other') {
      processTask(triageTask.id, 'someday-maybe');
    } else if (destination === 'next-action') {
      processTask(triageTask.id, 'next-action', { dueDate: undefined, todayFocusDate: undefined, isTodayFocus: undefined });
    } else if (destination === 'scheduled') {
      processTask(triageTask.id, 'scheduled', { scheduledDate: todayDate, dueDate: undefined, todayFocusDate: undefined, isTodayFocus: undefined });
      scheduleFromTask(triageTask.title, triageTask.durationMinutes || 60, triageTask.id);
    } else {
      processTask(triageTask.id, destination);
    }
    setTriageDx(0);
    setTriageDy(0);
  };
  const processTriageTask = (destination: TriageDestination, releaseX = triageDx, releaseY = triageDy) => {
    if (!triageTask || triageFx) return;
    setTriageFx({ destination, x: releaseX, y: releaseY, color: triageFxColors[destination] });
    if (triageFxTimer.current) window.clearTimeout(triageFxTimer.current);
    triageFxTimer.current = window.setTimeout(() => {
      commitTriageTask(destination);
      setTriageFx(null);
      triageFxTimer.current = null;
    }, 680);
  };
  const onTriageTouchStart = (e: React.TouchEvent) => {
    triageStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    triageAxis.current = null;
  };
  const onTriageTouchMove = (e: React.TouchEvent) => {
    if (!triageStart.current) return;
    const dx = e.touches[0].clientX - triageStart.current.x;
    const dy = e.touches[0].clientY - triageStart.current.y;
    if (triageAxis.current === null) triageAxis.current = Math.abs(dx) > Math.abs(dy) + 4 ? 'h' : 'v';
    setTriageDx(Math.max(-130, Math.min(130, dx)));
    setTriageDy(Math.max(-130, Math.min(130, dy)));
  };
  const onTriageTouchEnd = () => {
    if (!triageStart.current) return;
    if (triageAxis.current === 'h' && Math.abs(triageDx) > 72) {
      processTriageTask(triageDx > 0 ? 'next-action' : 'other', triageDx, triageDy);
    } else if (triageAxis.current === 'v' && Math.abs(triageDy) > 72) {
      processTriageTask(triageDy < 0 ? 'today' : 'inbox', triageDx, triageDy);
    }
    triageStart.current = null;
    triageAxis.current = null;
    setTriageDx(0);
    setTriageDy(0);
  };

  useEffect(() => {
    return () => {
      if (triageFxTimer.current) window.clearTimeout(triageFxTimer.current);
    };
  }, []);
  const onViewTouchStart = (e: React.TouchEvent) => {
    if (viewMode !== 'lists') return;
    const target = e.target as HTMLElement;
    if (target.closest('button,input,textarea,a,[role="button"],[role="listbox"],[data-no-tab-swipe]')) return;
    viewSwipeStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    viewSwipeAxis.current = null;
    setViewSwipeDx(0);
  };
  const onViewTouchMove = (e: React.TouchEvent) => {
    if (!viewSwipeStart.current) return;
    const dx = e.touches[0].clientX - viewSwipeStart.current.x;
    const dy = e.touches[0].clientY - viewSwipeStart.current.y;
    if (viewSwipeAxis.current === null) viewSwipeAxis.current = Math.abs(dx) > Math.abs(dy) + 8 ? 'h' : 'v';
    if (viewSwipeAxis.current !== 'h') return;
    setViewSwipeDx(Math.max(-90, Math.min(90, dx)));
  };
  const onViewTouchEnd = () => {
    if (!viewSwipeStart.current) return;
    if (viewSwipeAxis.current === 'h' && Math.abs(viewSwipeDx) > 64) {
      // Swipe left moves the user visually to the right; swipe right moves back left.
      goToBucket(viewSwipeDx < 0 ? Math.min(currentBucketIndex + 1, SORTED_TABS.length - 1) : Math.max(currentBucketIndex - 1, 0));
    }
    viewSwipeStart.current = null;
    viewSwipeAxis.current = null;
    setViewSwipeDx(0);
  };

  useEffect(() => {
    tabsRef.current?.querySelector<HTMLElement>(`[data-bucket-id="${gtdFilter}"]`)?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [gtdFilter]);

  useEffect(() => {
    if (viewMode !== 'lists') return;
    if (gtdFilter === 'all') setGTDFilter('inbox');
    if (gtdFilter === 'someday-maybe') setGTDFilter('other');
  }, [gtdFilter, setGTDFilter, viewMode]);

  const openSortedLists = () => {
    setViewMode('lists');
    if (!SORTED_TABS.some(t => t.id === gtdFilter)) setGTDFilter('today');
  };
  return (
    <div className="flex flex-col h-full w-full bg-[var(--bg)]">
      {/* Header */}
      <div className="px-4 md:px-8 py-5 md:py-6 border-b border-[var(--surface-2)] shrink-0 bg-[var(--bg)]">
        <div className="space-y-5">
          <div className="flex items-center gap-4 min-w-0">
            {onBack && <button
              onClick={onBack}
              className="hit w-10 h-10 rounded-xl bg-[var(--surface)] border border-[var(--border)] grid place-items-center text-[var(--text-dim)] hover:text-[var(--text)] shrink-0"
              aria-label={tr('bottomNav.stats')}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>}
            <div className="min-w-0 flex-1 pr-1">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="display text-[22px] md:text-[32px] text-[var(--text)] truncate" style={{ lineHeight: 1.12 }}>
                  {viewMode === 'inbox' ? tr('gtd.status.inbox') : gtdFilter === 'today' ? tr('gtd.todaysFocus') : gtdFilter === 'upcoming' ? tr('gtd.upcoming') : tr(statusConf.label)}
                </h1>
                <span className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] text-[12px] text-[var(--text-dim)] font-medium border border-[var(--border)] shrink-0 ml-1">
                  {tr('gtd.tasksCount',{n:viewMode === 'inbox' ? rawTasks.length : filtered.length})}
                </span>
              </div>
            </div>
          </div>

          {/* Bucket tabs (GTD lists) */}
          {viewMode === 'lists' && <div ref={tabsRef} className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1" data-no-tab-swipe>
          {SORTED_TABS.map(b => {
            const Ic = b.icon;
            const a = gtdFilter === b.id;
            const cnt = bucketCount(b.id);
            return (
              <button key={b.id} data-bucket-id={b.id} onClick={() => setGTDFilter(b.id)}
                className={`relative h-9 px-3 rounded-xl text-[12px] font-medium flex items-center gap-2 shrink-0 transition-colors ${a ? 'text-[var(--text)]' : 'text-[var(--text-dim)] hover:text-[var(--text)]'}`}>
                {a && <motion.span layoutId="gtd-tab-pill" transition={{ type: 'spring', stiffness: 480, damping: 38 }}
                  className="absolute inset-0 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]" />}
                <Ic className="relative w-3.5 h-3.5" style={{ color: a ? b.color : undefined }} />
                <span className="relative">{tr(b.label)}</span>
                {cnt > 0 && (
                  <span className="relative text-[11px] font-bold px-1.5 py-0.5 rounded-md" style={{ color: a ? b.color : 'var(--text-mute)', background: a ? `${b.color}20` : 'var(--surface-2)' }}>{cnt}</span>
                )}
              </button>
            );
          })}
          </div>}

          {viewMode === 'lists' && <div className="flex items-center gap-3">
          {/* Search */}
          <div className="flex-1 flex items-center gap-2 h-10 rounded-xl bg-[var(--surface)] border border-[var(--border)] px-4 focus-within:border-[var(--border)] transition-colors">
            <Search className="w-4 h-4 text-[var(--text-dim)]" />
            <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)} aria-label={tr('gtd.searchPlaceholder')} placeholder={tr('gtd.searchPlaceholder')} className="flex-1 bg-transparent text-[13px] text-[var(--text)] placeholder:text-[var(--text-dim)] focus:outline-none" />
            {searchQuery && <button onClick={() => setSearchQuery('')} className="text-[var(--text-dim)] hover:text-[var(--text)]"><X className="w-3.5 h-3.5" /></button>}
          </div>

            <button
              onClick={() => setFiltersOpen(v => !v)}
              aria-label={activeFilterCount ? tr('gtd.filtersActive', { n: activeFilterCount }) : tr('gtd.filters')}
              className={`relative h-10 px-3 rounded-xl border text-[12px] font-bold shrink-0 flex items-center gap-1.5 ${filtersOpen || activeFilterCount ? 'border-[var(--primary)] text-[var(--primary)] bg-[var(--primary)]/10' : 'border-[var(--border)] text-[var(--text-dim)] bg-[var(--surface)] hover:text-[var(--text)]'}`}
            >
              <SlidersHorizontal className="w-4 h-4" />{tr('gtd.filters')}
              {activeFilterCount > 0 && (
                <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--primary)] text-white text-[10px] font-extrabold grid place-items-center">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {/* A25/A26: multi-select had state and a whole action bar, but nothing
                ever turned it on — this is the switch that reaches it. */}
            <button
              onClick={() => { setSelecting(v => !v); clearSelection(); }}
              aria-pressed={selecting}
              className={`h-10 px-3 rounded-xl border text-[12px] font-bold shrink-0 flex items-center gap-1.5 ${selecting ? 'border-[var(--primary)] text-[var(--primary)] bg-[var(--primary)]/10' : 'border-[var(--border)] text-[var(--text-dim)] bg-[var(--surface)] hover:text-[var(--text)]'}`}
            >
              <CheckCircle2 className="w-4 h-4" />{tr(selecting ? 'common.cancel' : 'gtd.select')}
            </button>
            <button onClick={openWeeklyReview} className="h-10 w-10 rounded-xl bg-[var(--primary)] text-white grid place-items-center shadow-sm shrink-0" aria-label={tr('gtd.weeklyReview')}>
              <Sparkles className="w-4 h-4" />
            </button>
          </div>}
          {viewMode === 'lists' && filtersOpen && (
          <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-3">
            <div className="flex items-center gap-2">
              <div className="flex-1">
                <SelectMenu value={sortBy} onChange={(v) => setSortBy(v as typeof sortBy)} ariaLabel={tr('gtd.sortPriority')}
                  options={[
                    { value: 'priority', label: tr('gtd.sortPriority') },
                    { value: 'due', label: tr('gtd.sortDue') },
                    { value: 'created', label: tr('gtd.sortCreated') },
                    { value: 'name', label: tr('gtd.sortName') },
                  ]} />
              </div>
              <button onClick={() => setSortDir(d => d === 'asc' ? 'desc' : 'asc')}
                aria-label={tr('gtd.sortDir')} title={tr(sortDir === 'asc' ? 'gtd.sortAsc' : 'gtd.sortDesc')}
                className="hit w-10 h-10 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] grid place-items-center text-[var(--text-dim)] hover:text-[var(--text)] shrink-0">
                {sortDir === 'asc' ? <ArrowUp className="w-4 h-4" /> : <ArrowDown className="w-4 h-4" />}
              </button>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto -mx-1 px-1 pb-1">
              {allContexts.map(c => {
                const conf = c !== 'all' ? CONTEXT_CONFIG[c] : null;
                const a = activeContext === c;
                return (
                  <button key={c} onClick={() => setActiveContext(c)} className={`h-8 px-3 rounded-lg text-[11px] font-medium border transition-all shrink-0 ${a ? 'bg-[var(--surface-2)] text-[var(--text)] border-[var(--border)]' : 'border-transparent text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]'}`}
                    style={a && conf ? { color: conf.color } : {}}>
                    {c === 'all' ? tr('gtd.allContexts') : tr(conf?.label || '')}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto -mx-1 px-1 pb-1">
              {(['all',1,2,3,4] as const).map(p => {
                const active = priorityFilter === p;
                const label = p === 'all' ? tr('gtd.priorityAll') : `P${p}`;
                return (
                  <button key={p} onClick={() => setPriorityFilter(p)} aria-pressed={active}
                    aria-label={p === 'all' ? tr('gtd.priorityAll') : `${tr('gtd.priority')} ${p}`}
                    className={`h-8 px-3 rounded-lg text-[11px] font-bold border shrink-0 ${active ? 'bg-[var(--surface-2)] text-[var(--text)] border-[var(--border)]' : 'border-transparent text-[var(--text-dim)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]'}`}>
                    {label}
                  </button>
                );
              })}
            </div>
            {allTags.length > 0 && <div className="flex items-center gap-1.5 overflow-x-auto -mx-1 px-1 pb-1">
              {(['all', ...allTags] as const).map(tg => {
                const active = tagFilter === tg;
                return (
                  <button key={tg} onClick={() => setTagFilter(tg)} className={`h-8 px-3 rounded-lg text-[11px] font-bold border shrink-0 ${active ? 'bg-[var(--surface-2)] text-[var(--primary)] border-[var(--border)]' : 'border-transparent text-[var(--text-dim)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]'}`}>
                    {tg === 'all' ? tr('gtd.tagsAll') : `#${tg}`}
                  </button>
                );
              })}
            </div>}
            {/* A15: hidden must not mean unreachable — the count says how many
                tasks the start dates are holding back, and this shows them. */}
            {(deferredCount > 0 || showDeferred) && (
              <button role="checkbox" aria-checked={showDeferred} onClick={() => setShowDeferred(v => !v)}
                className="w-full h-9 px-3 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-[11px] font-bold text-[var(--text-dim)] hover:text-[var(--text)] flex items-center gap-2">
                {showDeferred ? <CheckCircle2 className="w-3.5 h-3.5 text-[var(--primary)]" /> : <Circle className="w-3.5 h-3.5" />}
                {tr('gtd.showDeferred', { n: deferredCount })}
              </button>
            )}
          </div>
          )}
        </div>
      </div>

      {/* Content Area */}
      <div
        ref={scrollRef}
        data-scroll-root
        onScroll={event => setScrolled((event.target as HTMLDivElement).scrollTop > 600)}
        className="relative flex-1 overflow-y-auto px-4 md:px-8 py-4 md:py-6 max-w-5xl mx-auto w-full space-y-4"
        onTouchStart={onViewTouchStart}
        onTouchMove={onViewTouchMove}
        onTouchEnd={onViewTouchEnd}
      >
        {viewMode === 'lists' && <section className="hidden md:grid grid-cols-2 md:grid-cols-4 gap-2">
          {[
            { label: tr('gtd.status.inbox'), value: inboxCount, icon: Inbox, color: '#22c55e', action: () => setGTDFilter('inbox') },
            { label: tr('gtd.status.next-action'), value: nextCount, icon: Zap, color: '#eab308', action: () => setGTDFilter('next-action') },
            { label: tr('gtd.todaysFocus'), value: todayFocusTasks.length, icon: Sun, color: '#f59e0b', action: () => setGTDFilter('today') },
            { label: tr('gtd.status.other'), value: bucketCount('other'), icon: Layers, color: '#64748b', action: () => setGTDFilter('other') },
          ].map(item => {
            const Ic = item.icon;
            return (
              <button key={item.label} onClick={item.action} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-left flex items-center gap-3 hover:border-[var(--primary)] transition-colors">
                <span className="w-9 h-9 rounded-xl grid place-items-center shrink-0" style={{ background: `${item.color}18`, color: item.color }}><Ic className="w-4 h-4" /></span>
                <span className="min-w-0">
                  <span className="block text-[18px] font-bold text-[var(--text)] mono leading-none">{item.value}</span>
                  <span className="block text-[11px] text-[var(--text-dim)] truncate mt-1">{item.label}</span>
                </span>
              </button>
            );
          })}
        </section>}

        {viewMode === 'lists' && <div className="hidden md:block">
          <QuickCaptureBar />
        </div>}

        {viewMode === 'inbox' && (
          <section className="min-h-[430px] flex flex-col items-center justify-center">
            {triageTask ? (
              <div className="relative w-full max-w-[390px] h-[390px] mx-auto" data-no-tab-swipe>
                <button onClick={() => processTriageTask('today')} className={`absolute top-0 left-1/2 -translate-x-1/2 w-24 h-24 rounded-full border grid place-items-center text-center text-[11px] font-bold shadow-sm transition-transform ${triageFx?.destination === 'today' ? 'scale-110 ring-4 ring-amber-400/20' : 'bg-amber-500/10 border-amber-500/25 text-amber-500'}`}>
                  <span><Sun className="w-5 h-5 mx-auto mb-1" />{tr('gtd.todayBucket')}</span>
                </button>
                <button onClick={() => processTriageTask('other')} className={`absolute left-0 top-1/2 -translate-y-1/2 w-24 h-24 rounded-full border grid place-items-center text-center text-[11px] font-bold shadow-sm transition-transform ${triageFx?.destination === 'other' ? 'scale-110 ring-4 ring-slate-400/20' : 'bg-slate-500/10 border-slate-500/25 text-slate-500'}`}>
                  <span><Layers className="w-5 h-5 mx-auto mb-1" />{tr('gtd.status.other')}</span>
                </button>
                <button onClick={() => processTriageTask('next-action')} className={`absolute right-0 top-1/2 -translate-y-1/2 w-24 h-24 rounded-full border grid place-items-center text-center text-[11px] font-bold shadow-sm transition-transform ${triageFx?.destination === 'next-action' ? 'scale-110 ring-4 ring-yellow-400/20' : 'bg-yellow-500/10 border-yellow-500/25 text-yellow-500'}`}>
                  <span><Zap className="w-5 h-5 mx-auto mb-1" />{tr('gtd.status.next-action')}</span>
                </button>
                <button onClick={() => processTriageTask('inbox')} className={`absolute bottom-0 left-1/2 -translate-x-1/2 w-24 h-24 rounded-full border grid place-items-center text-center text-[11px] font-bold shadow-sm transition-transform ${triageFx?.destination === 'inbox' ? 'scale-110 ring-4 ring-emerald-400/20' : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-500'}`}>
                  <span><Inbox className="w-5 h-5 mx-auto mb-1" />{tr('gtd.status.inbox')}</span>
                </button>
                <button onClick={() => processTriageTask('scheduled')} className={`absolute right-5 top-12 w-20 h-20 rounded-full border grid place-items-center text-center text-[10px] font-bold shadow-sm transition-transform ${triageFx?.destination === 'scheduled' ? 'scale-110 ring-4 ring-blue-400/20' : 'bg-blue-500/10 border-blue-500/25 text-blue-500'}`}>
                  <span><Calendar className="w-4 h-4 mx-auto mb-1" />{tr('gtd.status.scheduled')}</span>
                </button>
                <div className="absolute inset-0 grid place-items-center pointer-events-none">
                  <div className="absolute -top-1 left-1/2 -translate-x-1/2 text-[10px] text-[var(--text-dim)] flex items-center gap-1"><ArrowUp className="w-3 h-3" />{tr('gtd.swipeToday')}</div>
                  <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 text-[10px] text-[var(--text-dim)] flex items-center gap-1"><ArrowDown className="w-3 h-3" />{tr('gtd.swipeInbox')}</div>
                  <div className="absolute left-0 top-1/2 -translate-y-1/2 -translate-x-2 text-[10px] text-[var(--text-dim)]"><ArrowLeft className="w-3 h-3 mx-auto" />{tr('gtd.swipeOther')}</div>
                  <div className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-2 text-[10px] text-[var(--text-dim)]"><ArrowRight className="w-3 h-3 mx-auto" />{tr('gtd.swipeNext')}</div>
                </div>
                {!triageFx && (
                  <div
                    onTouchStart={onTriageTouchStart}
                    onTouchMove={onTriageTouchMove}
                    onTouchEnd={onTriageTouchEnd}
                    style={{ transform: `translate(${triageDx}px, ${triageDy}px)`, transition: triageDx === 0 && triageDy === 0 ? 'transform .18s ease' : 'none' }}
                    className="absolute left-1/2 top-1/2 -ml-[74px] -mt-[74px] w-[148px] h-[148px] rounded-full bg-[var(--surface)] border border-[var(--border)] shadow-2xl p-4 flex flex-col items-center justify-center text-center touch-none"
                  >
                    <div className="text-[9px] font-bold uppercase tracking-widest text-[var(--primary)] mb-1.5">{tr('gtd.triageCard')}</div>
                    <div className="text-[14px] font-extrabold text-[var(--text)] leading-tight line-clamp-3">{triageTask.title}</div>
                    <div className="mt-2 flex flex-wrap justify-center gap-1 text-[10px] text-[var(--text-dim)]">
                      <span>P{triageTask.priority}</span>
                      {triageTask.context && <span>{triageTask.context}</span>}
                      {triageTask.durationMinutes && <span>{triageTask.durationMinutes}m</span>}
                    </div>
                  </div>
                )}
                <AnimatePresence>
                  {triageFx && (
                    <motion.div
                      initial={{ opacity: 1, scale: 1, x: triageFx.x, y: triageFx.y, rotate: 0 }}
                      animate={{ opacity: [1, 1, 0.65, 0], scale: [1, 0.9, 1.08, 0.05], rotate: [0, -1.5, 1.5, 0] }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.64, times: [0, 0.28, 0.48, 1], ease: [0.16, 1, 0.3, 1] }}
                      className="absolute left-1/2 top-1/2 -ml-[74px] -mt-[74px] w-[148px] h-[148px] rounded-full bg-[var(--surface)] border shadow-2xl p-4 flex flex-col items-center justify-center text-center touch-none pointer-events-none z-20 overflow-visible"
                      style={{
                        borderColor: `${triageFx.color}55`,
                        boxShadow: `0 0 0 1px ${triageFx.color}33, 0 18px 55px ${triageFx.color}22`,
                      }}
                    >
                      <motion.div
                        className="absolute inset-0 rounded-full border-[3px]"
                        style={{ borderColor: `${triageFx.color}55` }}
                        initial={{ scale: 0.86, opacity: 0 }}
                        animate={{ scale: [0.86, 0.86, 2.05], opacity: [0, 0.75, 0] }}
                        transition={{ duration: 0.64, times: [0, 0.32, 1], ease: 'easeOut' }}
                      />
                      <motion.div
                        className="absolute inset-7 rounded-full"
                        style={{ background: `${triageFx.color}22` }}
                        initial={{ scale: 0.65, opacity: 0 }}
                        animate={{ scale: [0.65, 0.65, 1.7], opacity: [0, 0.95, 0] }}
                        transition={{ duration: 0.58, times: [0, 0.3, 1], ease: 'easeOut' }}
                      />
                      {Array.from({ length: 14 }, (_, i) => {
                        const angle = (Math.PI * 2 * i) / 14;
                        const distance = i % 2 === 0 ? 86 : 66;
                        return (
                          <motion.span
                            key={i}
                            className="absolute left-1/2 top-1/2 w-2 h-2 rounded-full"
                            style={{ background: triageFx.color }}
                            initial={{ x: -4, y: -4, opacity: 0, scale: 0.6 }}
                            animate={{
                              x: [-4, -4, Math.cos(angle) * distance - 4],
                              y: [-4, -4, Math.sin(angle) * distance - 4],
                              opacity: [0, 1, 0],
                              scale: [0.6, 1.2, 0.35],
                            }}
                            transition={{ duration: 0.62, times: [0, 0.34, 1], ease: 'easeOut' }}
                          />
                        );
                      })}
                      <motion.div
                        className="absolute left-1/2 top-1/2 h-1.5 w-24 -ml-12 -mt-[3px] rounded-full"
                        style={{ background: triageFx.color }}
                        initial={{ opacity: 0, scaleX: 0.2, rotate: 0 }}
                        animate={{ opacity: [0, 0.8, 0], scaleX: [0.2, 1.15, 0.1], rotate: [0, 0, 8] }}
                        transition={{ duration: 0.48, times: [0, 0.42, 1], ease: 'easeOut' }}
                      />
                      <motion.div
                        className="absolute left-1/2 top-1/2 h-1.5 w-24 -ml-12 -mt-[3px] rounded-full"
                        style={{ background: triageFx.color }}
                        initial={{ opacity: 0, scaleX: 0.2, rotate: 90 }}
                        animate={{ opacity: [0, 0.75, 0], scaleX: [0.2, 1, 0.1], rotate: [90, 90, 78] }}
                        transition={{ duration: 0.48, times: [0, 0.42, 1], ease: 'easeOut' }}
                      />
                      <motion.div
                        initial={{ opacity: 1, scale: 1 }}
                        animate={{ opacity: [1, 1, 0], scale: [1, 0.96, 0.72] }}
                        transition={{ duration: 0.42, times: [0, 0.45, 1], ease: 'easeOut' }}
                        className="relative z-10"
                      >
                        <div className="text-[9px] font-bold uppercase tracking-widest text-[var(--primary)] mb-1.5">{tr('gtd.triageCard')}</div>
                        <div className="text-[14px] font-extrabold text-[var(--text)] leading-tight line-clamp-3">{triageTask.title}</div>
                      </motion.div>
                    </motion.div>
                  )}
                </AnimatePresence>
                <button onClick={() => setAiTriageOpen(true)}
                  className="hit absolute -bottom-14 left-1/2 -translate-x-1/2 h-9 px-4 rounded-xl bg-[var(--primary)]/10 border border-[var(--primary)]/25 text-[var(--primary)] text-[12px] font-bold flex items-center gap-1.5 whitespace-nowrap">
                  <Sparkles className="w-3.5 h-3.5" />{tr('it.button', { n: rawTasks.length })}
                </button>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-10 text-center max-w-md">
                <Sparkles className="w-12 h-12 text-[var(--primary)]/25 mx-auto mb-4" />
                <h3 className="text-[16px] font-bold text-[var(--text)]">{tr('gtd.triageEmpty')}</h3>
                <p className="text-[13px] text-[var(--text-dim)] mt-2">{tr('gtd.triageEmptyDesc')}</p>
                <button onClick={openSortedLists} className="mt-5 h-10 px-4 rounded-xl bg-[var(--primary)] text-white text-[12px] font-bold">{tr('gtd.sortedLists')}</button>
              </div>
            )}
          </section>
        )}

        {viewMode === 'lists' && gtdFilter === 'other' && projectGroups.length > 0 && (
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex items-center gap-2 mb-3">
              <Folder className="w-4 h-4 text-purple-400" />
              <h2 className="text-[12px] font-bold uppercase tracking-widest text-[var(--text-dim)]">{tr('gtd.projectsOverview')}</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {projectGroups.map(([name, stats]) => (
                <div key={name} className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[var(--text)] truncate">{name}</div>
                      <div className="text-[11px] text-[var(--text-dim)] mt-1">
                        {tr('gtd.projectStats', { total: stats.total, next: stats.next, scheduled: stats.scheduled })}
                      </div>
                    </div>
                    <span className="w-8 h-8 rounded-lg grid place-items-center bg-purple-500/10 text-purple-400 text-[12px] font-bold shrink-0">{stats.total}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {viewMode === 'lists' && selecting && (
          <div className="sticky top-0 z-20 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-xl flex flex-wrap items-center gap-2">
            <span className="mr-auto text-[12px] font-bold text-[var(--text)]">{tr('gtd.selectedN', { n: selectedCount })}</span>
            <button disabled={selectedCount === 0} onClick={() => runBulk('done')} className="h-8 px-3 rounded-lg bg-emerald-500/10 text-emerald-400 text-[11px] font-bold disabled:opacity-40">{tr('gtd.proc.done')}</button>
            <button disabled={selectedCount === 0} onClick={() => runBulk('next-action')} className="h-8 px-3 rounded-lg bg-amber-500/10 text-amber-400 text-[11px] font-bold disabled:opacity-40">{tr('gtd.moveNext')}</button>
            <button disabled={selectedCount === 0} onClick={() => runBulk('today')} className="h-8 px-3 rounded-lg bg-[var(--surface-2)] text-[var(--text)] text-[11px] font-bold disabled:opacity-40">{tr('gtd.focusToday')}</button>
            <button disabled={selectedCount === 0} onClick={() => runBulk('tomorrow')} className="h-8 px-3 rounded-lg bg-[var(--primary)]/10 text-[var(--primary)] text-[11px] font-bold disabled:opacity-40">{tr('gtd.toTomorrow')}</button>
            <button disabled={selectedCount === 0} onClick={() => runBulk('trash')} className="h-8 px-3 rounded-lg bg-red-500/10 text-red-400 text-[11px] font-bold disabled:opacity-40">{tr('gtd.proc.trash')}</button>
            {/* A26: the two attributes a multi-select is usually made for —
                filing a batch into a project and re-rating its priority. */}
            <div className="w-32">
              <SelectMenu value="" onChange={bulkSetProject} size="sm" ariaLabel={tr('gtd.bulkProject')}
                disabled={selectedCount === 0}
                options={[
                  { value: '', label: tr('gtd.bulkProject') },
                  { value: 'none', label: tr('gtd.noProject') },
                  ...projects.filter(project => project.status === 'active').map(project => ({ value: project.id, label: project.title })),
                ]} />
            </div>
            <div className="w-28">
              <SelectMenu value="" onChange={bulkSetPriority} size="sm" ariaLabel={tr('gtd.bulkPriority')}
                disabled={selectedCount === 0}
                options={[
                  { value: '', label: tr('gtd.bulkPriority') },
                  ...([1, 2, 3, 4] as Priority[]).map(p => ({ value: String(p), label: PRIORITY_CONFIG[p].label })),
                ]} />
            </div>
          </div>
        )}

        {/* One-time swipe hint (touch devices) */}
        {viewMode === 'lists' && filtered.length > 0 && swipeHintVisible && (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 flex items-center gap-3 md:hidden">
            <span className="text-lg shrink-0">👉</span>
            <span className="flex-1 text-[12px] text-[var(--text-dim)]">{tr('gtd.swipeHint')}</span>
            <button onClick={dismissSwipeHint} aria-label={tr('common.close')} className="w-8 h-8 grid place-items-center rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] shrink-0"><X className="w-4 h-4" /></button>
          </div>
        )}

        {/* Overdue banner — one-tap reschedule (Todoist-style "roll with the punches") */}
        {viewMode === 'lists' && gtdFilter === 'today' && !selecting && (() => {
          const overdueTasks = filtered.filter(t => isOverdue(t) && isOpen(t));
          if (overdueTasks.length === 0) return null;
          const shiftAll = (offset: number) => {
            const d = new Date(); d.setDate(d.getDate() + offset);
            const key = format(d, 'yyyy-MM-dd');
            overdueTasks.forEach(t => useStore.getState().updateTask(t.id, { dueDate: key }));
          };
          return (
            <div className="rounded-2xl border border-red-500/25 bg-red-500/5 px-4 py-3 flex flex-wrap items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span className="mr-auto text-[12px] font-semibold text-[var(--text)]">{tr('gtd.overdueN', { n: overdueTasks.length })}</span>
              <button onClick={() => shiftAll(0)} className="h-8 px-3 rounded-lg bg-[var(--surface-2)] text-[var(--text)] text-[11px] font-bold hover:bg-[var(--surface)]">{tr('gtd.toToday')}</button>
              <button onClick={() => shiftAll(1)} className="h-8 px-3 rounded-lg bg-[var(--primary)]/10 text-[var(--primary)] text-[11px] font-bold hover:bg-[var(--primary)]/20">{tr('gtd.toTomorrow')}</button>
            </div>
          );
        })()}

        {viewMode === 'lists' && gtdFilter === 'today' && filtered.length === 0 && (() => {
          const doneToday = gtdTasks.filter(t => t.status === 'done' && (t.completedAt || '').slice(0, 10) === todayStr()).length;
          if (doneToday > 0) return (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-12 text-center overflow-hidden relative">
              <motion.div initial={{ scale: 0.3 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 320, damping: 14 }} className="text-5xl mb-4">🎉</motion.div>
              {[...Array(6)].map((_, i) => (
                <motion.span key={i} className="absolute text-lg" style={{ left: `${14 + i * 14}%`, top: '18%' }}
                  initial={{ y: 0, opacity: 0 }} animate={{ y: [-6, -26], opacity: [0, 1, 0] }}
                  transition={{ duration: 1.4, delay: 0.15 + i * 0.12, repeat: Infinity, repeatDelay: 2.2 }}>
                  {['✨', '🌟', '✨', '💫', '✨', '🌟'][i]}
                </motion.span>
              ))}
              <h3 className="text-[16px] font-bold text-[var(--text)] mb-1">{tr('gtd.allDoneTitle')}</h3>
              <p className="text-[13px] text-[var(--text-dim)]">{tr('gtd.allDoneDesc', { n: doneToday })}</p>
            </motion.div>
          );
          return (
            <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-12 text-center">
              <Sun className="w-12 h-12 text-amber-500/20 mx-auto mb-4" />
              <h3 className="text-[16px] font-medium text-[var(--text)] mb-1">{tr('gtd.noFocusToday')}</h3>
              <p className="text-[13px] text-[var(--text-dim)]">{tr('gtd.noFocusDesc')}</p>
            </div>
          );
        })()}

        <AnimatePresence>
          {scrolled && (
            <motion.button key="to-top" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }}
              transition={{ duration: 0.18 }}
              onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
              aria-label={tr('gtd.scrollTop')} title={tr('gtd.scrollTop')}
              className="hit fixed bottom-24 right-5 z-30 w-11 h-11 rounded-full bg-[var(--surface)] border border-[var(--border)] grid place-items-center text-[var(--text)]"
              style={{ boxShadow: 'var(--shadow-md)' }}>
              <ArrowUp className="w-5 h-5" />
            </motion.button>
          )}
        </AnimatePresence>

        {viewMode === 'lists' && <div className="space-y-3">
          <AnimatePresence mode="popLayout" initial={false}>
          {shown.map((task, idx) => (
            <motion.div
              key={task.id}
              layout
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.2 }}
            >
            {(gtdFilter === 'scheduled' || gtdFilter === 'upcoming') && (idx === 0 || taskDateKey(task) !== taskDateKey(shown[idx - 1])) && (
              <div className="flex items-center gap-2 pt-2 pb-3 first:pt-0">
                <span className="text-[11px] font-bold text-[var(--text-dim)] uppercase tracking-wider">{dateGroupLabel(taskDateKey(task))}</span>
                <span className="flex-1 h-px bg-[var(--border)]" />
              </div>
            )}
            {/* B14: late work gets its own heading rather than sitting mixed in
                with today's, where it reads as just another item. */}
            {overdueSplit && (idx === 0 || isOverdue(task) !== isOverdue(shown[idx - 1])) && (
              <div className="flex items-center gap-2 pt-2 pb-3 first:pt-0">
                <span className={`text-[11px] font-bold uppercase tracking-wider ${isOverdue(task) ? 'text-red-400' : 'text-[var(--text-dim)]'}`}>
                  {isOverdue(task) ? tr('gtd.overdueN', { n: overdueInList.length }) : tr('gtd.dueNow')}
                </span>
                <span className="flex-1 h-px bg-[var(--border)]" />
              </div>
            )}
            <div>
              <TaskCard task={task} selecting={selecting} selected={selectedIds.includes(task.id)} onSelect={() => toggleSelected(task.id)} />
            </div>
            </motion.div>
          ))}
          </AnimatePresence>
          {visibleCount < listed.length && (
            <div ref={moreRef} aria-hidden="true" className="h-12 grid place-items-center text-[11px] text-[var(--text-dim)]">
              {tr('gtd.loadingMore')}
            </div>
          )}
        </div>}

        {viewMode === 'lists' && filtered.length === 0 && gtdFilter !== 'today' && (
          <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-12 text-center mt-8">
            <div className="text-4xl mb-3 opacity-50">{gtdFilter === 'inbox' ? '🎉' : '📭'}</div>
            <h3 className="text-[16px] font-medium text-[var(--text)] mb-1">
              {gtdFilter === 'inbox' ? tr('gtd.inboxZero') : tr('gtd.listEmpty')}
            </h3>
            <p className="text-[13px] text-[var(--text-dim)]">
              {gtdFilter === 'inbox' ? tr('gtd.inboxZeroDesc') : tr('gtd.noMatch')}
            </p>
          </div>
        )}

        {/* Completed section */}
        {viewMode === 'lists' && gtdFilter === 'done' && doneTasks.length > 0 && (
          <details className="group mt-8">
            <summary className="flex items-center gap-2 py-3 cursor-pointer text-[12px] text-[var(--text-dim)] hover:text-[var(--text)] list-none border-t border-[var(--surface-2)]">
              <ChevronRight className="w-4 h-4 group-open:rotate-90 transition-transform" />
              {tr('gtd.completedCount',{n:doneTasks.length})}
            </summary>
            <div className="mt-4 space-y-2 opacity-60">
              {doneTasks.slice(0, 5).map(t => <TaskCard key={t.id} task={t} compact />)}
            </div>
          </details>
        )}
      </div>

      {/* Modals & Widgets */}
      <EditTaskModal />
      <WeeklyReviewModal />
      <InboxTriageModal open={aiTriageOpen} onClose={() => setAiTriageOpen(false)} inboxTasks={rawTasks} />
      <DoTaskModal />
    </div>
  );
}

// ─── Do Task (Focus Execution) Modal ──────────────────────────────────────────
const TIMER_PRESETS = [20, 30, 60] as const;

function DoTaskModal() {
  const tr = useT();
  const { doingTaskId, gtdTasks, setDoingTask, toggleSubtask, startTimer } = useStore();
  const [mode, setMode] = useState<'choose' | 'countdown' | 'stopwatch'>('choose');
  const [minutes, setMinutes] = useState(30);

  useEffect(() => {
    setMode('choose');
    setMinutes(30);
  }, [doingTaskId]);

  if (!doingTaskId) return null;
  const task = gtdTasks.find(t => t.id === doingTaskId);
  if (!task) return null;

  const subDone = (task.subtasks || []).filter(st => st.done).length;
  const subTotal = (task.subtasks || []).length;

  const startFocus = () => {
    ensureWebNotifPermission();
    startTimer({
      mode: mode === 'stopwatch' ? 'stopwatch' : 'countdown',
      targetMinutes: mode === 'stopwatch' ? 1 : minutes,
      linkType: 'task',
      linkId: task.id,
      label: task.title,
    });
    setDoingTask(null);
  };

  return (
    <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
      <div className="w-full max-w-lg bg-[var(--surface)] rounded-3xl border border-[var(--border)] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-6 border-b border-[var(--surface-2)] flex items-center justify-between">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-emerald-400">
            <Target className="w-3.5 h-3.5" /> {tr('gtd.focusMode')}
          </div>
          <button onClick={() => setDoingTask(null)} className="text-[var(--text-dim)] hover:text-[var(--text)]"><X className="w-4 h-4" /></button>
        </div>

        {/* Task summary */}
        <div className="p-6 text-center border-b border-[var(--surface-2)]">
          <div className="mb-2 flex items-center justify-center gap-2">
            <div className={`w-2 h-2 rounded-full ${PRIORITY_CONFIG[task.priority]?.dot}`} />
            <span className="text-[11px] text-[var(--text-dim)]">{PRIORITY_CONFIG[task.priority]?.label} · {task.context || '@anywhere'} · ~{task.durationMinutes || 25}{tr('common.minShort')}</span>
          </div>
          <h2 className="text-[22px] font-bold text-[var(--text)] leading-tight px-4">{task.title}</h2>
          {task.notes && <p className="text-[12px] text-[var(--text-dim)] mt-2 px-4">{task.notes}</p>}
        </div>

        {/* Mode chooser */}
        <div className="p-4">
          {mode === 'choose' ? (
            <div className="grid grid-cols-2 gap-3">
              <button onClick={() => setMode('countdown')} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left hover:border-[var(--primary)] transition-colors">
                <Hourglass className="w-5 h-5 text-[var(--primary)] mb-3" />
                <div className="text-[15px] font-bold text-[var(--text)]">{tr('timer.modeTimer')}</div>
                <div className="text-[12px] text-[var(--text-dim)] mt-1">{tr('gtd.modeTimerDesc')}</div>
              </button>
              <button onClick={() => setMode('stopwatch')} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left hover:border-[var(--primary)] transition-colors">
                <Timer className="w-5 h-5 text-[var(--primary)] mb-3" />
                <div className="text-[15px] font-bold text-[var(--text)]">{tr('timer.modeStopwatch')}</div>
                <div className="text-[12px] text-[var(--text-dim)] mt-1">{tr('gtd.modeStopwatchDesc')}</div>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {mode === 'countdown' ? (
                <div>
                  <div className="flex items-center justify-center gap-4 mb-3">
                    <button onClick={() => setMinutes(v => Math.max(5, v - 5))} aria-label={`${tr('common.decrease')} — ${tr('timer.minutes')}`} className="w-11 h-11 rounded-2xl grid place-items-center bg-[var(--surface-2)] text-[var(--text)] active:scale-90 transition-transform"><Minus className="w-5 h-5" /></button>
                    <div className="text-center min-w-[88px]">
                      <div className="text-[34px] font-bold text-[var(--text)] mono leading-none tabular-nums">{minutes}</div>
                      <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mt-1">{tr('timer.minutes')}</div>
                    </div>
                    <button onClick={() => setMinutes(v => Math.min(180, v + 5))} aria-label={`${tr('common.increase')} — ${tr('timer.minutes')}`} className="w-11 h-11 rounded-2xl grid place-items-center bg-[var(--surface-2)] text-[var(--text)] active:scale-90 transition-transform"><Plus className="w-5 h-5" /></button>
                  </div>
                  <div className="flex justify-center gap-2 flex-wrap">
                    {TIMER_PRESETS.map((p) => (
                      <button key={p} onClick={() => setMinutes(p)} aria-pressed={minutes === p}
                        aria-label={`${p} ${tr('timer.minutes')}`}
                        className={`h-8 px-4 rounded-full text-[12px] font-bold transition-colors ${minutes === p ? 'bg-[var(--primary)] text-white' : 'bg-[var(--surface-2)] text-[var(--text-dim)] hover:text-[var(--text)]'}`}>{p}m</button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-4 text-center">
                  <Timer className="w-7 h-7 mx-auto text-[var(--primary)] mb-2" />
                  <div className="text-[14px] font-bold text-[var(--text)]">{tr('timer.modeStopwatch')}</div>
                  <div className="text-[12px] text-[var(--text-dim)] mt-1">{tr('gtd.stopwatchHint')}</div>
                </div>
              )}
            </div>
          )}

          {/* Subtasks checklist */}
          {subTotal > 0 && (
            <div className="text-left bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 mb-2">
              <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider mb-3">{tr('gtd.checklist',{done:subDone,total:subTotal})}</div>
              <div className="space-y-2">
                {task.subtasks!.map(st => (
                  <button key={st.id} onClick={() => toggleSubtask(task.id, st.id)} className="flex items-center gap-2.5 w-full text-left">
                    {st.done ? <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> : <Circle className="w-4 h-4 text-[var(--border)] shrink-0" />}
                    <span className={`text-[13px] ${st.done ? 'line-through text-[var(--text-dim)]' : 'text-[var(--text)]'}`}>{st.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="p-4 border-t border-[var(--surface-2)] flex gap-2">
          <button onClick={() => { setDoingTask(null); }} className="flex-1 h-11 rounded-xl border border-[var(--border)] text-[12px] text-[var(--text-dim)] hover:bg-[var(--surface-2)]">{tr('gtd.pauseExit')}</button>
          <button onClick={() => setMode('choose')} className={`h-11 px-4 rounded-xl bg-[var(--surface-2)] text-[12px] text-[var(--text)] font-bold hover:bg-[var(--border)] flex items-center gap-1.5 ${mode === 'choose' ? 'opacity-40 pointer-events-none' : ''}`}>
            <Timer className="w-4 h-4" />{tr('common.back')}
          </button>
          <button onClick={startFocus} disabled={mode === 'choose'} className="flex-1 h-11 rounded-xl bg-emerald-500 text-black text-[12px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-40">
            <Check className="w-4 h-4" />{tr('timer.startBtn')}
          </button>
        </div>
      </div>
    </div>
  );
}
