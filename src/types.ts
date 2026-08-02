export type Category =
  | 'language' | 'reading' | 'sport' | 'course' | 'creative'
  | 'career' | 'personal' | 'home' | 'finance' | 'social'
  | 'writing' | 'music' | 'meditation' | 'health';

export type AppView =
  | 'dashboard' | 'goals' | 'projects' | 'week' | 'inbox' | 'habits' | 'progress' | 'manager' | 'statistics'
  | 'architect' | 'planner' | 'archive' | 'settings';

/**
 * Look-and-feel and formatting choices (section M).
 *
 * Everything here is presentation only: nothing in this object changes what the
 * data means, so a bad value can never corrupt a task or a session.
 */
/** Actions a task-card swipe can be bound to (K18). */
export type SwipeAction = 'complete' | 'delete' | 'today' | 'tomorrow' | 'someday' | 'none';

export interface UiPrefs {
  /** True black surfaces for OLED screens (M4). Only bites in the dark theme. */
  amoled: boolean;
  /** Accent colour key from ACCENTS, or 'default' (M6). */
  accent: string;
  /** Text scale multiplier: 0.9 / 1 / 1.15 / 1.3 (M7). */
  fontScale: number;
  /** List density (M8). */
  density: 'comfortable' | 'compact';
  /** Suppress animation beyond what the OS already asks for (M18). */
  reduceMotion: boolean;
  /** Vibration feedback on taps and completions (M17). */
  haptics: boolean;
  /** Clock format; 'auto' follows the interface language (M10). */
  clock: 'auto' | '12h' | '24h';
  /** Date order; 'auto' follows the interface language (M11). */
  dateFormat: 'auto' | 'dmy' | 'mdy' | 'ymd';
  /** What a swipe across a task card does (K18). */
  swipeRight: SwipeAction;
  swipeLeft: SwipeAction;
  /** Which screen the app opens on (M12). */
  startView: 'home' | 'calendar' | 'manage';
  /** Hour at which a new day begins, 0-6. A late-night session before this hour
   *  still counts as the previous day (M13). */
  dayStartHour: number;
}

export type SessionType = 'regular' | 'checkpoint' | 'catchup' | 'intensive';
export type SessionStatus = 'planned' | 'confirmed' | 'done' | 'skipped';

export interface Milestone {
  id: string;
  title: string;
  targetValue: number;
  done: boolean;
}

export interface Goal {
  id: string;
  title: string;
  subtitle?: string;
  category: Category;
  emoji: string;
  color: string;
  deadline?: string;
  priority: number;
  totalHoursEstimated: number;
  hoursPerWeekTarget: number;
  sessionsCompleted: number;
  sessionsTotal: number;
  hoursLogged: number;
  milestones: Milestone[];
  metadata: Record<string, any>;
  aiInsight?: string;
  roadmap?: GoalRoadmap;
  nextSessionTitle?: string;
  nextSessionDate?: string;
  // ── Completion ──
  completionType?: 'hours' | 'date';   // criterion: target hours of sessions, or a target date. Default 'hours'.
  status?: 'active' | 'completed';     // default 'active'
  outcome?: 'success' | 'failed';      // set when completed
  completedAt?: string;                // ISO timestamp when marked complete
}

// ─── Goal-AI Roadmap (Feature 1) ────────────────────────────────────────────
export type GoalKind = 'learn' | 'acquire' | 'build' | 'other';
export type RoadmapDepth = 'surface' | 'medium' | 'deep';
export type RoadmapNodeKind = 'skill' | 'knowledge' | 'task' | 'milestone';
export type LocalizedText = string | Partial<Record<'en' | 'ru' | 'ja', string>>;

export interface RoadmapResource {
  label: LocalizedText;
  url?: string;
  kind?: 'video' | 'site' | 'app' | 'course' | 'book';
}
export interface RoadmapNode {
  id: string;
  title: LocalizedText;
  detail?: LocalizedText;
  resources?: RoadmapResource[];
  kind?: RoadmapNodeKind;
  done: boolean;
}
export interface RoadmapPhase {
  id: string;
  title: LocalizedText;
  summary?: LocalizedText;
  nodes: RoadmapNode[];
}
export interface GoalRoadmap {
  depth: RoadmapDepth;
  kind: GoalKind;
  phases: RoadmapPhase[];
  tips: LocalizedText[];
  generatedBy: 'ai';
  model?: string;
  createdAt: string;
  lang?: 'en' | 'ru' | 'ja';
}

