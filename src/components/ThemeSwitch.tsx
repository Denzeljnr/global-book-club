'use client';

import { useState } from 'react';
import { THEME_COOKIE, type Theme } from '@/lib/theme';

export function ThemeSwitch({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState(initial);

  function choose(next: Theme) {
    setTheme(next);
    document.documentElement.dataset.theme = next;
    document.cookie = `${THEME_COOKIE}=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
  }

  return (
    <label className="ml-auto flex items-center gap-2">
      <span className="hint">Colours</span>
      <select className="input !w-auto" value={theme} onChange={(e) => choose(e.target.value as Theme)}>
        <option value="auto">Match my device</option>
        <option value="light">Day</option>
        <option value="dark">Evening</option>
      </select>
    </label>
  );
}
