import { screenToWorld } from '../../render/projection';
import { terrainTileAppearance } from '../../render/world-art';
import { terrainMaterial } from '../../sim/map/styles';
import { TILE_UNITS } from '../../sim/core/constants';
import { RideInfo, RIDE_INFO_STRIDE, SNAPSHOT_STRIDE } from '../../worker/snapshot';
import type { Snapshot } from '../../worker/snapshot';
import type { MapData } from '../../render/renderer';
import { element } from '../dom';
import { collectParkIncidents, INCIDENT_KINDS } from '../park-incident-data';
import type { TabSpec, UiWindow } from '../window-manager';
import type { UiContext, WindowController } from '../ui-types';

export const MAP_TABS: readonly TabSpec[] = [
  { id: 'people', label: 'Guests', icon: 'guests' },
  { id: 'rides', label: 'Objects', icon: 'rides' },
];

const SURFACE_COLOURS = [
  '#4f9a3c',
  '#d6c27a',
  '#3f86c4',
  '#8d8d8d',
  '#8a6a44',
  '#777b80',
  '#a79a72',
];
const TERRAIN_REFRESH_MS = 1500;

export interface MapPoint {
  x: number;
  y: number;
}

/** Diamond minimap projection: tile (x, y) of a `size`-tile-square map to canvas pixels. */
export function tileToMap(x: number, y: number, size: { width: number; height: number }): MapPoint {
  return { x: x - y + size.height, y: (x + y) / 2 };
}

export function mapToTile(
  px: number,
  py: number,
  size: { width: number; height: number },
): MapPoint {
  return {
    x: Math.floor((px - size.height + 2 * py) / 2),
    y: Math.floor((2 * py - px + size.height) / 2),
  };
}