export interface Session {
  id: string;
  /** Start time only — no explicit end chosen. durationMinutes then holds a
   *  nominal 60 for grid layout/engine, but UI hides the end/duration. */
  openEnd?: boolean;
  goalId: string;
  /** Optional actionable item whose time this session reserves. */
  taskId?: string;
  date: string;
  startHour: number;
  startMinute?: number;
  durationMinutes: number;
  title: string;
  description: string;
  tasks: { task: string; durationMin: number }[];
  sessionType: SessionType;
  status: SessionStatus;
  /** @deprecated superseded by `recurrenceRule`. */
  recurrence?: RecurringPattern;
  /** Structured repeat rule for the series this session belongs to. */
  recurrenceRule?: RecurrenceRule;
  seriesId?: string;               // groups sessions created from one repeat rule OR multi-day instances
  /** First date of the series — the anchor every occurrence is measured from. */
  seriesAnchor?: string;
  progressLog?: { metric: string; value: number; feeling: 'bad'|'ok'|'good'|'great'; notes?: string };
  // ── Optional calendar-style fields ──
  color?: string;                  // custom block color; overrides goal color when set
  icon?: string;                   // custom icon key (see ui/IconPicker)
  allDay?: boolean;                // all-day event (no specific time slot)
  reminderMinutes?: number;        // minutes before start to fire a local notification; undefined = none
  location?: string;
  url?: string;
  // ── Provenance when created by the multi-week AI Scheduler ──
  sourceKind?: 'goal' | 'habit' | 'task' | 'life';
  planSourceId?: string;           // originating habit/task id (separate from goalId/seriesId)
  planId?: string;                 // provenance only; unlike seriesId it does not couple deletion
}

// ── Focus timer (Pomodoro / stopwatch) ──
export type TimerMode = 'countdown' | 'stopwatch';
export interface FocusTimer {
  mode: TimerMode;
  targetMinutes: number;     // countdown length (adjustable); ignored for stopwatch
  startedAt: number;         // epoch ms of the current running stretch; 0 when paused
  accumulatedMs: number;     // elapsed time banked before the current stretch
  running: boolean;
  finished: boolean;         // countdown reached zero, awaiting user confirm/dismiss
  linkType: 'task' | 'session' | 'habit' | null;
  linkId: string | null;
  label: string;             // task/session title, for the bar + notification
}

export type GTDStatus =
  | 'inbox' | 'next-action' | 'scheduled'
  /** Work explicitly started, as opposed to merely queued (A20). */
  | 'doing'
  | 'someday-maybe' | 'done'
  /** Abandoned on purpose. Terminal like `done`, but never counted as an
   *  accomplishment — see `domain/taskStatus.ts` (A20). */
  | 'cancelled'
  | 'trash';

export type ProjectStatus = 'idea' | 'planned' | 'active' | 'waiting' | 'paused' | 'completed' | 'canceled' | 'archived';
export type ProjectHealth = 'on-track' | 'at-risk' | 'blocked' | 'unknown';
export type ProjectReviewCadence = 'none' | 'weekly' | 'biweekly' | 'monthly';

/** Colour and display name for a tag. Tags live on tasks as plain strings; this
 *  is the optional registry that gives them an appearance (E12). */
export interface TagMeta {
  /** Lowercased tag name — the key tasks are matched against. */
  name: string;
  color: string;
}

export interface Project {
  id: string;
  title: string;
  /** Optional emoji shown next to the project name (E3). */
  emoji?: string;
  /** What should become true when this finite project is finished. */
  outcome: string;
  /** Optional completion criteria that separate "done" from merely archived. */
  definitionOfDone?: string;
  color: string;
  status: ProjectStatus;
  health: ProjectHealth;
  /** Optional long-term outcome or responsibility this project contributes to. */
  goalId?: string;
  areaId?: string;
  /** When to begin work; unlike deadline this is not external pressure. */
  startDate?: string;
  /** Planned finish date. */
  targetDate?: string;
  /** Hard external finish date. */
  deadline?: string;
  reviewCadence?: ProjectReviewCadence;
  nextReviewDate?: string;
  defaultSectionId?: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
  completedAt?: string;
  archivedAt?: string;
}

