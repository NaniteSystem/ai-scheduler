# Nebulla changelog

This project uses Semantic Versioning (`MAJOR.MINOR.PATCH`). A version is raised only after explicit user approval or a direct request to issue a new version.

## Unreleased

Audit follow-up (`docs/FEATURE-AUDIT-2026-07-26.md`): critical defects, then the
recurrence rework.

### Android integration

- Nebulla appears in the share sheet: text or a link from any app opens the
  capture field with it already there, so what the parser made of it can be
  checked before anything is saved.
- Long-press the launcher icon for capture, today and the calendar — plus
  today's tasks, refreshed alongside the widget.
- The predictive back gesture is enabled.

### Navigation and long lists

- Every screen remembers where it was scrolled to; tapping the tab you are
  already on goes back to the top.
- Leaving the app takes a second, deliberate back press.
- Long lists render a screenful at a time and extend as you reach the end,
  instead of mounting a thousand cards before the first can be read.
- The bottom bar slides away while reading down a list and comes back the moment
  you scroll up.
- Swipe actions are yours to choose — complete, due today, due tomorrow,
  someday, delete, or nothing at all — per direction.
- The capture field shows which words it recognised as a date, tag, priority or
  duration.

### Privacy and security

- A PIN with a keypad, asked for on launch and after time away — every time, or
  after 1, 5 or 15 minutes. It keeps an unattended phone out of the app; it does
  not encrypt what is stored, and the settings screen says so.
- Tasks can be marked private: they stay off the home-screen widget and the
  launcher shortcuts.
- A privacy page written from what the code does, naming the one thing that
  leaves the device: the text an AI request needs.

### Reminders

- A reminder you did not act on can come back, up to three times.
- When Android is holding alarms back to save battery, the app says so and opens
  the screen where that is changed.
- Sound and vibration open Android's own channel settings, which is where they
  actually live.

### Accessibility and localization

- Every form field in the app now says what it is to a screen reader. Around
  forty of them — task title, dates, duration, tags, notes, goal and habit
  editors, the session editor, the AI schedule times — announced as nothing but
  "edit box" before, and a placeholder disappears the moment you type.
- Buttons whose whole label was a symbol now carry the meaning: "P1" is
  "Priority 1", the four "A" buttons are text sizes with their percentage, snooze
  and day-start options name the setting they belong to, and the day strip reads
  as a date rather than "M 27".
- Every editor is a proper dialog: announced as one, named after its own title,
  with a labelled close button.
- Large system text no longer breaks navigation. At 200% the bottom bar pushed
  "Profile" off the screen and the calendar clipped Month and Year out of reach;
  both now fit or scroll.
- The profile editing panel was English regardless of the chosen language, with a
  leftover "123" in one field. It is translated like everything else.

### Help and feedback

- "What's new" after an update: the release notes for this version, once, in
  your language. Never on a first run — someone who has just installed the app
  has no "before" to compare the changes against.
- Writing to support, and reporting a bug with a technical block attached:
  version, platform, language, storage state and how many tasks, sessions,
  projects and habits exist. Counts, never content — what your tasks say stays
  on the device. The block is on screen before it is sent, and can be copied on
  its own if no mail app opens.
- Share the app through the system sheet, or as text where there is no sheet.

### Task card polish

- A task carrying relative reminders ("15 min before") now shows a bell like one
  with an absolute reminder does. Before, three reminders and none looked alike.
- Copy a task as plain text, or hand it to the system share sheet — readable
  lines rather than a dump of fields. The share entry appears only where the
  platform can actually share.
- A "back to top" button once a list has been scrolled a fair way down.
- The completion tick is drawn rather than swapped in.

### Task statistics

The statistics screen was entirely about goals and sessions; it could not answer
anything about tasks.

- When you actually finish things, as a distribution across the hours of the day.
- How work lands against its date: how many dated tasks ran late, and by how much
  on average. Measured against the deadline where there is one, since that is the
  promise and the due date is only the plan.
- How often due dates get pushed forward, and which tasks you keep putting off.
  Nothing was recording this before, so the counter starts from now.
- What the focus timer accumulated — pomodoros and real minutes — which was being
  collected and never shown.
- Per-project completion, ordered so that whatever is overdue comes first.

