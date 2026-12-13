import { host, type Surface } from './browser-events';
type Properties = Record<string, unknown>;
type Payload = { event: string; properties: Properties; $set_once?: Properties };
interface Visit {
  key?: string;
  hostname: string;
  webdriver: boolean;
  dnt?: string | null;
  globalPrivacyControl?: boolean;
  optOut: string | null;
}

export function allowsAnalytics(visit: Visit): boolean {
  return (
    Boolean(visit.key?.trim()) &&
    visit.hostname === host &&
    !visit.webdriver &&
    !visit.globalPrivacyControl &&
    !['1', 'yes'].includes(visit.dnt ?? '') &&
    !['0', 'false', 'no'].includes(visit.optOut ?? '')
  );
}

function canLoad(key: string): boolean {
  const preference = '__ph_opt_in_out_' + key;
  try {
    const cookie = document.cookie.split('; ').find((value) => value.startsWith(preference + '='));
    return allowsAnalytics({
      key,
      hostname: location.hostname,
      webdriver: navigator.webdriver,
      dnt: navigator.doNotTrack ?? (window as Window & { doNotTrack?: string }).doNotTrack,
      globalPrivacyControl: (navigator as Navigator & { globalPrivacyControl?: boolean })
        .globalPrivacyControl,
      optOut: localStorage.getItem(preference) ?? cookie?.split('=')[1] ?? null,
    });
  } catch {
    // A browser that blocks access to consent storage gets no analytics.
    return false;
  }
}

const dimensions = {
  opencoaster_game_started: { mode: ['sandbox', 'scenario', 'resume'] },
  opencoaster_renderer_selected: { renderer: ['WebGL2', 'Canvas2D'] },
  opencoaster_coaster_cam_opened: {},
  opencoaster_trailer_played: {},
  opencoaster_link_clicked: {
    destination: ['github', 'download', 'youtube', 'story', 'nori', 'jiro', 'game'],
  },
  $pageview: {},
  $autocapture: { $event_type: ['click'] },
};

const campaign = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
const common = [
  'token',
  'distinct_id',
  '$device_id',
  '$session_id',
  '$window_id',
  '$lib',
  '$lib_version',
  '$process_person_profile',
  '$browser',
  '$os',
  '$device_type',
  ...campaign,
];

function pick(source: Properties, keys: string[]): Properties {
  return Object.fromEntries(
    keys
      .filter((key) => ['string', 'number', 'boolean'].includes(typeof source[key]))
      .map((key) => [key, source[key]]),
  );
}

// The SDK adds page titles, DOM attributes and first-touch profile data independently.
export function filterEvent(payload: Payload, surface: Surface): Payload | null {
  if (!Object.hasOwn(dimensions, payload.event)) return null;
  const path = surface === 'game' ? '/' : '/trailer/';
  const properties: Properties = {
    ...pick(payload.properties, common),
    product: 'opencoaster',
    surface,
    $host: host,
    $pathname: path,
    $current_url: 'https://' + host + path,
  };
  const allowed: Record<string, string[]> = dimensions[payload.event as keyof typeof dimensions];
  for (const [key, values] of Object.entries(allowed)) {
    const value = payload.properties[key];
    if (typeof value !== 'string' || !values.includes(value)) return null;
    properties[key] = value;
  }
  payload.properties = properties;
  if (payload.$set_once)
    payload.$set_once = pick(
      payload.$set_once,
      campaign.map((key) => '$initial_' + key),
    );
  return payload;
}

export type Capture = (event: keyof typeof dimensions, properties?: Properties) => void;
type PostHog = { init(key: string, config: Properties): void; capture: Capture };

// Console diagnostics are independent of PostHog consent and network delivery.
function consoleControls() {
  const preference = 'nori.analytics.console';
  let enabled = false;
  try {
    enabled = localStorage.getItem(preference) === 'true';
  } catch {
    // Keep the per-page default when storage is blocked.
  }
  function set(value: boolean) {
    enabled = value;
    try {
      localStorage.setItem(preference, String(value));
    } catch {
      // The in-memory setting still applies.
    }
    return value;
  }
  const controls = { enable: () => set(true), disable: () => set(false), status: () => enabled };
  Object.assign(window, { noriAnalytics: controls });
  return controls;
}

export async function loadMarketing(key: string, surface: Surface): Promise<Capture | undefined> {
  const diagnostics = consoleControls();
  if (!canLoad(key)) return;
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.src = 'https://us-assets.i.posthog.com/static/array.js';

    script.onerror = reject;
    script.onload = () => resolve();
    document.head.append(script);
  });
  const sdk = (window as Window & { posthog?: PostHog }).posthog;
  if (!sdk || !canLoad(key)) return;
  sdk.init(key, {
    api_host: 'https://us.i.posthog.com',
    defaults: '2026-05-30',
    person_profiles: 'always',
    respect_dnt: true,
    disable_session_recording: true,
    advanced_disable_flags: true,
    capture_pageview: true,
    capture_pageleave: false,
    request_batching: false,
    autocapture: { dom_event_allowlist: ['click'], element_allowlist: ['a'] },
    mask_all_text: true,
    mask_all_element_attributes: true,
    rageclick: false,
    before_send: (payload: Payload) => {
      const safe = filterEvent(payload, surface);
      if (safe && diagnostics.status()) console.info('[analytics]', safe.event, safe.properties);
      return safe;
    },
  });

  return sdk.capture.bind(sdk);
}
