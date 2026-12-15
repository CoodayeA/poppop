import { useEffect, useState } from 'react';

export type AppRoute =
  | { page: 'clearing'; slug?: string }
  | { page: 'meadow' }
  | { page: 'friends' }
  | { page: 'invite'; code: string }
  | { page: 'hatch'; inviteCode?: string }
  | { page: 'settings'; slug: string };

export function parseRoute(pathname: string, search = ''): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/') return { page: 'clearing' };
  if (clean === '/meadow') return { page: 'meadow' };
  if (clean === '/friends') return { page: 'friends' };
  if (clean === '/hatch') {
    const inviteCode = new URLSearchParams(search).get('invite')?.trim() || undefined;
    return { page: 'hatch', inviteCode };
  }
  const inviteMatch = /^\/invite\/([a-zA-Z0-9_-]+)$/.exec(clean);
  if (inviteMatch) return { page: 'invite', code: inviteMatch[1] };
  const settingsMatch = /^\/c\/([a-z0-9-]+)\/settings$/i.exec(clean);
  if (settingsMatch) return { page: 'settings', slug: settingsMatch[1].toLowerCase() };
  const clearingMatch = /^\/c\/([a-z0-9-]+)$/i.exec(clean);
  if (clearingMatch) return { page: 'clearing', slug: clearingMatch[1].toLowerCase() };
  return { page: 'clearing' };
}

const listeners = new Set<() => void>();

export function navigate(to: string): void {
  const current = window.location.pathname + window.location.search;
  if (current === to) return;
  window.history.pushState(null, '', to);
  for (const listener of listeners) listener();
}

export function useRoute(): AppRoute {
  const [route, setRoute] = useState<AppRoute>(() =>
    parseRoute(window.location.pathname, window.location.search),
  );

  useEffect(() => {
    const sync = () => setRoute(parseRoute(window.location.pathname, window.location.search));
    listeners.add(sync);
    window.addEventListener('popstate', sync);
    return () => {
      listeners.delete(sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);

  return route;
}
