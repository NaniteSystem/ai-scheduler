import { useEffect } from 'react';
import { useStore } from '../store';
import { ACCENTS } from '../domain/uiPrefs';

/**
 * Push the appearance preferences onto the document root (M4/M6/M7/M8/M18).
 *
 * They are applied as CSS custom properties and classes on `<html>` rather than
 * threaded through components: the theme is already set on three separate roots
 * (app shell, onboarding, intro course), and a fourth thing to remember to pass
 * is a fourth place to forget.
 */
export function useAppearance(theme: 'light' | 'dark'): void {
  const prefs = useStore(s => s.uiPrefs);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--font-scale', String(prefs.fontScale));

    const accent = ACCENTS[prefs.accent] ?? ACCENTS.default;
    if (prefs.accent === 'default') {
      // Hand the built-in palette back to the stylesheet rather than freezing
      // today's hex values into inline styles that later themes cannot override.
      root.style.removeProperty('--primary');
      root.style.removeProperty('--primary-2');
      root.style.removeProperty('--grad');
    } else {
      const base = theme === 'dark' ? accent.dark : accent.light;
      root.style.setProperty('--primary', base);
      root.style.setProperty('--primary-2', `color-mix(in srgb, ${base} 72%, white)`);
      root.style.setProperty('--grad', `linear-gradient(135deg, ${base} 0%, color-mix(in srgb, ${base} 70%, white) 100%)`);
    }

    root.classList.toggle('amoled', prefs.amoled && theme === 'dark');
    root.classList.toggle('density-compact', prefs.density === 'compact');
    root.classList.toggle('reduce-motion', prefs.reduceMotion);
  }, [prefs.fontScale, prefs.accent, prefs.amoled, prefs.density, prefs.reduceMotion, theme]);
}
