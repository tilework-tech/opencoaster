import { worldToScreen } from '../render/projection';
import type { Camera, MapData } from '../render/renderer';
import { TalkPhase } from '../sim/zoo/keeper-talks';
import { ShowPhase } from '../sim/zoo/marine-shows';
import type { Snapshot } from '../worker/snapshot';
import { button, element, setText } from './dom';
import { icon } from './icons';
import type { IconName } from './icons';
import { collectParkIncidents, INCIDENT_KINDS } from './park-incident-data';
import type { IncidentKind, ParkIncident } from './park-incident-data';
import './park-incidents.css';

const PRESENTATION: Record<IncidentKind, { label: string; plural: string; icon: IconName }> = {
  ride: { label: 'broken ride', plural: 'broken rides', icon: 'rides' },
  animal: { label: 'escaped animal', plural: 'escaped animals', icon: 'locate' },
  'breached-barrier': { label: 'breached barrier', plural: 'breached barriers', icon: 'demolish' },
  'weak-barrier': { label: 'weak barrier', plural: 'weak barriers', icon: 'scenery' },
};

interface IncidentGroup {
  readonly control: HTMLButtonElement;
  readonly caption: HTMLElement;
  readonly markers: HTMLElement[];
  located: string | null;
}

/** Persistent alerts and world-anchored pins driven by the same live incident list. */
export class ParkIncidents {
  private readonly hud = element('section', 'park-incidents');
  private readonly mapMarkers = element('div', 'park-incident-markers');
  private readonly groups = new Map<IncidentKind, IncidentGroup>();
  private readonly talkMarkers: Array<{ root: HTMLElement; label: HTMLElement }> = [];
  private readonly marineShowMarkers: Array<{ root: HTMLElement; label: HTMLElement }> = [];
  private snapshot: Snapshot | null = null;
  private map: MapData | null = null;
  private incidents = collectParkIncidents(null, null);

  constructor(
    root: HTMLElement,
    notices: HTMLElement,
    private readonly camera: Camera,
  ) {
    this.hud.hidden = true;
    this.hud.setAttribute('aria-label', 'Urgent park events');
    this.mapMarkers.setAttribute('aria-hidden', 'true');
    for (const kind of INCIDENT_KINDS) {
      const { icon: art } = PRESENTATION[kind];
      const control = button('', () => this.locate(kind), 'park-incident-control');
      control.dataset.kind = kind;
      control.hidden = true;
      const caption = element('span');
      control.append(icon(art, 16), caption);
      this.hud.append(control);
      this.groups.set(kind, { control, caption, markers: [], located: null });
    }
    notices.append(this.hud);
    root.append(this.mapMarkers);
  }

