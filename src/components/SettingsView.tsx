import { useState, useRef, useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { useStore } from '../store';
import { useT } from '../i18n';
import { checkExactAlarms, ensureNotifPermission, requestExactAlarms } from '../utils/notifications';
import { NAG_INTERVALS, REMINDER_OFFSETS, SNOOZE_MINUTES } from '../domain/reminders';
import { collectTags } from '../domain/searchQuery';
import { overdueCount } from '../domain/dayPlan';
import { ACCENTS, FONT_SCALES, SWIPE_ACTIONS } from '../domain/uiPrefs';
import { useEffectiveTheme } from '../hooks/useEffectiveTheme';
import { todayKey } from '../utils/today';
import { parseIcs } from '../domain/icalendar';
import { downloadBackup, downloadCsv, downloadIcs, downloadMarkdown } from '../services/exportFile';
import { createId } from '../domain/id';
import { tasksFromCsv, toGTDTasks } from '../utils/importCsv';
import {
  buildBackupPreview,
  inspectBackup,
  type BackupInspection,
  type BackupPreview,
} from '../services/backup';
import { APP_VERSION } from '../version';
import { BackupImportPreview } from './BackupImportPreview';
import { backupImportErrorMessage, backupImportErrorDetail } from './settingsBackupImportError';
import { bugReportBody, diagnosticReport, supportMailto } from '../domain/support';
import { createPinRecord, isValidPin, LOCK_TIMEOUTS } from '../domain/appLock';
import { PRIVACY_POINTS } from '../domain/privacy';
import { batteryOptimized, openBatterySettings, openChannelSettings } from '../utils/widget';
import { User, Info, Clock, Target, Sparkles, Calendar, Check, Languages, LayoutGrid, Download, Upload, Trash2, Bell, ChevronLeft, Hash, LifeBuoy, Mail, Bug, Share2, Copy, Lock, ShieldCheck } from 'lucide-react';

function Toggle({ on, onClick, labelledBy, describedBy }: {
  on: boolean;
  onClick: () => void;
  labelledBy: string;
  describedBy: string;
}) {
  return (
    <button type="button" onClick={onClick} role="switch" aria-checked={on}
      aria-labelledby={labelledBy} aria-describedby={describedBy}
      className={`hit w-12 h-7 rounded-full p-0.5 transition-colors shrink-0 ${on ? 'bg-[var(--primary)]' : 'bg-[var(--surface-2)] border border-[var(--border)]'}`}>
      <span aria-hidden="true" className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
    </button>
  );
}

/** Inline "working on it" mark for buttons that wait on I/O (L7). */
function Spinner() {
  return <span aria-hidden="true" className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin shrink-0" />;
}

/** "15 min before" / "1 h before" / "2 d before". */
function reminderOffsetLabel(minutes: number, t: (k: string, v?: Record<string, string | number>) => string): string {
  if (minutes === 0) return t('rem.atTime');
  if (minutes % (24 * 60) === 0) return t('rem.day', { n: minutes / (24 * 60) });
  if (minutes % 60 === 0) return t('rem.hour', { n: minutes / 60 });
  return t('rem.min', { n: minutes });
}

interface PendingBackupImport {
  fileName: string;
  inspection: BackupInspection;
  preview: BackupPreview;
}

export function SettingsView({ onBack }: { onBack?: () => void }) {
  const t = useT();
  const store = useStore();
  const { goals, sessions, gtdTasks, userName, schedulePrefs, lang, setLang, setUserName, updatePrefs,
    theme, setTheme, askConfirm, resetAll, resetIntroCourse,
    notifPrefs, setNotifPrefs, habitRemindersEnabled, setNotifPref, tagMeta } = store;
  const [name, setName] = useState(userName);
  const [saved, setSaved] = useState(false);
  const [importMsg, setImportMsg] = useState('');
  // L15: the technical reason behind the last failure, hidden until asked for.
  const [importDetail, setImportDetail] = useState('');
  const [pendingBackup, setPendingBackup] = useState<PendingBackupImport | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const backupRef = useRef<HTMLInputElement>(null);
  const icsRef = useRef<HTMLInputElement>(null);
  // null = question doesn't apply here (web, or an OS without the gate).
  const [exactAlarms, setExactAlarms] = useState<boolean | null>(null);
  const [notifTestMsg, setNotifTestMsg] = useState('');
  // L7: which async action is in flight, so its button can show it (and block
  // a second press) rather than looking inert while the OS thinks.
  const [busy, setBusy] = useState<'notif' | 'ics' | 'csv' | 'backup' | null>(null);
  const [renaming, setRenaming] = useState<{ name: string; value: string } | null>(null);
  const tags = collectTags(gtdTasks);
  const overdueNow = overdueCount(gtdTasks, todayKey());
  const ui = store.uiPrefs;
  const effectiveDark = useEffectiveTheme() === 'dark';

  // R9: rebuilt on render so the block carries the state at the moment someone
  // decides to report, not at the moment the screen opened.
  const diagnostics = diagnosticReport({
    version: APP_VERSION,
    platform: Capacitor.getPlatform(),
    language: lang,
    storageStatus: store.storageStatus,
    counts: {
      tasks: gtdTasks.length,
      sessions: sessions.length,
      projects: store.projects.length,
      habits: store.habits.length,
    },
  });
  const [copiedWhat, setCopiedWhat] = useState<'diagnostics' | 'share' | null>(null);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copyText = async (text: string, what: 'diagnostics' | 'share') => {
    const confirm = () => {
      setCopiedWhat(what);
      window.setTimeout(() => setCopiedWhat(current => (current === what ? null : current)), 1600);
    };
    try {
      await navigator.clipboard.writeText(text);
      confirm();
    } catch {
      // Clipboard access can be refused (insecure origin, denied permission);
      // a silent no-op would look like the button is broken.
      const field = document.createElement('textarea');
      field.value = text;
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      field.select();
      try { document.execCommand('copy'); confirm(); } catch { /* nothing more to try */ }
      field.remove();
    }
  };

  // R8/R9 — mail rather than an in-app form: it leaves the user a copy of what
  // they sent, and works without an account or a server of ours.
  const openMail = (subject: string, body: string) => {
    window.location.href = supportMailto(subject, body);
  };
  const contactSupport = () => openMail(t('support.helpSubject'), `${t('support.helpPrompt')}\n\n`);
  const reportBug = () => openMail(
    t('support.bugSubject', { v: APP_VERSION }),
    bugReportBody(t('support.bugPrompt'), diagnostics),
  );

  // R14
  const shareApp = async () => {
    const text = t('share.app');
    if (canShare) {
      try { await navigator.share({ title: 'Nebulla', text }); }
      catch { /* the user dismissed the sheet — not an error */ }
      return;
    }
    await copyText(text, 'share');
  };

  // I8/I10 — PIN setup lives here rather than behind a wizard: two fields and a
  // warning that a forgotten PIN cannot be recovered.
  const [pinStage, setPinStage] = useState<'idle' | 'entering'>('idle');
  const [pinDraft, setPinDraft] = useState('');
  const [pinRepeat, setPinRepeat] = useState('');
  const [pinError, setPinError] = useState('');
  const cancelPin = () => { setPinStage('idle'); setPinDraft(''); setPinRepeat(''); setPinError(''); };
  const savePin = async () => {
    if (!isValidPin(pinDraft)) { setPinError(t('settings.pinInvalid')); return; }
    if (pinDraft !== pinRepeat) { setPinError(t('settings.pinMismatch')); return; }
    store.setAppLock(await createPinRecord(pinDraft, store.appLock?.timeoutMinutes ?? 0));
    cancelPin();
  };
  const removePin = () => askConfirm({
    title: t('settings.pinRemove'),
    message: t('settings.securitySub'),
    confirmLabel: t('settings.pinRemove'),
    danger: true,
    onConfirm: () => store.setAppLock(null),
  });

  // null while unknown or not applicable (web), so nothing is claimed about a
  // platform the app is not running on.
  const [batteryHeld, setBatteryHeld] = useState<boolean | null>(null);
  useEffect(() => { batteryOptimized().then(setBatteryHeld); }, []);

  useEffect(() => { checkExactAlarms().then(setExactAlarms); }, []);

  const fixExactAlarms = async () => {
    const granted = await requestExactAlarms();
    // Android may restart the app on this change; if it doesn't, reflect the
    // new state rather than leaving a stale warning on screen.
    if (granted !== null) setExactAlarms(granted);
  };

  // C29/C30: "why don't notifications arrive?" is unanswerable from inside the
  // app unless you can actually send one and see what the OS does with it.
  const sendTestNotification = async () => {
    if (!Capacitor.isNativePlatform()) { setNotifTestMsg(t('settings.notifTestWeb')); return; }
    setBusy('notif');
    try { await sendTestNotificationInner(); } finally { setBusy(null); }
  };

  const sendTestNotificationInner = async () => {
    if (!(await ensureNotifPermission())) { setNotifTestMsg(t('settings.notifTestBlocked')); return; }
    try {
      await LocalNotifications.schedule({
        notifications: [{
          id: 99010,
          title: t('notif.testTitle'),
          body: t('notif.testBody'),
          schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true },
        }],
      });
      setNotifTestMsg(t('settings.notifTestSent'));
    } catch {
      setNotifTestMsg(t('settings.notifTestBlocked'));
    }
  };

  const onIcsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('ics');
    try {
      const events = parseIcs(await file.text());
      if (!events.length) { setImportMsg(t('settings.importIcsEmpty')); return; }
      store.addSessions(events.map(event => {
        const [hh, mm] = (event.startTime ?? '00:00').split(':').map(Number);
        return {
          id: createId('session'),
          goalId: '',
          date: event.date,
          startHour: event.startTime ? hh : 0,
          startMinute: event.startTime ? mm : 0,
          durationMinutes: event.durationMinutes ?? 60,
          title: event.summary,
          description: event.description ?? '',
          tasks: [],
          sessionType: 'regular' as const,
          status: 'planned' as const,
          ...(event.startTime ? {} : { allDay: true }),
        };
      }));
      setImportMsg(t('settings.importedEvents', { n: events.length })); setImportDetail('');
    } catch {
      setImportMsg(t('settings.importIcsEmpty'));
    } finally {
      setBusy(null);
    }
  };

  const onImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('csv');
    try {
      const text = await file.text();
      const items = tasksFromCsv(text);
      if (!items || items.length === 0) { setImportMsg(t('settings.importErr')); return; }
      store.importTasks(toGTDTasks(items));
      setImportMsg(t('settings.importedN', { n: items.length })); setImportDetail('');
    } catch {
      setImportMsg(t('settings.importErr'));
    } finally {
      setBusy(null);
    }
  };

  // Reports what actually happened. It used to say "saved" the moment the click
  // returned, which on Android was a lie: nothing had been written anywhere.
  const exportBackup = async (): Promise<boolean> => {
    setBusy('backup');
    try {
      const result = await downloadBackup(store as unknown as Record<string, unknown>);
      setImportDetail('');
      setImportMsg(result === 'saved' ? t('settings.backupSaved')
        : result === 'cancelled' ? '' : t('settings.exportFailed'));
      return result === 'saved';
    } catch {
      setImportMsg(t('settings.exportFailed'));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const onBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const inspection = inspectBackup(await file.text());
      setPendingBackup({
        fileName: file.name,
        inspection,
        preview: buildBackupPreview(
          useStore.getState() as unknown as Record<string, unknown>,
          inspection.data,
        ),
      });
      setImportMsg('');
    } catch (error) {
      setPendingBackup(null);
      setImportMsg(backupImportErrorMessage(error, t));
      setImportDetail(backupImportErrorDetail(error));
    }
  };

  const confirmBackupImport = () => {
    if (!pendingBackup) return;
    store.restoreBackup(pendingBackup.inspection.data);
    // Repair the former task.sessionId-only link immediately after the one restore.
    useStore.getState().syncScheduledSessions();
    setName(useStore.getState().userName);
    setImportMsg(t('settings.backupRestored')); setImportDetail('');
    setPendingBackup(null);
  };

  const initials = userName.trim().split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase() || '·';
  const weekStartsOn = schedulePrefs.weekStartsOn ?? 1;

  const saveName = () => {
    const n = name.trim();
    if (!n) return;
    setUserName(n);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };
  // A reset is irreversible in the app, so preserve a downloadable snapshot
  // first. It makes an accidental confirmation recoverable without adding a
  // second, easy-to-miss dialog to an already high-risk action.
  const confirmReset = () => askConfirm({
    title: t('settings.resetTitle'), message: t('settings.resetMsg'), confirmLabel: t('settings.reset'), danger: true,
    // Erase only after the copy is genuinely out of the app. A failed or
    // dismissed export used to be followed by the wipe regardless, which is the
    // one order of events that loses everything.
    onConfirm: async () => { if (await exportBackup()) resetAll(); },
  });

  return (
    <>
      <div className="px-4 md:px-10 py-6 md:py-8 max-w-[820px] space-y-6">
      <div className="anim-fade flex items-start gap-3">
        {onBack && <button onClick={onBack} aria-label={t('bottomNav.profile')} className="hit w-10 h-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-dim)] grid place-items-center shrink-0 mt-0.5"><ChevronLeft className="w-5 h-5" /></button>}
        <div>
          <h1 className="display text-[30px] md:text-[44px] text-[var(--text)]">{t('settings.title')}</h1>
          <p className="text-[14px] text-[var(--text-dim)] mt-1">{t('settings.subtitle')}</p>
        </div>
      </div>

      {/* Language */}
      <div className="card p-5 md:p-6 anim-fade anim-delay-1">
        <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-4 flex items-center gap-2"><Languages className="w-3.5 h-3.5" /> {t('settings.language')}</div>
        <div className="text-[12px] text-[var(--text-dim)] mb-3">{t('settings.languageSub')}</div>
        <div className="flex gap-2">
          {([['en', t('settings.english')], ['ru', t('settings.russian')], ['ja', t('settings.japanese')]] as const).map(([val, label]) => (
            <button key={val} onClick={() => setLang(val)}
              className={`flex-1 h-11 rounded-xl text-[13px] font-bold border transition-all flex items-center justify-center gap-2 ${lang === val ? 'bg-[var(--primary)] text-white border-[var(--primary)]' : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)] hover:border-[var(--border)]'}`}>
              {lang === val && <Check className="w-4 h-4" />}{label}
            </button>
          ))}
        </div>
      </div>

      {/* Profile */}
      <div className="card p-5 md:p-6 anim-fade anim-delay-1">
        <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-4 flex items-center gap-2"><User className="w-3.5 h-3.5" /> {t('settings.profile')}</div>
        <div className="flex items-center gap-4 mb-4">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[var(--primary)] to-[var(--primary-2)] flex items-center justify-center text-[16px] font-bold text-white shadow-lg shrink-0">{initials}</div>
          <div className="min-w-0">
            <div className="text-[16px] font-bold text-[var(--text)] truncate">{userName || t('settings.noName')}</div>
            <div className="text-[12px] text-[var(--text-dim)]">{t('sidebar.personalPlanner')}</div>
          </div>
        </div>
        <label className="block text-[11px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-2">{t('settings.nameLabel')}</label>
        <div className="flex gap-2">
          <input
            value={name}
            aria-label={t('settings.nameLabel')}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') saveName(); }}
            maxLength={40}
            placeholder={t('settings.yourName')}
            className="flex-1 h-10 rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3 text-[14px] text-[var(--text)] placeholder:text-[var(--text-mute)] focus:outline-none focus:border-[var(--primary)]/50 transition-colors"
          />
          <button onClick={saveName} disabled={!name.trim() || name.trim() === userName} className="h-10 px-4 rounded-xl bg-[var(--primary)] text-white text-[12px] font-bold flex items-center gap-1.5 hover:bg-[var(--primary)] disabled:opacity-40 disabled:cursor-not-allowed transition-all">
            {saved ? <><Check className="w-4 h-4" /> {t('settings.saved')}</> : t('common.save')}
          </button>
        </div>
      </div>

      {/* Quick stats */}
      <div className="grid grid-cols-3 gap-3 md:gap-4 anim-fade anim-delay-1">
        {[
          { l: t('settings.statGoals'), v: goals.length, ic: Target, c: '#8b5cf6' },
          { l: t('settings.statSessions'), v: sessions.length, ic: Clock, c: '#22c55e' },
          { l: t('settings.statGtd'), v: gtdTasks.filter(t => t.status !== 'trash').length, ic: Sparkles, c: '#f59e0b' },
        ].map((s, i) => {
          const Ic = s.ic;
          return (
            <div key={i} className="card p-4">
              <Ic className="w-4 h-4 mb-2" style={{ color: s.c }} />
              <div className="text-[24px] font-bold text-[var(--text)] mono leading-none">{s.v}</div>
              <div className="text-[10px] text-[var(--text-dim)] mt-1">{s.l}</div>
            </div>
          );
        })}
      </div>

      {/* Schedule preferences */}
      <div className="card p-5 md:p-6 anim-fade anim-delay-2 space-y-5">
        <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest flex items-center gap-2"><Calendar className="w-3.5 h-3.5" /> {t('settings.schedule')}</div>

        {/* Week start */}
        <div>
          <div className="text-[12px] text-[var(--text)] font-medium mb-2">{t('settings.weekStart')}</div>
          <div className="flex gap-2">
            {([[t('settings.monday'), 1], [t('settings.sunday'), 0]] as const).map(([label, val]) => (
              <button key={val} onClick={() => updatePrefs({ weekStartsOn: val })}
                className={`flex-1 h-10 rounded-xl text-[12px] font-bold border transition-all ${weekStartsOn === val ? 'bg-[var(--primary)] text-white border-[var(--primary)]' : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)] hover:border-[var(--border)]'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Productivity peak */}
        <div>
          <div className="text-[12px] text-[var(--text)] font-medium mb-2">{t('settings.peak')}</div>
          <div className="flex gap-2">
            {([[t('settings.morning'), 'morning'], [t('settings.afternoon'), 'afternoon'], [t('settings.evening'), 'evening']] as const).map(([label, val]) => (
              <button key={val} onClick={() => updatePrefs({ productivityPeak: val })}
                className={`flex-1 h-10 rounded-xl text-[12px] font-bold border transition-all ${schedulePrefs.productivityPeak === val ? 'bg-[var(--primary)] text-white border-[var(--primary)]' : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)] hover:border-[var(--border)]'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Notifications */}
      <div className="card p-5 md:p-6 anim-fade anim-delay-2 space-y-4">
        <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest flex items-center gap-2"><Bell className="w-3.5 h-3.5" /> {t('settings.notifications')}</div>
        {([
          { id: 'sessions', l: t('settings.notifSessions'), sub: t('settings.notifSessionsSub'), on: notifPrefs.sessions, fn: () => setNotifPrefs({ sessions: !notifPrefs.sessions }) },
          { id: 'tasks', l: t('settings.notifTasks'), sub: t('settings.notifTasksSub'), on: notifPrefs.tasks, fn: () => setNotifPrefs({ tasks: !notifPrefs.tasks }) },
          { id: 'habits', l: t('settings.habitReminders'), sub: t('settings.habitRemindersSub'), on: habitRemindersEnabled, fn: () => setNotifPref({ habitRemindersEnabled: !habitRemindersEnabled }) },
          { id: 'quiet-hours', l: t('settings.quietHours'), sub: t('settings.quietHoursSub'), on: notifPrefs.quietEnabled, fn: () => setNotifPrefs({ quietEnabled: !notifPrefs.quietEnabled }) },
          { id: 'vibrate', l: t('settings.vibrate'), sub: t('settings.vibrateSub'), on: notifPrefs.vibrate !== false, fn: () => setNotifPrefs({ vibrate: notifPrefs.vibrate === false }) },
        ]).map(row => {
          const labelId = `notification-${row.id}-label`;
          const descriptionId = `notification-${row.id}-description`;
          return <div key={row.id} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div id={labelId} className="text-[13px] text-[var(--text)] font-medium">{row.l}</div>
              <div id={descriptionId} className="text-[11px] text-[var(--text-dim)]">{row.sub}</div>
            </div>
            <Toggle on={row.on} onClick={row.fn} labelledBy={labelId} describedBy={descriptionId} />
          </div>;
        })}
        {notifPrefs.quietEnabled && (
          <div className="flex items-center gap-3 pt-1">
            {([['quietStart', t('settings.quietFrom')], ['quietEnd', t('settings.quietTo')]] as const).map(([field, label]) => (
              <label key={field} className="flex-1">
                <span className="block text-[11px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-1.5">{label}</span>
                <input type="time" value={notifPrefs[field]}
                  onChange={e => e.target.value && setNotifPrefs({ [field]: e.target.value })}
                  className="w-full h-10 rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3 text-[14px] text-[var(--text)] focus:outline-none focus:border-[var(--primary)]/50 transition-colors" />
              </label>
            ))}
          </div>
        )}

        {/* C5/C6: daily summaries */}
        <div className="pt-1 space-y-3">
          <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest">{t('settings.notifSummaries')}</div>
          {([
            { id: 'morning', on: notifPrefs.morningSummary, time: notifPrefs.morningTime,
              l: t('settings.morningSummary'), sub: t('settings.morningSummarySub'),
              toggle: () => setNotifPrefs({ morningSummary: !notifPrefs.morningSummary }),
              setTime: (v: string) => setNotifPrefs({ morningTime: v }) },
            { id: 'evening', on: notifPrefs.eveningSummary, time: notifPrefs.eveningTime,
              l: t('settings.eveningSummary'), sub: t('settings.eveningSummarySub'),
              toggle: () => setNotifPrefs({ eveningSummary: !notifPrefs.eveningSummary }),
              setTime: (v: string) => setNotifPrefs({ eveningTime: v }) },
          ]).map(row => {
            const labelId = `summary-${row.id}-label`;
            const descriptionId = `summary-${row.id}-description`;
            return (
              <div key={row.id}>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div id={labelId} className="text-[13px] text-[var(--text)] font-medium">{row.l}</div>
                    <div id={descriptionId} className="text-[11px] text-[var(--text-dim)]">{row.sub}</div>
                  </div>
                  <Toggle on={row.on} onClick={row.toggle} labelledBy={labelId} describedBy={descriptionId} />
                </div>
                {row.on && (
                  <input type="time" value={row.time} aria-label={row.l}
                    onChange={e => e.target.value && row.setTime(e.target.value)}
                    className="mt-2 h-10 w-full rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3 text-[14px] text-[var(--text)] focus:outline-none" />
                )}
              </div>
            );
          })}
        </div>

        {/* C8: snooze length */}
        <div className="pt-1">
          <div className="text-[13px] text-[var(--text)] font-medium">{t('settings.snooze')}</div>
          <div className="text-[11px] text-[var(--text-dim)] mb-2">{t('settings.snoozeSub')}</div>
          <div className="flex gap-2">
            {SNOOZE_MINUTES.map(m => (
              <button key={m} onClick={() => setNotifPrefs({ snoozeMinutes: m })}
                aria-pressed={notifPrefs.snoozeMinutes === m}
                aria-label={`${t('settings.snooze')}: ${t('common.minutesN', { n: m })}`}
                className={`hity flex-1 h-10 rounded-xl text-[12px] font-bold border transition-all ${notifPrefs.snoozeMinutes === m
                  ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                  : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)]'}`}>
                {m}m
              </button>
            ))}
          </div>
        </div>

        {/* C4: default reminders for new tasks */}
        <div className="pt-1">
          <div className="text-[13px] text-[var(--text)] font-medium mb-2">{t('settings.defaultReminders')}</div>
          <div className="flex gap-1.5 flex-wrap">
            {REMINDER_OFFSETS.map(offset => {
              const on = notifPrefs.defaultReminders.includes(offset);
              return (
                <button key={offset} role="checkbox" aria-checked={on}
                  onClick={() => setNotifPrefs({
                    defaultReminders: on
                      ? notifPrefs.defaultReminders.filter(x => x !== offset)
                      : [...notifPrefs.defaultReminders, offset].sort((a, b) => a - b),
                  })}
                  className={`h-9 px-3 rounded-xl text-[11px] font-bold border transition-colors ${on
                    ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                    : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)]'}`}>
                  {reminderOffsetLabel(offset, t)}
                </button>
              );
            })}
          </div>
        </div>

        {/* C26: deadline warning */}
        <div className="pt-1">
          <div className="text-[13px] text-[var(--text)] font-medium">{t('settings.deadlineWarning')}</div>
          <div className="text-[11px] text-[var(--text-dim)] mb-2">{t('settings.deadlineWarningSub')}</div>
          <div className="flex gap-2">
            {[0, 1, 3, 7].map(days => (
              <button key={days} onClick={() => setNotifPrefs({ deadlineWarningDays: days })}
                aria-pressed={notifPrefs.deadlineWarningDays === days}
                aria-label={`${t('settings.deadlineWarning')}: ${days === 0 ? t('settings.deadlineOff') : t('settings.deadlineDays', { n: days })}`}
                className={`hity flex-1 h-10 rounded-xl text-[11px] font-bold border transition-all ${notifPrefs.deadlineWarningDays === days
                  ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                  : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)]'}`}>
                {days === 0 ? t('settings.deadlineOff') : t('settings.deadlineDays', { n: days })}
              </button>
            ))}
          </div>
        </div>

        {/* C25 */}
        <div className="pt-1">
          <div className="text-[13px] text-[var(--text)] font-medium">{t('settings.nag')}</div>
          <div className="text-[11px] text-[var(--text-dim)] mb-2">{t('settings.nagSub')}</div>
          <div className="flex gap-2">
            {NAG_INTERVALS.map(minutes => (
              <button key={minutes} onClick={() => setNotifPrefs({ nagMinutes: minutes })}
                aria-pressed={notifPrefs.nagMinutes === minutes}
                aria-label={`${t('settings.nag')}: ${t('settings.nag.' + minutes)}`}
                className={`hity flex-1 h-10 rounded-xl text-[11px] font-bold border transition-all ${notifPrefs.nagMinutes === minutes
                  ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                  : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)]'}`}>
                {t('settings.nag.' + minutes)}
              </button>
            ))}
          </div>
        </div>

        {/* C13 — only shown when Android is actually holding the alarms back. */}
        {batteryHeld && (
          <div className="pt-1">
            <div className="text-[13px] text-[var(--text)] font-medium">{t('settings.battery')}</div>
            <div className="text-[11px] text-[var(--text-dim)] mb-2 leading-relaxed">{t('settings.batterySub')}</div>
            <button onClick={openBatterySettings}
              className="h-10 px-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[12px] font-bold">
              {t('settings.batteryFix')}
            </button>
          </div>
        )}

        {/* C17 */}
        <div className="pt-1">
          <div className="text-[13px] text-[var(--text)] font-medium">{t('settings.sound')}</div>
          <div className="text-[11px] text-[var(--text-dim)] mb-2 leading-relaxed">{t('settings.soundSub')}</div>
          <button onClick={() => openChannelSettings('reminders')}
            className="h-10 px-4 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[12px] font-bold text-[var(--text)]">
            {t('settings.soundOpen')}
          </button>
        </div>

        {/* Exact alarms — only meaningful on Android, and only worth a warning
            when the permission is actually missing. */}
        {exactAlarms !== null && (
          <div className={`rounded-xl border p-3.5 ${exactAlarms ? 'border-[var(--border)] bg-[var(--surface)]' : 'border-amber-500/40 bg-amber-500/10'}`}>
            <div className="text-[13px] font-bold text-[var(--text)]">{t('settings.exactAlarms')}</div>
            <p className="text-[11px] text-[var(--text-dim)] leading-relaxed mt-1">
              {t(exactAlarms ? 'settings.exactAlarmsOn' : 'settings.exactAlarmsOff')}
            </p>
            {!exactAlarms && (
              <button onClick={fixExactAlarms}
                className="hit mt-2.5 h-10 px-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-500 text-[12px] font-bold">
                {t('settings.exactAlarmsFix')}
              </button>
            )}
          </div>
        )}

        {/* Test notification — turns "reminders don't work" into something the
            user can verify themselves before filing it as a bug. */}
        <div className="pt-1">
          <div className="text-[13px] text-[var(--text)] font-medium">{t('settings.notifTest')}</div>
          <div className="text-[11px] text-[var(--text-dim)] mb-2.5">{t('settings.notifTestSub')}</div>
          <button onClick={sendTestNotification} disabled={busy === 'notif'} aria-busy={busy === 'notif'}
            className="hit h-10 px-4 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[12px] font-bold text-[var(--text)] flex items-center gap-1.5 disabled:opacity-50">
            {busy === 'notif' ? <Spinner /> : <Bell className="w-4 h-4" />}{t('settings.notifTest')}
          </button>
          {notifTestMsg && <div className="text-[12px] text-[var(--text-dim)] mt-2">{notifTestMsg}</div>}
        </div>
      </div>

      {/* Appearance / theme */}
      <div className="card p-5 md:p-6 anim-fade anim-delay-2">
        <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-4 flex items-center gap-2"><LayoutGrid className="w-3.5 h-3.5" /> {t('settings.appearance')}</div>
        <div className="text-[12px] text-[var(--text)] font-medium mb-2">{t('settings.theme')}</div>
        <div className="flex gap-2">
          {([['system', t('settings.themeSystem')], ['light', t('settings.themeLight')], ['dark', t('settings.themeDark')]] as const).map(([val, label]) => (
            <button key={val} onClick={() => setTheme(val)}
              className={`flex-1 h-10 rounded-xl text-[12px] font-bold border transition-all flex items-center justify-center gap-2 ${theme === val ? 'bg-[var(--primary)] text-white border-[var(--primary)]' : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)] hover:border-[var(--border)]'}`}>
              {theme === val && <Check className="w-4 h-4" />}{label}
            </button>
          ))}
        </div>

        {/* M4 — only meaningful where there is black to gain. */}
        {effectiveDark && (
          <>
            <div className="my-4 h-px bg-[var(--border)]" />
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div id="amoled-label" className="text-[13px] text-[var(--text)] font-medium">{t('settings.amoled')}</div>
                <div id="amoled-desc" className="text-[11px] text-[var(--text-dim)]">{t('settings.amoledSub')}</div>
              </div>
              <Toggle on={ui.amoled} onClick={() => store.setUiPref('amoled', !ui.amoled)}
                labelledBy="amoled-label" describedBy="amoled-desc" />
            </div>
          </>
        )}

        {/* M6 */}
        <div className="my-4 h-px bg-[var(--border)]" />
        <div className="text-[12px] text-[var(--text)] font-medium mb-2">{t('settings.accent')}</div>
        <div className="flex gap-2 flex-wrap">
          {Object.entries(ACCENTS).map(([key, pair]) => (
            <button key={key} onClick={() => store.setUiPref('accent', key)}
              aria-label={t(`settings.accent.${key}`)} aria-pressed={ui.accent === key}
              className={`w-9 h-9 rounded-xl border-2 grid place-items-center transition-all ${ui.accent === key ? 'border-[var(--text)] scale-105' : 'border-transparent'}`}
              style={{ background: effectiveDark ? pair.dark : pair.light }}>
              {ui.accent === key && <Check className="w-4 h-4 text-white" />}
            </button>
          ))}
        </div>

        {/* M7 */}
        <div className="my-4 h-px bg-[var(--border)]" />
        <div className="text-[12px] text-[var(--text)] font-medium mb-2">{t('settings.textSize')}</div>
        {/* The visible "A" is the whole point of the control; the label is what
            makes it mean something to a screen reader (N1). */}
        <div className="flex gap-2">
          {FONT_SCALES.map(scale => (
            <button key={scale} onClick={() => store.setUiPref('fontScale', scale)} aria-pressed={ui.fontScale === scale}
              aria-label={`${t('settings.textSize')} ${Math.round(scale * 100)}%`}
              className={`flex-1 h-10 rounded-xl border font-bold transition-all ${ui.fontScale === scale ? 'bg-[var(--primary)] text-white border-[var(--primary)]' : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)]'}`}
              style={{ fontSize: `${11 * scale}px` }}>
              A
            </button>
          ))}
        </div>

        {/* K18 — the gestures are muscle memory, so they are a preference
            rather than something the app decides once for everyone. */}
        <div className="my-4 h-px bg-[var(--border)]" />
        <div className="text-[12px] text-[var(--text)] font-medium mb-1">{t('settings.swipes')}</div>
        <p className="text-[11px] text-[var(--text-dim)] mb-2">{t('settings.swipesSub')}</p>
        {([['swipeRight', 'settings.swipeRight'], ['swipeLeft', 'settings.swipeLeft']] as const).map(([pref, label]) => (
          <div key={pref} className="mb-3 last:mb-0">
            <div className="text-[11px] text-[var(--text-dim)] mb-1.5">{t(label)}</div>
            <div className="flex gap-2 flex-wrap">
              {SWIPE_ACTIONS.map(action => (
                <button key={action} onClick={() => store.setUiPref(pref, action)}
                  aria-pressed={ui[pref] === action}
                  aria-label={`${t(label)}: ${t('settings.swipe.' + action)}`}
                  className={`h-9 px-3 rounded-lg text-[11px] font-bold border transition-all ${ui[pref] === action ? 'bg-[var(--primary)] text-white border-[var(--primary)]' : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)]'}`}>
                  {t('settings.swipe.' + action)}
                </button>
              ))}
            </div>
          </div>
        ))}

        {/* M8 */}
        <div className="my-4 h-px bg-[var(--border)]" />
        <div className="text-[12px] text-[var(--text)] font-medium mb-2">{t('settings.density')}</div>
        <div className="flex gap-2">
          {([['comfortable', t('settings.densityComfortable')], ['compact', t('settings.densityCompact')]] as const).map(([val, label]) => (
            <button key={val} onClick={() => store.setUiPref('density', val)} aria-pressed={ui.density === val}
              className={`flex-1 h-10 rounded-xl text-[12px] font-bold border transition-all ${ui.density === val ? 'bg-[var(--primary)] text-white border-[var(--primary)]' : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)]'}`}>
              {label}
            </button>
          ))}
        </div>

        {/* M18 */}
        <div className="my-4 h-px bg-[var(--border)]" />
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div id="reduce-motion-label" className="text-[13px] text-[var(--text)] font-medium">{t('settings.reduceMotion')}</div>
            <div id="reduce-motion-desc" className="text-[11px] text-[var(--text-dim)]">{t('settings.reduceMotionSub')}</div>
          </div>
          <Toggle on={ui.reduceMotion} onClick={() => store.setUiPref('reduceMotion', !ui.reduceMotion)}
            labelledBy="reduce-motion-label" describedBy="reduce-motion-desc" />
        </div>

        {/* M17 */}
        <div className="my-4 h-px bg-[var(--border)]" />
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div id="haptics-label" className="text-[13px] text-[var(--text)] font-medium">{t('settings.haptics')}</div>
            <div id="haptics-desc" className="text-[11px] text-[var(--text-dim)]">{t('settings.hapticsSub')}</div>
          </div>
          <Toggle on={ui.haptics} onClick={() => store.setUiPref('haptics', !ui.haptics)}
            labelledBy="haptics-label" describedBy="haptics-desc" />
        </div>

        {/* M24 — appearance only; the data reset lives at the bottom of the page. */}
        <div className="my-4 h-px bg-[var(--border)]" />
        <button onClick={() => askConfirm({ title: t('settings.resetUi'), message: t('settings.resetUiMsg'), confirmLabel: t('settings.resetUi'), onConfirm: () => store.resetUiPrefs() })}
          className="h-9 px-3 rounded-lg border border-[var(--border)] text-[11px] font-bold text-[var(--text-dim)] hover:text-[var(--text)]">
          {t('settings.resetUi')}
        </button>
      </div>

      {/* Formats and start-up (M10/M11/M12/M13) */}
      <div className="card p-5 md:p-6 anim-fade anim-delay-2">
        <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-4 flex items-center gap-2"><Clock className="w-3.5 h-3.5" /> {t('settings.formats')}</div>

        <div className="text-[12px] text-[var(--text)] font-medium mb-2">{t('settings.clock')}</div>
        <div className="flex gap-2 mb-4">
          {([['auto', t('settings.formatAuto')], ['24h', '13:00'], ['12h', '1:00 PM']] as const).map(([val, label]) => (
            <button key={val} onClick={() => store.setUiPref('clock', val)} aria-pressed={ui.clock === val}
              className={`flex-1 h-10 rounded-xl text-[12px] font-bold border transition-all ${ui.clock === val ? 'bg-[var(--primary)] text-white border-[var(--primary)]' : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)]'}`}>
              {label}
            </button>
          ))}
        </div>

        <div className="text-[12px] text-[var(--text)] font-medium mb-2">{t('settings.dateFormat')}</div>
        <div className="flex gap-2 mb-4 flex-wrap">
          {([['auto', t('settings.formatAuto')], ['dmy', '28 Jul 2026'], ['mdy', 'Jul 28, 2026'], ['ymd', '2026-07-28']] as const).map(([val, label]) => (
            <button key={val} onClick={() => store.setUiPref('dateFormat', val)} aria-pressed={ui.dateFormat === val}
              className={`h-10 px-3 rounded-xl text-[11px] font-bold border transition-all ${ui.dateFormat === val ? 'bg-[var(--primary)] text-white border-[var(--primary)]' : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)]'}`}>
              {label}
            </button>
          ))}
        </div>

        <div className="text-[12px] text-[var(--text)] font-medium mb-2">{t('settings.startView')}</div>
        <div className="flex gap-2 mb-4">
          {([['home', t('bottomNav.home')], ['calendar', t('bottomNav.calendar')], ['manage', t('bottomNav.manager')]] as const).map(([val, label]) => (
            <button key={val} onClick={() => store.setUiPref('startView', val)} aria-pressed={ui.startView === val}
              className={`flex-1 h-10 rounded-xl text-[12px] font-bold border transition-all ${ui.startView === val ? 'bg-[var(--primary)] text-white border-[var(--primary)]' : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)]'}`}>
              {label}
            </button>
          ))}
        </div>

        <div className="text-[12px] text-[var(--text)] font-medium mb-1">{t('settings.dayStart')}</div>
        <p className="text-[11px] text-[var(--text-dim)] mb-2">{t('settings.dayStartSub')}</p>
        <div className="flex gap-2 flex-wrap">
          {[0, 3, 4, 5, 6].map(hour => (
            <button key={hour} onClick={() => store.setUiPref('dayStartHour', hour)} aria-pressed={ui.dayStartHour === hour}
              aria-label={`${t('settings.dayStart')} ${hour === 0 ? t('settings.dayStartMidnight') : `${String(hour).padStart(2, '0')}:00`}`}
              className={`h-9 px-3 rounded-lg text-[11px] font-bold border transition-all mono ${ui.dayStartHour === hour ? 'bg-[var(--primary)] text-white border-[var(--primary)]' : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)]'}`}>
              {hour === 0 ? t('settings.dayStartMidnight') : `${String(hour).padStart(2, '0')}:00`}
            </button>
          ))}
        </div>
      </div>

      {/* Task behaviour */}
      <div className="card p-5 md:p-6 anim-fade anim-delay-2">
        <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-4 flex items-center gap-2"><Check className="w-3.5 h-3.5" /> {t('gtd.subtasks')}</div>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div id="auto-parent-label" className="text-[13px] text-[var(--text)] font-medium">{t('settings.autoCompleteParent')}</div>
            <div id="auto-parent-desc" className="text-[11px] text-[var(--text-dim)]">{t('settings.autoCompleteParentSub')}</div>
          </div>
          <Toggle on={store.autoCompleteParent} onClick={() => store.setAutoCompleteParent(!store.autoCompleteParent)}
            labelledBy="auto-parent-label" describedBy="auto-parent-desc" />
        </div>

        <div className="my-4 h-px bg-[var(--border)]" />
        {/* B15: opt-in, because moving dates behind the user's back is exactly
            what makes a planner untrustworthy for the people who don't want it. */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div id="auto-rollover-label" className="text-[13px] text-[var(--text)] font-medium">{t('settings.autoRollover')}</div>
            <div id="auto-rollover-desc" className="text-[11px] text-[var(--text-dim)]">
              {overdueNow > 0 ? t('settings.autoRolloverCount', { n: overdueNow }) : t('settings.autoRolloverSub')}
            </div>
          </div>
          <Toggle on={store.autoRolloverOverdue} onClick={() => store.setAutoRolloverOverdue(!store.autoRolloverOverdue)}
            labelledBy="auto-rollover-label" describedBy="auto-rollover-desc" />
        </div>
      </div>

      {/* Tags — rename and recolour apply everywhere at once (E10/E11/E12) */}
      <div className="card p-5 md:p-6 anim-fade anim-delay-2">
        <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-4 flex items-center gap-2"><Hash className="w-3.5 h-3.5" /> {t('tags.manage')}</div>
        {tags.length === 0
          ? <p className="text-[12px] text-[var(--text-dim)]">{t('tags.empty')}</p>
          : <div className="space-y-2">
              {tags.map(({ name, count }) => {
                const key = name.toLowerCase();
                const color = tagMeta.find(x => x.name === key)?.color || '';
                return (
                  <div key={name} className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5">
                    <input type="color" value={color || '#8b5cf6'} aria-label={`${t('tags.color')}: #${name}`}
                      onChange={e => store.setTagColor(name, e.target.value)}
                      className="w-8 h-8 rounded-lg border border-[var(--border)] bg-transparent shrink-0 cursor-pointer" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13px] font-medium text-[var(--text)] truncate"
                        style={color ? { color } : undefined}>#{name}</span>
                      <span className="block text-[11px] text-[var(--text-dim)]">{t('tags.usedIn', { n: count })}</span>
                    </span>
                    <button onClick={() => setRenaming({ name, value: name })}
                      className="hit h-9 px-3 rounded-lg border border-[var(--border)] text-[11px] font-bold text-[var(--text-dim)] hover:text-[var(--text)] shrink-0">
                      {t('tags.rename')}
                    </button>
                    <button aria-label={t('tags.removeTitle')}
                      onClick={() => askConfirm({
                        title: t('tags.removeTitle'), message: t('tags.removeMsg', { name }),
                        confirmLabel: t('common.delete'), danger: true,
                        onConfirm: () => store.removeTag(name),
                      })}
                      className="hit w-9 h-9 rounded-lg border border-red-500/30 text-red-400 grid place-items-center shrink-0">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>}
        {renaming && (
          <div className="mt-3 rounded-xl border border-[var(--primary)]/30 bg-[var(--primary)]/5 p-3">
            <label className="block text-[11px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-1.5">
              {t('tags.renamePrompt', { name: renaming.name })}
            </label>
            <div className="flex gap-2">
              <input value={renaming.value} autoFocus aria-label={t('tags.renamePrompt', { name: renaming.name })}
                onChange={e => setRenaming({ ...renaming, value: e.target.value })}
                onKeyDown={e => {
                  if (e.key === 'Enter') { store.renameTag(renaming.name, renaming.value); setRenaming(null); }
                  if (e.key === 'Escape') setRenaming(null);
                }}
                className="flex-1 h-10 rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3 text-[14px] text-[var(--text)] focus:outline-none" />
              <button onClick={() => { store.renameTag(renaming.name, renaming.value); setRenaming(null); }}
                disabled={!renaming.value.trim() || renaming.value.trim() === renaming.name}
                className="h-10 px-4 rounded-xl bg-[var(--primary)] text-white text-[12px] font-bold disabled:opacity-40">
                {t('common.save')}
              </button>
              <button onClick={() => setRenaming(null)} className="h-10 px-3 rounded-xl text-[12px] font-bold text-[var(--text-dim)]">
                {t('common.cancel')}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* App guide */}
      <div className="card p-5 md:p-6 anim-fade anim-delay-2">
        <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-4 flex items-center gap-2"><Sparkles className="w-3.5 h-3.5" /> {t('settings.guide')}</div>
        <p className="text-[12px] text-[var(--text-dim)] leading-relaxed mb-4">{t('settings.guideSub')}</p>
        <button
          onClick={resetIntroCourse}
          className="w-full h-10 rounded-xl bg-[var(--primary)]/10 border border-[var(--primary)]/25 text-[var(--primary)] text-[12px] font-bold flex items-center justify-center gap-1.5 hover:bg-[var(--primary)]/15 transition-colors"
        >
          <Sparkles className="w-4 h-4" />{t('settings.guideOpen')}
        </button>
      </div>

      {/* Security (I8, I10) */}
      <div className="card p-5 md:p-6 anim-fade anim-delay-2">
        <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-4 flex items-center gap-2"><Lock className="w-3.5 h-3.5" /> {t('settings.security')}</div>
        <p className="text-[12px] text-[var(--text-dim)] leading-relaxed mb-3">{t('settings.securitySub')}</p>

        {pinStage === 'entering' ? (
          <div className="space-y-2">
            <input type="password" inputMode="numeric" autoComplete="off" autoFocus value={pinDraft}
              onChange={e => { setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 8)); setPinError(''); }}
              aria-label={t('settings.pinEnter')} placeholder={t('settings.pinEnter')}
              className="w-full h-11 rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3 text-[14px] text-[var(--text)] mono focus:outline-none" />
            <input type="password" inputMode="numeric" autoComplete="off" value={pinRepeat}
              onChange={e => { setPinRepeat(e.target.value.replace(/\D/g, '').slice(0, 8)); setPinError(''); }}
              onKeyDown={e => { if (e.key === 'Enter') savePin(); }}
              aria-label={t('settings.pinRepeat')} placeholder={t('settings.pinRepeat')}
              className="w-full h-11 rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3 text-[14px] text-[var(--text)] mono focus:outline-none" />
            <p className="text-[11px] text-amber-400 leading-relaxed">{t('settings.pinNoRecovery')}</p>
            {pinError && <p role="alert" className="text-[11px] text-red-400">{pinError}</p>}
            <div className="flex gap-2">
              <button onClick={savePin} className="flex-1 h-10 rounded-xl bg-[var(--primary)] text-white text-[12px] font-bold">{t('common.save')}</button>
              <button onClick={cancelPin} className="h-10 px-4 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[12px] font-bold text-[var(--text)]">{t('common.cancel')}</button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2 flex-wrap">
            <button onClick={() => setPinStage('entering')}
              className="h-10 px-4 rounded-xl bg-[var(--primary)]/10 border border-[var(--primary)]/25 text-[var(--primary)] text-[12px] font-bold">
              {store.appLock ? t('settings.pinChange') : t('settings.pinSet')}
            </button>
            {store.appLock && (
              <button onClick={removePin}
                className="h-10 px-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-[12px] font-bold">
                {t('settings.pinRemove')}
              </button>
            )}
          </div>
        )}

        {store.appLock && pinStage === 'idle' && (
          <>
            <div className="my-4 h-px bg-[var(--border)]" />
            <div className="text-[12px] text-[var(--text)] font-medium mb-2">{t('settings.autoLock')}</div>
            <div className="flex gap-2 flex-wrap">
              {LOCK_TIMEOUTS.map(minutes => (
                <button key={minutes}
                  onClick={() => store.setAppLock({ ...store.appLock!, timeoutMinutes: minutes })}
                  aria-pressed={store.appLock!.timeoutMinutes === minutes}
                  aria-label={`${t('settings.autoLock')}: ${t('settings.autoLock.' + minutes)}`}
                  className={`h-9 px-3 rounded-lg text-[11px] font-bold border transition-all ${store.appLock!.timeoutMinutes === minutes ? 'bg-[var(--primary)] text-white border-[var(--primary)]' : 'bg-[var(--surface)] text-[var(--text-dim)] border-[var(--border)]'}`}>
                  {t('settings.autoLock.' + minutes)}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Help & feedback (R8, R9, R14) */}
      <div className="card p-5 md:p-6 anim-fade anim-delay-2">
        <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-4 flex items-center gap-2"><LifeBuoy className="w-3.5 h-3.5" /> {t('settings.help')}</div>
        <p className="text-[12px] text-[var(--text-dim)] leading-relaxed mb-3">{t('settings.helpSub')}</p>
        <button onClick={contactSupport}
          className="w-full h-10 rounded-xl bg-[var(--primary)]/10 border border-[var(--primary)]/25 text-[var(--primary)] text-[12px] font-bold flex items-center justify-center gap-1.5 hover:bg-[var(--primary)]/15 transition-colors">
          <Mail className="w-4 h-4" />{t('settings.contactSupport')}
        </button>
        <p className="text-[11px] text-[var(--text-dim)] leading-relaxed mt-2">{t('settings.contactSupportSub')}</p>

        <div className="my-4 h-px bg-[var(--border)]" />
        <p className="text-[12px] text-[var(--text-dim)] leading-relaxed mb-3">{t('settings.reportBugSub')}</p>
        <button onClick={reportBug}
          className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] text-[12px] font-bold flex items-center justify-center gap-1.5">
          <Bug className="w-4 h-4" />{t('settings.reportBug')}
        </button>
        {/* Shown, not hidden: nothing leaves the device that the user cannot
            read first — and it doubles as the fallback when no mail app opens. */}
        <details className="mt-2">
          <summary className="cursor-pointer text-[11px] font-medium text-[var(--text-dim)]">{t('settings.diagnostics')}</summary>
          <pre className="mono mt-2 p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[10px] text-[var(--text-dim)] whitespace-pre-wrap break-all">{diagnostics}</pre>
          <button onClick={() => copyText(diagnostics, 'diagnostics')}
            className="mt-2 h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[11px] font-bold text-[var(--text)] flex items-center gap-1.5">
            {copiedWhat === 'diagnostics' ? <Check className="w-3.5 h-3.5 text-[var(--primary)]" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedWhat === 'diagnostics' ? t('settings.diagnosticsCopied') : t('settings.diagnosticsCopy')}
          </button>
        </details>

        <div className="my-4 h-px bg-[var(--border)]" />
        <p className="text-[12px] text-[var(--text-dim)] leading-relaxed mb-3">{t('settings.shareAppSub')}</p>
        <button onClick={shareApp}
          className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] text-[12px] font-bold flex items-center justify-center gap-1.5">
          {copiedWhat === 'share' ? <Check className="w-4 h-4 text-[var(--primary)]" /> : canShare ? <Share2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          {copiedWhat === 'share' ? t('settings.diagnosticsCopied') : t('settings.shareApp')}
        </button>
      </div>

      {/* Data: full JSON backup + CSV task import + reset */}
      <div className="card p-5 md:p-6 anim-fade anim-delay-3">
        <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-4 flex items-center gap-2"><Download className="w-3.5 h-3.5" /> {t('settings.data')}</div>
        <p className="text-[12px] text-[var(--text-dim)] leading-relaxed mb-3">{t('settings.backupSub')}</p>
        <div className="grid grid-cols-2 gap-2">
          <input ref={backupRef} type="file" accept=".json,application/json" className="hidden" onChange={onBackupFile} />
          <button onClick={exportBackup} disabled={busy === 'backup'} aria-busy={busy === 'backup'} className="h-10 rounded-xl bg-[var(--primary)]/10 border border-[var(--primary)]/25 text-[12px] font-bold text-[var(--primary)] flex items-center justify-center gap-1.5 disabled:opacity-50">{busy === 'backup' ? <Spinner /> : <Download className="w-4 h-4" />}{t('settings.export')}</button>
          <button onClick={() => backupRef.current?.click()} className="h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[12px] font-bold text-[var(--text)] flex items-center justify-center gap-1.5"><Upload className="w-4 h-4" />{t('settings.import')}</button>
        </div>
        <div className="my-4 h-px bg-[var(--border)]" />
        <p className="text-[12px] text-[var(--text-dim)] leading-relaxed mb-1">{t('settings.exportOther')}</p>
        <p className="text-[11px] text-[var(--text-dim)] leading-relaxed mb-3">{t('settings.exportOtherSub')}</p>
        <div className="grid grid-cols-3 gap-2">
          <button onClick={() => downloadIcs(sessions, gtdTasks)}
            className="h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[11px] font-bold text-[var(--text)]">
            {t('settings.exportIcs')}
          </button>
          <button onClick={() => downloadCsv(gtdTasks, store.projects)}
            className="h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[11px] font-bold text-[var(--text)]">
            {t('settings.exportCsv')}
          </button>
          <button onClick={() => downloadMarkdown(gtdTasks, store.projects)}
            className="h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[11px] font-bold text-[var(--text)]">
            {t('settings.exportMd')}
          </button>
        </div>

        <div className="my-4 h-px bg-[var(--border)]" />
        <p className="text-[12px] text-[var(--text-dim)] leading-relaxed mb-3">{t('settings.importIcsSub')}</p>
        <input ref={icsRef} type="file" accept=".ics,text/calendar" className="hidden" onChange={onIcsFile} />
        <button onClick={() => icsRef.current?.click()} disabled={busy === 'ics'} aria-busy={busy === 'ics'}
          className="w-full h-10 rounded-xl bg-[var(--primary)]/10 border border-[var(--primary)]/25 text-[12px] font-bold text-[var(--primary)] flex items-center justify-center gap-1.5 disabled:opacity-50">
          {busy === 'ics' ? <Spinner /> : <Upload className="w-4 h-4" />}{t('settings.importIcs')}
        </button>

        <div className="my-4 h-px bg-[var(--border)]" />
        <p className="text-[12px] text-[var(--text-dim)] leading-relaxed mb-3">{t('settings.importSub')}</p>
        <div className="grid grid-cols-1 gap-2">
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={onImportFile} />
          <button onClick={() => fileRef.current?.click()} disabled={busy === 'csv'} aria-busy={busy === 'csv'} className="h-10 rounded-xl bg-[var(--primary)]/10 border border-[var(--primary)]/25 text-[12px] font-bold text-[var(--primary)] flex items-center justify-center gap-1.5 disabled:opacity-50">{busy === 'csv' ? <Spinner /> : <Download className="w-4 h-4" />}{t('settings.importCsv')}</button>
          {importMsg && (
            <div className="text-[12px] text-center py-1 font-medium text-[var(--text)]">
              {importMsg}
              {importDetail && (
                <details className="mt-1 text-[11px] font-normal text-[var(--text-dim)]">
                  <summary className="cursor-pointer">{t('common.details')}</summary>
                  <code className="mono block mt-1 break-all">{importDetail}</code>
                </details>
              )}
            </div>
          )}
          <button onClick={confirmReset} className="h-10 rounded-xl bg-red-500/10 border border-red-500/30 text-[12px] font-bold text-red-400 flex items-center justify-center gap-1.5"><Trash2 className="w-4 h-4" />{t('settings.reset')}</button>
        </div>
      </div>

      {/* Privacy (I14) — the text lives in the app because there is no site to
          host it on, and a policy nobody can read is not a policy. */}
      <div className="card p-5 md:p-6 anim-fade anim-delay-3">
        <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-4 flex items-center gap-2"><ShieldCheck className="w-3.5 h-3.5" /> {t('settings.privacy')}</div>
        <details>
          <summary className="cursor-pointer text-[12px] font-medium text-[var(--primary)]">{t('settings.privacyOpen')}</summary>
          <ul className="mt-3 space-y-2.5">
            {PRIVACY_POINTS.map(point => (
              <li key={point} className="text-[12px] text-[var(--text-dim)] leading-relaxed flex gap-2">
                <span aria-hidden="true" className="mt-1.5 w-1 h-1 rounded-full bg-[var(--primary)] shrink-0" />
                <span>{t(point)}</span>
              </li>
            ))}
          </ul>
        </details>
      </div>

      {/* About */}
      <div className="card p-5 md:p-6 anim-fade anim-delay-3">
        <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-widest mb-4 flex items-center gap-2"><Info className="w-3.5 h-3.5" /> {t('settings.about')}</div>
        <div className="space-y-2 text-[12px]">
          <div className="flex items-center justify-between"><span className="text-[var(--text-dim)]">{t('settings.appField')}</span><span className="text-[var(--text)]">Nebulla — {t('app.tagline')}</span></div>
          <div className="flex items-center justify-between"><span className="text-[var(--text-dim)]">{t('settings.version')}</span><span className="text-[var(--text)] mono">{APP_VERSION}</span></div>
          <div className="flex items-center justify-between"><span className="text-[var(--text-dim)]">{t('settings.weekStart')}</span><span className="text-[var(--text)]">{weekStartsOn === 1 ? t('settings.monday') : t('settings.sunday')}</span></div>
        </div>
      </div>
      </div>
      {pendingBackup && (
        <BackupImportPreview
          fileName={pendingBackup.fileName}
          inspection={pendingBackup.inspection}
          preview={pendingBackup.preview}
          onCancel={() => setPendingBackup(null)}
          onConfirm={confirmBackupImport}
        />
      )}
    </>
  );
}