/** Park overview: terrain diamond with guests/staff/rides filter toggles; tapping moves the camera. */
export function openMapWindow(ctx: UiContext): WindowController {
  const filters = { guests: true, staff: true, rides: false, alerts: true };
  const filterBoxes: Record<keyof typeof filters, HTMLInputElement> = {} as Record<
    keyof typeof filters,
    HTMLInputElement
  >;
  const content = element('div', 'minimap-content');
  const winRef: { current: UiWindow | null } = { current: null };
  const moveToTab = (tabId: string): void => {
    if (tabId === 'people') {
      filters.guests = true;
      filters.staff = true;
      filters.rides = false;
    } else if (tabId === 'rides') {
      filters.guests = false;
      filters.staff = false;
      filters.rides = true;
    }
    for (const [key, box] of Object.entries(filterBoxes) as Array<
      [keyof typeof filters, HTMLInputElement]
    >) {
      box.checked = filters[key];
    }
    winRef.current?.pane(tabId).append(content);
  };
  const { window: win, created } = ctx.windows.open({
    id: 'map',
    title: 'Map',
    kind: 'map',
    width: 340,
    tabs: MAP_TABS,
    onTab: (tabId) => {
      moveToTab(tabId);
    },
  });
  winRef.current = win;
  const canvas = element('canvas', 'minimap');
  canvas.setAttribute('aria-label', 'Park map');
  const terrain = document.createElement('canvas');
  let drawnFor: MapData | null = null;
  let drawnAt = 0;
  let size = { width: 0, height: 0 };

  canvas.addEventListener('click', (event) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || size.width === 0) return;
    const px = ((event.clientX - rect.left) / rect.width) * canvas.width;
    const py = ((event.clientY - rect.top) / rect.height) * canvas.height;
    const tile = mapToTile(px, py, size);
    if (tile.x >= 0 && tile.y >= 0 && tile.x < size.width && tile.y < size.height)
      ctx.actions.locate(tile.x, tile.y);
  });

  const filterBar = element('div', 'minimap-filters');
  filterBar.setAttribute('role', 'group');
  filterBar.setAttribute('aria-label', 'Map layers');
  const filterSpecs: ReadonlyArray<{
    key: keyof typeof filters;
    label: string;
    color: string;
  }> = [
    { key: 'guests', label: 'Guests', color: '#ffffff' },
    { key: 'staff', label: 'Staff', color: '#ffd34d' },
    { key: 'rides', label: 'Rides', color: '#ff5a4d' },
    { key: 'alerts', label: 'Alerts', color: '#ff996f' },
  ];
  for (const spec of filterSpecs) {
    const label = element('label', 'minimap-filter');
    const box = element('input');
    box.type = 'checkbox';
    box.checked = filters[spec.key];
    box.addEventListener('change', () => {
      filters[spec.key] = box.checked;
    });
    const dot = element('span', 'minimap-swatch');
    dot.style.background = spec.color;
    dot.setAttribute('aria-hidden', 'true');
    label.append(box, dot, element('span', undefined, spec.label));
    filterBar.append(label);
    filterBoxes[spec.key] = box;
  }
  content.append(canvas, filterBar, element('p', 'ui-help', 'Tap the map to move the view.'));
  if (created) {
    win.pane(win.activeTab).append(content);
  }

  const paintTerrain = (map: MapData): void => {
    terrain.width = map.width + map.height;
    terrain.height = Math.ceil((map.width + map.height) / 2) + 1;
    const g = terrain.getContext('2d');
    if (!g) return;
    g.fillStyle = '#0d1318';
    g.fillRect(0, 0, terrain.width, terrain.height);
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const i = y * map.width + x;
        const wet = (map.waterLevel?.[i] ?? 0) > map.heights[i];
        g.fillStyle = wet
          ? SURFACE_COLOURS[2]
          : (SURFACE_COLOURS[map.surface[i]] ??
            terrainMaterial(terrainTileAppearance(map, i)).color);
        const p = tileToMap(x, y, map);
        g.fillRect(p.x, p.y, 2, 1);
      }
    }
  };

  return {
    update(snapshot: Snapshot | null) {
      const map = ctx.actions.map();
      if (!map || !snapshot) return;
      const now = performance.now();
      if (map !== drawnFor || now - drawnAt > TERRAIN_REFRESH_MS) {
        drawnFor = map;
        drawnAt = now;
        size = { width: map.width, height: map.height };
        paintTerrain(map);
      }
      if (canvas.width !== terrain.width) {
        canvas.width = terrain.width;
        canvas.height = terrain.height;
      }
      const g = canvas.getContext('2d');
      if (!g) return;
      g.drawImage(terrain, 0, 0);
      if (filters.guests) {
        g.fillStyle = '#ffffff';
        for (let i = 0, o = 0; i < snapshot.guests.count; i++, o += SNAPSHOT_STRIDE) {
          const p = tileToMap(
            snapshot.guests.data[o] / TILE_UNITS,
            snapshot.guests.data[o + 1] / TILE_UNITS,
            map,
          );
          g.fillRect(p.x, p.y, 1, 1);
        }
      }
      if (filters.staff) {
        g.fillStyle = '#ffd34d';
        for (let i = 0, o = 0; i < snapshot.staff.count; i++, o += SNAPSHOT_STRIDE) {
          const p = tileToMap(
            snapshot.staff.data[o] / TILE_UNITS,
            snapshot.staff.data[o + 1] / TILE_UNITS,
            map,
          );
          g.fillRect(p.x - 1, p.y - 1, 3, 3);
        }
      }
      if (filters.rides) {
        g.fillStyle = '#ff5a4d';
        for (let i = 0; i < snapshot.rides.count; i++) {
          const o = i * RIDE_INFO_STRIDE;
          const p = tileToMap(
            snapshot.rideInfo[o + RideInfo.RideX],
            snapshot.rideInfo[o + RideInfo.RideY],
            map,
          );
          g.fillRect(p.x - 2, p.y - 2, 5, 5);
        }
      }
      if (filters.alerts) {
        const incidents = collectParkIncidents(snapshot, map);
        for (const kind of INCIDENT_KINDS) {
          for (const incident of incidents[kind]) {
            const point = tileToMap(incident.x, incident.y, map);
            g.fillStyle = '#281711';
            g.fillRect(point.x - 3, point.y - 3, 7, 7);
            g.fillStyle = kind === 'weak-barrier' ? '#ffd16e' : '#ff996f';
            g.fillRect(point.x - 2, point.y - 2, 5, 5);
            g.fillStyle = '#281711';
            g.fillRect(point.x, point.y - 1, 1, 2);
            g.fillRect(point.x, point.y + 2, 1, 1);
          }
        }
      }
      // Show current main camera viewport box so the player can orient themselves.
      const cam = ctx.actions.camera();
      if (cam && cam.zoom > 0) {
        const halfW = window.innerWidth / (2 * cam.zoom);
        const halfH = window.innerHeight / (2 * cam.zoom);
        const corners = [
          screenToWorld(cam.x - halfW, cam.y - halfH, 0, cam.rotation, map),
          screenToWorld(cam.x + halfW, cam.y - halfH, 0, cam.rotation, map),
          screenToWorld(cam.x + halfW, cam.y + halfH, 0, cam.rotation, map),
          screenToWorld(cam.x - halfW, cam.y + halfH, 0, cam.rotation, map),
        ].map(([tx, ty]) => tileToMap(tx, ty, map));
        g.strokeStyle = '#fff5cc';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(corners[0]!.x, corners[0]!.y);
        for (let i = 1; i < corners.length; i++) g.lineTo(corners[i]!.x, corners[i]!.y);
        g.closePath();
        g.stroke();
      }
    },
  };
}