export type Priority = 1 | 2 | 3 | 4; // P1=urgent, P4=none
export type EnergyLevel = 'deep' | 'medium' | 'shallow' | 'any';
export type TaskContext = '@home' | '@work' | '@phone' | '@computer' | '@errand' | '@anywhere';
/** @deprecated Flat pattern kept only so older tasks/sessions and backups still
 *  load; `RecurrenceRule` replaced it. See `domain/recurrenceRule.ts`. */
export type RecurringPattern = 'daily' | 'weekly' | 'monthly' | 'weekdays' | 'weekends' | 'custom';

export type RecurrenceFreq = 'daily' | 'weekly' | 'monthly' | 'yearly';

/**
 * A repeat rule with enough structure to express what people actually ask for
 * ("every Tue and Thu until 31 Dec", "every 3 days", "the 2nd Tuesday of the
 * month"), and to round-trip through RFC 5545 RRULE for calendar export.
 *
 * Dates are 'yyyy-MM-dd'. Weekdays are 0=Sunday … 6=Saturday, matching
 * `Date.getDay()`.
 */
export interface RecurrenceRule {
  freq: RecurrenceFreq;
  /** Repeat every N periods. Always >= 1. */
  interval: number;
  /** Weekly: which weekdays fire. Empty means "same weekday as the anchor". */
  byWeekday?: number[];
  /** Monthly: repeat on the same day number, or on the nth weekday. */
  monthlyMode?: 'monthday' | 'weekday';
  /** Monthly weekday mode: 1–4 = first–fourth, -1 = last. */
  weekdayOrdinal?: number;
  /** Last date the series may produce, inclusive. */
  until?: string;
  /** Stop after this many occurrences, counting the anchor. */
  count?: number;
  /** Count the next date from when the task was completed, not when it was due. */
  fromCompletion?: boolean;
  /** Move occurrences landing on Sat/Sun to the next weekday. */
  skipWeekends?: boolean;
  /** Occurrence dates the user skipped without ending the series. */
  exceptions?: string[];
}

/** A dated note on a task (G9/G10). */
export interface TaskComment {
  id: string;
  text: string;
  createdAt: string;
  /** Set when the text was edited after posting. */
  updatedAt?: string;
}

export interface GTDTask {
  id: string;
  /** Legacy/shortcut back-reference. Session.taskId is the canonical link. */
  sessionId?: string;
  title: string;
  description?: string;
  /** Kept off the home screen and the launcher (I13). */
  private?: boolean;
  notes?: string;
  status: GTDStatus;
  priority: Priority;
  createdAt: string;
  processedAt?: string;
  updatedAt?: string;
  durationMinutes?: number;
  dueDate?: string;
  /** Time of day the task is due, 'HH:MM'. Separate from `dueDate` so a task can
   *  be "due Friday" without pretending to know an hour. */
  dueTime?: string;
  /** Hide the task from the action lists until this date (A15). */
  startDate?: string;
  /** How many times the due date has been pushed forward (O9). Nothing was
   *  recording this, so "how often do I put this off" was unanswerable. */
  postponedCount?: number;
  /** Hard deadline, distinct from `dueDate`: the due date is when the work is
   *  planned, the deadline is when it stops being worth doing (A16). */
  deadline?: string;
  scheduledDate?: string;
  completedAt?: string;
  energyLevel?: EnergyLevel;
  /** One-off absolute reminder, ISO datetime. Set by "remind me at …" capture. */
  remindAt?: string;
  /** Relative reminders: minutes before the due datetime. 0 = at the due time.
   *  Multiple entries are allowed ("a day before" and "15 minutes before"). */
  reminders?: number[];
  context?: TaskContext;
  projectId?: string;    // operational container; Goals remain outcome-oriented
  /** @deprecated migrated to projectId; retained for older backup compatibility. */
  project?: string;
  tags?: string[];
  subtasks?: { id: string; title: string; done: boolean }[];
  /** @deprecated superseded by `recurrenceRule`; kept so old backups still load. */
  recurring?: RecurringPattern;
  /** @deprecated moved into `recurrenceRule.fromCompletion`. */
  recurFromCompletion?: boolean;
  /** Structured repeat rule. Anchored on `dueDate` (or the creation date). */
  recurrenceRule?: RecurrenceRule;
  completedPomodoros?: number;
  /** Real time booked against this task by the focus timer, in minutes.
   *  Kept separate from `durationMinutes`, which stays the up-front estimate. */
  actualMinutes?: number;
  /** When the task was moved to the trash; drives the 30-day retention purge. */
  trashedAt?: string;
  /** Dated notes attached to the task, newest last. */
  comments?: TaskComment[];
  /** Ids of tasks that must finish before this one can start (G17). */
  blockedBy?: string[];
  /** Ids of loosely related tasks. The link is written on both sides (G19). */
  relatedIds?: string[];
  /** Pinned to the top of its list, independently of priority or date. */
  pinned?: boolean;
  /** Calendar date for the My Day selection. Replaces the old permanent flag. */
  todayFocusDate?: string;
  /** @deprecated use todayFocusDate; retained only while older backups migrate. */
  isTodayFocus?: boolean;
  isArchived?: boolean;
}

