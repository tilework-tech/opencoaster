import type { Capture } from './analytics';
export type Surface = 'game' | 'trailer';
export const host = 'opencoaster.noriagentic.com';

export function destination(url: Pick<URL, 'protocol' | 'hostname' | 'pathname'>) {
  if (url.protocol !== 'https:') return;
  switch (url.hostname) {
    case 'github.com':
      return url.pathname.endsWith('.mp4') ? 'download' : 'github';
    case 'youtu.be':
    case 'www.youtube.com':
      return 'youtube';
    case '12gramsofcarbon.com':
      return 'story';
    case 'noriagentic.com':
      return url.pathname.startsWith('/jiro-') ? 'jiro' : 'nori';
    case host:
      return url.pathname === '/' ? 'game' : undefined;
  }
}

let send: Capture | undefined;

export const track: Capture = (event, properties) => {
  try {
    send?.(event, properties);
  } catch {
    // SDK failures must never interrupt a game transition or navigation.
    send = undefined;
  }
};

export function startAnalytics(surface: Surface): void {
  const key = import.meta.env.VITE_POSTHOG_KEY;
  if (!import.meta.env.PROD || !key || location.hostname !== host || navigator.webdriver) return;

  const pending: Parameters<Capture>[] = [];
  send = (...args) => {
    if (pending.length < 32) pending.push(args);
  };
  document.addEventListener(
    'click',
    (event) => {
      const link =
        event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href]');
      if (!link) return;
      const target = destination(link);
      if (target) track('opencoaster_link_clicked', { destination: target });
    },
    true,
  );

  async function load() {
    try {
      const { loadMarketing } = await import('./analytics');
      send = await loadMarketing(key, surface);
      if (send) for (const args of pending) track(...args);
    } catch {
      // Content blockers can prevent either the module or the SDK from loading.
      send = undefined;
    }
    pending.length = 0;
  }
  window.addEventListener(
    'load',
    () => {
      if (window.requestIdleCallback) window.requestIdleCallback(load, { timeout: 2000 });
      else setTimeout(load, 0);
    },
    { once: true },
  );
}