The automatic carry-forward of overdue tasks deliberately does not count as
putting something off, or it would add one every morning and drown the signal.

### Screen states and errors

- An offline banner that explains rather than alarms — everything except AI works
  without a network — and confirms the recovery instead of vanishing silently.
- Lazy screens fall back to a skeleton of the layout that is coming, not the word
  "loading", so nothing jumps when the real content arrives.
- Buttons that wait on I/O say so and refuse a second press.
- Failed AI requests retry with exponential backoff and jitter, but only when the
  failure is worth retrying: a rejected request is not repeated verbatim.
- Error messages keep their plain wording and put the technical code behind a
  "Details" disclosure, so a bug report can carry it without the message reading
  like a stack trace.
- A project with no tasks yet and a project whose tasks are all done are no longer
  the same empty box; the first offers a way to start.

### Appearance and formats

- AMOLED black for the dark theme, six accent colours, four text sizes, and a
  compact list density.
- A "reduce motion" switch that no longer depends on the OS asking for it, and a
  vibration switch that actually silences every buzz.
- Time format (12/24h) and date format, each defaulting to the interface
  language. The six places that showed a full date used to disagree with each
  other; they now follow one setting.
- A choice of which screen the app opens on.
- A configurable hour for when a new day begins: with it set to 4am, anything
  before 04:00 still belongs to the previous day, so working past midnight no
  longer rolls the task list over underneath you.
- Appearance settings can be reset on their own, without touching any data, and
  they travel in the JSON backup.

### Planning: overdue, overlaps, free windows

- Overdue tasks get their own heading in the day lists instead of sitting mixed
  in with what is actually due now.
- An option to carry overdue tasks to today at launch. Off by default; it moves
  only the due date, and leaves alone anything already booked into the calendar.
- Overlapping calendar blocks are flagged on the block itself, and the session
  editor names what a new block would collide with before it is saved.
- The day view marks the gaps between blocks, so free time reads as available
  rather than as empty space.
- Fixed: the day and week time breakdowns grouped strictly by goal, so blocks
  belonging to no goal -- any plain calendar entry, and everything created by
  `.ics` import -- fell out entirely. The panel could report "no sessions for
  this day" beside a counter showing three.

### Task statuses: in progress, cancelled

- "In progress" as a real status. The Do button now records that work started
  instead of only opening the focus panel, and such tasks show up under Today.
- "Cancelled" for work dropped on purpose. It ends the task like completion does
  — out of the lists, off the calendar, no reminders, no longer blocking anything
  that waited on it — but is never counted as an accomplishment: statistics and
  project progress leave it out of both halves of the ratio rather than scoring
  it either way.
- Both live alongside completed work in the Completed tab and the archive, where
  cancelled is drawn as its own outcome instead of a tick or a deletion.

### Task fields and editing

- A start date hides a task from Today and Next Actions until the day it starts.
  It never hides a task that is already due, and a "show deferred" switch in the
  filters brings the waiting ones back into view.
- A deadline separate from the due date, flagged on the card once it is within
  three days or already missed.
- Duplicating a task copies its planning (dates, project, tags, subtasks, repeat
  rule) and leaves the history — completion, logged time, comments — behind.
- Multi-select is reachable at last: a Select button in the task toolbar. The
  action bar it opens gained bulk project filing and bulk priority.
- The task editor autosaves a draft, so closing the drawer or losing the app no
  longer discards what was typed. The draft is restored on reopening, with a
  banner and a way to discard it.
- Saving is disabled while the title is empty, and the title and notes now have
  length limits with a counter that appears as the limit approaches.

### Export and import

- Calendar export to `.ics` (RFC 5545), covering sessions and dated tasks. A
  recurring series exports once with its rule rather than one event per occurrence.
- `.ics` import adds events from another calendar as scheduled blocks.
- Task list exports to CSV for spreadsheets and to a Markdown checklist grouped
  by project, with subtasks nested and notes quoted.

### Task detail: comments, dependencies, subtasks

- Dated comments on a task, editable and deletable.
- Dependencies: a task can be marked as blocked by others, with the reverse
  ("blocks") shown too. Completing something with unfinished blockers warns first
  rather than silently going through.
- Loosely related tasks can be linked; the link is written on both sides.
- Subtasks can be reordered, and any one of them promoted to a standalone task
  that keeps a link back to its parent.