// ─── Habits (routine tracker) ──────────────────────────────────────────────
export type HabitStatus = 'done' | 'failed' | 'rest' | 'partial';   // per-day outcome; 'rest' = excused skip (keeps streak); 'partial' = counter habit under target
export type HabitAnchor =
  | 'none' | 'wake' | 'morning' | 'afternoon' | 'evening' | 'sleep'
  | 'afterBreakfast' | 'afterLunch' | 'afterDinner';     // situational trigger instead of a clock time
export type HabitRecurrence = 'daily' | 'weekdays' | 'weekends' | 'weekly' | 'everyN' | 'timesPerWeek';

export interface HabitLogEntry { status: HabitStatus; count: number }

export interface HabitGroup {
  id: string;
  name: string;
  color: string;
  createdAt: string;
}

export interface Habit {
  id: string;
  title: string;
  emoji: string;               // custom completion marker
  color: string;
  anchor: HabitAnchor;         // "after waking", "after lunch", … (or 'none')
  recurrence: HabitRecurrence;
  intervalDays?: number;       // for 'everyN'
  timesPerWeek?: number;       // for 'timesPerWeek' — flexible weekly quota (e.g. 3× a week, any days)
  targetCount: number;         // quantitative target per day (default 1)
  unit?: string;               // e.g. 'glasses', 'pages'
  goalId?: string;             // link to a long-term goal (hierarchy)
  groupId?: string;            // optional routine group; the habit remains independently editable
  reminderTime?: string;       // optional daily reminder 'HH:MM'
  createdAt: string;
  archived?: boolean;
  log: Record<string, HabitLogEntry>;  // keyed by 'yyyy-MM-dd'
}

// ─── Reflection & well-being (H3) ──────────────────────────────────────────
export interface MetricDef { id: string; name: string; unit?: string }   // user-defined numeric metric (weight, sleep, …)
export interface ReflectionEntry {
  date: string;                       // 'yyyy-MM-dd' — one entry per day
  mood?: number;                      // 1..5
  note?: string;                      // free-text journal
  metrics?: Record<string, number>;   // values keyed by MetricDef.id
}

// ─── AI Scheduling Engine ───────────────────────────────────────────────
export interface LifeBlock {
  id: string;
  label: string;
  emoji: string;
  color: string;
  category: 'essential' | 'wellbeing' | 'social' | 'buffer';
  hoursPerDay: number;       // current setting
  minHours: number;
  maxHours: number;
  recommended: number;       // AI default
  enabled: boolean;
  fixedTime?: string;        // e.g. "07:00" for breakfast
  flexible: boolean;         // can AI move it?
  description: string;
}

// A user-defined fixed obligation (study, gym class, second job, …) that
// repeats on chosen weekdays and is locked busy time for every scheduler.
export interface FixedCommitment {
  id: string;
  title: string;
  emoji: string;
  start: string;             // "HH:MM"
  end: string;               // "HH:MM"
  days: number[];            // weekdays 0=Sun … 6=Sat
  enabled: boolean;
  breakStart?: string;       // optional free window inside the commitment
  breakEnd?: string;         //   (e.g. lunch break) — schedulable time
}

export interface SchedulePrefs {
  wakeTime: string;          // "06:30"
  sleepTime: string;         // "23:00"
  fasting: boolean;          // skip meals
  fastingType?: string;      // "16:8" | "full-day" | "ramadan"
  workStart: string;
  workEnd: string;
  hasWork: boolean;
  workBreakStart?: string;   // optional break inside work hours (free window)
  workBreakEnd?: string;
  productivityPeak: 'morning' | 'afternoon' | 'evening';
  weekStartsOn: 0 | 1;        // 0 = Sunday, 1 = Monday
  lifeBlocks: LifeBlock[];
  commitments: FixedCommitment[];   // user-defined fixed obligations
  provider?: string;          // active SchedulerProvider id; default 'rule-based'
}