  draw(
    snapshot: Snapshot | null,
    map: MapData | null,
    viewport: { width: number; height: number },
  ): void {
    if (snapshot !== this.snapshot || map !== this.map) {
      this.snapshot = snapshot;
      this.map = map;
      this.incidents = collectParkIncidents(snapshot, map);
      this.refreshControls();
    }
    for (const [kind, group] of this.groups) {
      let drawn = 0;
      for (const incident of this.incidents[kind]) {
        const [worldX, worldY] = this.position(incident);
        const x = viewport.width / 2 + (worldX - this.camera.x) * this.camera.zoom;
        const y = viewport.height / 2 + (worldY - this.camera.y) * this.camera.zoom;
        if (x < -16 || x > viewport.width + 16 || y < 0 || y > viewport.height + 30) continue;
        const marker = group.markers[drawn] ?? this.addMarker(kind, group);
        const transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        if (marker.style.transform !== transform) marker.style.transform = transform;
        drawn++;
      }
      while (group.markers.length > drawn) group.markers.pop()?.remove();
    }
    let talksDrawn = 0;
    const talks = snapshot?.zoo?.talks;
    if (talks && map) {
      for (const talk of talks) {
        if (talk.phase === TalkPhase.Idle) continue;
        const level = (map.heights[talk.tile] ?? 0) + 2;
        const [worldX, worldY] = worldToScreen(talk.x, talk.y, level, this.camera.rotation, map);
        const x = viewport.width / 2 + (worldX - this.camera.x) * this.camera.zoom;
        const y = viewport.height / 2 + (worldY - this.camera.y) * this.camera.zoom;
        if (x < -80 || x > viewport.width + 80 || y < 0 || y > viewport.height + 40) continue;
        let marker = this.talkMarkers[talksDrawn];
        if (!marker) {
          const root = element('span', 'keeper-talk-marker');
          const pill = element('span', 'keeper-talk-pill');
          const label = element('span');
          pill.append(icon('keeperTalk', 16), label);
          root.append(pill);
          this.mapMarkers.append(root);
          marker = { root, label };
          this.talkMarkers.push(marker);
        }
        const transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        if (marker.root.style.transform !== transform) marker.root.style.transform = transform;
        marker.root.dataset.phase = talk.phase === TalkPhase.Active ? 'active' : 'gathering';
        const text =
          talk.phase === TalkPhase.Active
            ? `Keeper Talk Live · ${talk.currentAttendance} watching`
            : `Keeper Talk Starting...`;
        setText(marker.label, text);
        talksDrawn++;
      }
    }
    while (this.talkMarkers.length > talksDrawn) this.talkMarkers.pop()?.root.remove();
    let showsDrawn = 0;
    const shows = snapshot?.zoo?.marineShows;
    if (shows && map) {
      for (const show of shows) {
        if (show.phase === ShowPhase.Idle) continue;
        const [worldX, worldY] = worldToScreen(
          show.bannerX,
          show.bannerY,
          show.bannerLevel,
          this.camera.rotation,
          map,
        );
        const x = viewport.width / 2 + (worldX - this.camera.x) * this.camera.zoom;
        const y = viewport.height / 2 + (worldY - this.camera.y) * this.camera.zoom;
        if (x < -120 || x > viewport.width + 120 || y < 0 || y > viewport.height + 50) continue;
        let marker = this.marineShowMarkers[showsDrawn];
        if (!marker) {
          const root = element('span', 'marine-show-marker');
          const pill = element('span', 'marine-show-pill');
          const label = element('span');
          pill.append(icon('water', 16), label);
          root.append(pill);
          this.mapMarkers.append(root);
          marker = { root, label };
          this.marineShowMarkers.push(marker);
        }
        const transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        if (marker.root.style.transform !== transform) marker.root.style.transform = transform;
        marker.root.dataset.phase = show.phase === ShowPhase.Active ? 'active' : 'gathering';
        const splashText =
          show.currentSplashZoneGuests > 0 ? ` · ${show.currentSplashZoneGuests} Splash Zone` : '';
        const text =
          show.phase === ShowPhase.Active
            ? `LIVE Splash Show! · ${show.currentAttendance} watching${splashText}`
            : `Splash Show Starting · ${show.currentAttendance} seated`;
        setText(marker.label, text);
        showsDrawn++;
      }
    }
    while (this.marineShowMarkers.length > showsDrawn) this.marineShowMarkers.pop()?.root.remove();
  }

  dispose(): void {
    this.talkMarkers.length = 0;
    this.marineShowMarkers.length = 0;
    this.hud.remove();
    this.mapMarkers.remove();
  }

  private refreshControls(): void {
    let active = false;
    for (const [kind, group] of this.groups) {
      const incidents = this.incidents[kind];
      const hidden = incidents.length === 0;
      if (group.control.hidden !== hidden) group.control.hidden = hidden;
      if (!incidents.length) {
        group.located = null;
        continue;
      }
      active = true;
      const { label, plural } = PRESENTATION[kind];
      setText(group.caption, `${incidents.length} ${incidents.length === 1 ? label : plural}`);
      const hint = incidents.length === 1 ? `Locate ${incidents[0].name}` : `Locate next ${label}`;
      if (group.control.title !== hint) group.control.title = hint;
    }
    if (this.hud.hidden === active) this.hud.hidden = !active;
  }

  private locate(kind: IncidentKind): void {
    const incidents = this.incidents[kind];
    const group = this.groups.get(kind);
    if (!group || !incidents.length) return;
    const previous = incidents.findIndex(({ id }) => id === group.located);
    const next = incidents[(previous + 1) % incidents.length];
    group.located = next.id;
    [this.camera.x, this.camera.y] = this.position(next);
  }

  private position(incident: ParkIncident): [number, number] {
    return worldToScreen(incident.x, incident.y, incident.level, this.camera.rotation, this.map!);
  }

  private addMarker(kind: IncidentKind, group: IncidentGroup): HTMLElement {
    const marker = element('span', 'park-incident-marker');
    marker.dataset.kind = kind;
    const pin = element('span', 'park-incident-pin');
    pin.append(icon(PRESENTATION[kind].icon, 16));
    marker.append(pin);
    this.mapMarkers.append(marker);
    group.markers.push(marker);
    return marker;
  }
}
