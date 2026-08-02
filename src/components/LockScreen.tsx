import { useEffect, useState } from 'react';
import { Delete, Lock } from 'lucide-react';
import { useStore } from '../store';
import { useT } from '../i18n';
import { hapticTick } from '../utils/haptics';
import { PIN_MAX, verifyPin } from '../domain/appLock';

/**
 * I8 — the PIN screen.
 *
 * Covers everything, including the navigation, and offers no way past itself
 * except the PIN. There is no "forget PIN" door: the data is on this device
 * only, so a reset door would be a door for anyone holding the phone. Someone
 * who truly forgets can reinstall — and the settings screen says so before the
 * PIN is ever set.
 */
export function LockScreen() {
  const t = useT();
  const record = useStore(s => s.appLock);
  const setLocked = useStore(s => s.setLocked);
  const [entry, setEntry] = useState('');
  const [wrong, setWrong] = useState(false);

  // Judged when the entry reaches the stored length: no "unlock" button to
  // reach for, and no verdict while the PIN is still being typed.
  useEffect(() => {
    if (!record || entry.length < record.length) return;
    let cancelled = false;
    verifyPin(entry, record).then(ok => {
      if (cancelled) return;
      if (ok) { setLocked(false); setEntry(''); return; }
      setWrong(true);
      setEntry('');
      window.setTimeout(() => setWrong(false), 900);
    });
    return () => { cancelled = true; };
  }, [entry, record, setLocked]);

  const press = (digit: string) => {
    hapticTick();
    setWrong(false);
    setEntry(current => (current.length >= (record?.length ?? PIN_MAX) ? current : current + digit));
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={t('lock.title')}
      className="fixed inset-0 z-[400] bg-[var(--bg)] flex flex-col items-center justify-center px-6"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="w-12 h-12 rounded-2xl bg-[var(--primary)]/12 grid place-items-center text-[var(--primary)] mb-4">
        <Lock className="w-6 h-6" />
      </div>
      <h1 className="text-[18px] font-bold text-[var(--text)]">{t('lock.title')}</h1>
      <p className="text-[12px] text-[var(--text-dim)] mt-1 h-4" role="status">
        {wrong ? t('lock.wrong') : t('lock.subtitle')}
      </p>

      <div className="flex gap-3 my-7" aria-hidden="true">
        {Array.from({ length: record?.length ?? 4 }, (_, i) => (
          <span key={i} className={`w-3 h-3 rounded-full transition-colors ${
            wrong ? 'bg-red-400' : i < entry.length ? 'bg-[var(--primary)]' : 'bg-[var(--border)]'}`} />
        ))}
      </div>

      <div className="grid grid-cols-3 gap-3 w-full max-w-[280px]">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(digit => (
          <button key={digit} onClick={() => press(digit)}
            className="h-14 rounded-2xl bg-[var(--surface)] border border-[var(--border)] text-[20px] font-bold text-[var(--text)] active:bg-[var(--surface-2)]">
            {digit}
          </button>
        ))}
        <span />
        <button onClick={() => press('0')}
          className="h-14 rounded-2xl bg-[var(--surface)] border border-[var(--border)] text-[20px] font-bold text-[var(--text)] active:bg-[var(--surface-2)]">
          0
        </button>
        <button onClick={() => { hapticTick(); setEntry(current => current.slice(0, -1)); }}
          aria-label={t('lock.delete')}
          className="h-14 rounded-2xl grid place-items-center text-[var(--text-dim)] active:bg-[var(--surface-2)]">
          <Delete className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}