export interface GeneratedBlock {
  id: string;
  title: string;
  emoji: string;
  color: string;
  startMinutes: number;      // minutes from 00:00
  durationMinutes: number;
  type: 'goal' | 'task' | 'habit' | 'essential' | 'wellbeing' | 'social' | 'buffer' | 'work';
  sourceKind?: 'goal' | 'habit' | 'task' | 'life';   // where the block came from (for commit)
  sourceId?: string;         // goal id / habit id / task id
  status: 'proposed' | 'accepted' | 'rejected';
  locked?: boolean;
  reasoning?: string;        // why AI placed it here
}

export interface GeneratedDay {
  date: string;
  blocks: GeneratedBlock[];
}

// ─── Multi-week AI Scheduler ────────────────────────────────────────────
export type PlanHorizon = '1w' | '2w' | '3w' | '4w';   // selectable week → month

export type PlanIntensity = 'light' | 'balanced' | 'intense';

export interface PlanOptions {
  includeGoals: boolean;
  includeHabits: boolean;
  includeRecurring: boolean;
  includeTasks: boolean;
  intensity?: PlanIntensity;   // how packed the schedule should be (default 'balanced')
  instructions?: string;       // free-text wishes passed to the AI ("keep evenings free", …)
}

export interface PlanInput {
  range: { start: string; end: string };   // ISO 'yyyy-MM-dd', inclusive
  prefs: SchedulePrefs;
  goals: Goal[];
  habits: Habit[];
  tasks: GTDTask[];
  sessions: Session[];         // existing calendar sessions — treated as busy time
  options: PlanOptions;
  lang: 'en' | 'ru' | 'ja';
  profile?: { focus: string[]; struggles: string[]; sleep: string; age?: string; source?: string } | null; // onboarding answers → personalization
}

export interface GeneratedPlan {
  id: string;
  createdAt: string;
  providerId: string;          // 'ai' | 'rule-based'
  fallback?: boolean;          // true when AI was requested but the local engine built the plan
  advice?: string;             // AI's short summary of how it balanced the plan (user language)
  range: { start: string; end: string };
  options: PlanOptions;
  days: GeneratedDay[];
}

export const CATEGORY_META: Record<Category, { emoji: string; label: string; color: string; gradient: string }> = {
  language:   { emoji: '🌍', label: 'Language',    color: '#e11d48', gradient: 'from-rose-600 to-pink-600' },
  reading:    { emoji: '📖', label: 'Reading',     color: '#d97706', gradient: 'from-amber-600 to-yellow-600' },
  sport:      { emoji: '🏃', label: 'Fitness',     color: '#059669', gradient: 'from-emerald-600 to-green-600' },
  course:     { emoji: '🎓', label: 'Course',      color: '#2563eb', gradient: 'from-blue-600 to-indigo-600' },
  creative:   { emoji: '🎨', label: 'Creative',    color: '#db2777', gradient: 'from-pink-600 to-fuchsia-600' },
  career:     { emoji: '💼', label: 'Career',      color: '#7c3aed', gradient: 'from-violet-600 to-purple-600' },
  personal:   { emoji: '🧠', label: 'Personal',    color: '#8b5cf6', gradient: 'from-purple-500 to-violet-600' },
  home:       { emoji: '🏠', label: 'Home',        color: '#0891b2', gradient: 'from-cyan-600 to-teal-600' },
  finance:    { emoji: '💰', label: 'Finance',     color: '#16a34a', gradient: 'from-green-600 to-emerald-600' },
  social:     { emoji: '🤝', label: 'Social',      color: '#ea580c', gradient: 'from-orange-600 to-red-600' },
  writing:    { emoji: '✍️', label: 'Writing',     color: '#4f46e5', gradient: 'from-indigo-600 to-blue-600' },
  music:      { emoji: '🎵', label: 'Music',       color: '#c026d3', gradient: 'from-fuchsia-600 to-purple-600' },
  meditation: { emoji: '🧘', label: 'Meditation',  color: '#0d9488', gradient: 'from-teal-600 to-cyan-600' },
  health:     { emoji: '❤️', label: 'Health',      color: '#dc2626', gradient: 'from-red-600 to-rose-600' },
};