- Optional setting: ticking the last subtask completes the task itself.
- URLs in notes and comments are clickable.

Dependency cycles are refused — "A waits for B, B waits for A" would leave both
permanently unstartable with nothing on screen explaining why.

### Tags, search and filters

- Search understands `#tag` and `/project` operators, debounces while typing,
  keeps a history of recent queries, and highlights the matched text.
- Tags became first-class: colours, global rename across every task at once, and
  removal that strips the label without touching the tasks.
- Tasks can be pinned to the top of their list, above whatever sort is in force.
- Sort gained a by-name option and a direction toggle; the filter button shows how
  many filters are currently narrowing the list.
- The chosen list, filters and sort survive a restart.
- Projects can carry an emoji, and one can be set as the default for new tasks.

### Reminders

Reminders could only be a single moment per task, with no summaries, no way to
act from the shade, and everything in one undifferentiated channel.

- A task can carry several reminders at once ("a day before" and "15 min before"),
  set as offsets from its due time rather than absolute stamps.
- Tasks gained an optional due **time**; "due Friday" without an hour still works.
- New tasks can pre-fill a configured set of default reminders.
- Optional morning plan and evening review summaries, at times you choose.
- Reminders carry **Done** and **Snooze** buttons; snooze length is configurable.
- Tapping a reminder opens that task (`nebulla://task/{id}`).
- Separate Android channels for reminders, summaries and the focus timer, so one
  can be silenced without losing the others; vibration is a setting.
- Reminders group into a single stack instead of piling up individually.
- Optional warning a chosen number of days before a deadline.

### Recurring tasks and events

`RecurringPattern` was a flat six-value enum, so a repeat could not say more than
"daily/weekly/monthly". It is replaced by a structured `RecurrenceRule`:

- Weekly repeats on chosen weekdays ("every Tue and Thu").
- Arbitrary intervals ("every 3 days", "every 6 weeks").
- Monthly by day-of-month or by rule ("the 2nd Tuesday", "the last Friday").
- Yearly repeats.
- A series can end on a date or after N occurrences.
- A single occurrence can be skipped without breaking the series.
- Deleting a repeating block asks for a scope: this one, this and future, or all.
- The editor previews the next five dates and states the rule in plain language.
- Rules export as RFC 5545 `RRULE` for calendar interchange.

Short months and non-leap years are skipped rather than silently clamped, so "the
31st, monthly" no longer drifts to the 28th. Legacy `custom` series — whose
weekday set was never stored — recover it from the occurrences already on the
calendar instead of being dropped from the refill pass.

### Critical defects

- **Reminders now fire on time on Android 12+.** `SCHEDULE_EXACT_ALARM` was never
  declared, so the OS silently downgraded every reminder to an inexact alarm it
  could defer by ~15 minutes. Settings warns when the permission is missing and
  links to the system screen that grants it.
- **The trash is a real 30-day window.** Deleted tasks were only flagged, never
  removed, so localStorage grew without bound. Expired trash is purged on launch,
  and the archive gained per-item "delete forever" plus "empty trash".
- **A full localStorage no longer loses data silently.** Persist failures used to
  be swallowed, leaving edits that vanished on the next launch; the app now warns
  and offers an immediate backup export.
- **The focus timer records real minutes** against a task (`actualMinutes`),
  instead of only counting completed pomodoros.
- **Correct plural forms** in Russian, English and Japanese — "1 задача /
  2 задачи / 5 задач" rather than one interpolated string for every count.
- **Accessibility**: restored the keyboard focus ring (58 controls were hiding it
  via `focus:outline-none`), labelled icon-only buttons, and gave task, habit and
  session checkboxes a spoken checked/unchecked state.
- Added a "send a test notification" diagnostic in Settings.

## 1.4.0 — 2026-07-15

- Reworked primary navigation around Manage and Profile.
- Improved task capture, GTD flow, upcoming tasks and bulk rescheduling.
- Added flexible Pomodoro links, Android home-screen widgets and native voice-recognition fixes.
- Refreshed the visual system and mobile navigation.

## Version policy

- **MAJOR**: a breaking product or data-model change.
- **MINOR**: a user-visible, meaningful feature release.
- **PATCH**: fixes and small, non-breaking refinements.
