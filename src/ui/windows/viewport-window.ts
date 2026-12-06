import { TILE_UNITS, Z_STEP } from '../../sim/core/constants';
import { RIDE_CATALOG } from '../../sim/rides/ride-types';
import { RideInfo, RIDE_INFO_STRIDE, SNAPSHOT_STRIDE } from '../../worker/snapshot';
import type { Snapshot } from '../../worker/snapshot';
import { button, element } from '../dom';
import { InspectionViewport, liveViewport } from '../live-viewport';
import type { ViewportTarget } from '../live-viewport';
import type { UiContext, WindowController } from '../ui-types';
import type { WindowKind } from '../window-manager';
import { parseFollowTarget, resolveFollowTarget } from '../../render/follow-target';
import type { FollowPosition, FollowTarget } from '../../render/follow-target';
import type { MapData } from '../../render/renderer';
import { PIECES_BY_ID } from '../../sim/track/catalog';
import { PieceFlag } from '../../sim/track/track-types';
import { trackPieceType } from '../../worker/track-metadata';
import { carsForCapacity } from '../../sim/vehicles/ride-trains';
import { zooView } from '../zoo-data';

interface ViewOption {
  value: string;
  label: string;
  position: FollowPosition;
}

function targetOptions(snapshot: Snapshot | null): ViewOption[] {
  if (!snapshot) return [];
  const options: ViewOption[] = [];
  for (let i = 0; i < snapshot.guests.count; i++) {
    const id = snapshot.guestIds[i] ?? 0;
    if (id > 0) {
      const offset = i * SNAPSHOT_STRIDE;
      options.push({
        value: `guest:${id}`,
        label: `Guest ${id + 1}`,
        position: {
          x: snapshot.guests.data[offset] ?? 0,
          y: snapshot.guests.data[offset + 1] ?? 0,
          z: snapshot.guests.data[offset + 2] ?? 0,
        },
      });
    }
  }
  for (let i = 0; i < snapshot.staff.count; i++) {
    const id = snapshot.staffIds[i] ?? 0;
    if (id > 0)
      options.push({
        value: `staff:${id}`,
        label: snapshot.staffNames.get(id) || `Staff ${id + 1}`,
        position: {
          x: snapshot.staff.data[i * SNAPSHOT_STRIDE] ?? 0,
          y: snapshot.staff.data[i * SNAPSHOT_STRIDE + 1] ?? 0,
          z: snapshot.staff.data[i * SNAPSHOT_STRIDE + 2] ?? 0,
        },
      });
  }
  const rides = Math.min(
    snapshot.rides.count,
    Math.floor(snapshot.rideInfo.length / RIDE_INFO_STRIDE),
  );
  for (let i = 0; i < rides; i++) {
    const offset = i * RIDE_INFO_STRIDE;
    const id = snapshot.rideInfo[offset + RideInfo.Id] ?? -1;
    if (id < 0) continue;
    const type = snapshot.rideInfo[offset + RideInfo.Type] ?? -1;
    options.push({
      value: `ride:${id}`,
      label: `${RIDE_CATALOG[type as keyof typeof RIDE_CATALOG]?.name ?? 'Ride'} ${id + 1}`,
      position: {
        x: (snapshot.rideInfo[offset + RideInfo.RideX] ?? 0) * TILE_UNITS + TILE_UNITS / 2,
        y: (snapshot.rideInfo[offset + RideInfo.RideY] ?? 0) * TILE_UNITS + TILE_UNITS / 2,
        z: (snapshot.rideInfo[offset + RideInfo.BaseLevel] ?? 0) * Z_STEP,
      },
    });
  }
  return options;
}

export function openViewportWindow(ctx: UiContext, id: string): WindowController {
  const { window: win, created } = ctx.windows.open({
    id,
    title: 'Viewport',
    kind: 'map' satisfies WindowKind,
    width: 340,
  });
  const search = element('input', 'viewport-target-search');
  search.type = 'search';
  search.placeholder = 'Find guest, staff, or ride';
  search.setAttribute('aria-label', 'Find target');
  const select = element('select', 'viewport-target');
  select.setAttribute('aria-label', 'Follow target');
  const surface = liveViewport('', 'Live viewport');
  let availableTargets: ViewOption[] = [];
  const targetPositions = new Map<string, FollowPosition>();
  const locate = button(
    'Locate',
    () => {
      const position = targetPositions.get(select.value);
      if (position)
        ctx.actions.locate(
          Math.floor(position.x / TILE_UNITS),
          Math.floor(position.y / TILE_UNITS),
        );
    },
    'ui-button',
  );
  let selectedOption: ViewOption | null = null;
  let lastQuery: string | null = null;
  let lastSnapshotRevision = -1;
  const refreshOptions = (query: string): void => {
    const options = query
      ? availableTargets
          .filter((option) => option.label.toLocaleLowerCase().includes(query))
          .slice(0, 100)
      : [];
    const visibleOptions = selectedOption
      ? [selectedOption, ...options.filter((option) => option.value !== selectedOption?.value)]
      : options;
    select.replaceChildren(
      new Option(
        selectedOption?.label ?? 'Search for a guest, staff member, or ride',
        selectedOption?.value ?? '',
      ),
      ...visibleOptions
        .filter((option) => option.value !== selectedOption?.value)
        .map((option) => new Option(option.label, option.value)),
    );
    select.value = selectedOption?.value ?? '';
  };
  select.addEventListener('change', () => {
    const option = select.selectedOptions[0];
    selectedOption = availableTargets.find((target) => target.value === option?.value) ?? null;
    if (selectedOption) targetPositions.set(selectedOption.value, selectedOption.position);
    surface.dataset.liveViewport = select.value;
    search.value = '';
    lastQuery = '';
    refreshOptions('');
  });
  if (created) win.pane().append(search, select, surface, locate);
  return {
    update(snapshot) {
      if (!snapshot) return;
      const query = search.value.trim().toLocaleLowerCase();
      const selectedTarget = selectedOption && parseFollowTarget(selectedOption.value);
      const selectedPosition = selectedTarget && resolveFollowTarget(snapshot, selectedTarget);
      const targetLost = selectedOption !== null && selectedPosition === null;
      if (selectedPosition && selectedOption) {
        selectedOption.position = selectedPosition;
        targetPositions.set(selectedOption.value, selectedPosition);
      } else {
        selectedOption = null;
        targetPositions.clear();
        surface.dataset.liveViewport = '';
      }
      const initialTargets = lastQuery === null;
      const queryChanged = query !== lastQuery;
      const snapshotChanged = snapshot.revision !== lastSnapshotRevision;
      if (initialTargets || queryChanged || (query && snapshotChanged)) {
        availableTargets = targetOptions(snapshot);
        if (initialTargets) selectedOption = availableTargets[0] ?? null;
        lastQuery = query;
        lastSnapshotRevision = snapshot.revision;
        if (selectedOption) targetPositions.set(selectedOption.value, selectedOption.position);
        surface.dataset.liveViewport = selectedOption?.value ?? '';
        refreshOptions(query);
      } else if (targetLost) {
        refreshOptions(query);
      }
    },
  };
}

/**
 * Per-species Inspector mini-view framing: vertical center lift (in Z levels) so tall animals
 * and wide-winged / fanned-train birds are centered cleanly with zero cropping at 2× zoom.
 */
const ANIMAL_VIEWPORT_FRAMING: Readonly<
  Partial<Record<number, readonly [midZLevels: number, baseZoom: number]>>
> = {
  0: [0.75, 1.35], // lion
  1: [0.88, 1.3], // zebra
  2: [1.12, 1.1], // elephant
  3: [1.62, 0.92], // giraffe
  4: [0.9, 1.25], // bison
  5: [1.18, 1.1], // moose
  6: [0.75, 1.3], // brown-bear
  7: [0.62, 1.35], // gray-wolf
  8: [0.45, 1.4], // red-fox
  9: [0.55, 1.35], // snow-leopard
  10: [1.12, 1.12], // ostrich
  11: [0.48, 1.45], // penguin
  12: [0.74, 1.32], // bengal-tiger
  13: [0.82, 1.25], // polar-bear
  14: [0.72, 1.22], // hippopotamus
  15: [0.84, 1.2], // black-rhinoceros
  16: [0.7, 1.35], // giant-panda
  17: [1.06, 1.16], // greater-flamingo
  18: [0.86, 1.28], // western-gorilla
  19: [0.36, 1.26], // nile-crocodile
  20: [0.48, 1.3], // bottlenose-dolphin
  21: [0.72, 1.12], // orca
  22: [0.56, 1.18], // great-white-shark
  23: [0.42, 1.15], // manta-ray
  24: [0.38, 1.32], // green-sea-turtle
  25: [0.46, 1.24], // giant-pacific-octopus
  26: [0.6, 1.16], // beluga-whale
  27: [0.44, 1.32], // coral-reef-fish
  28: [0.66, 1.32], // scarlet-macaw
  29: [0.64, 1.36], // toco-toucan
  30: [0.68, 1.34], // snowy-owl
  31: [0.78, 1.16], // bald-eagle (heroic soaring wingspan)
  32: [0.78, 1.18], // indian-peafowl (male fanned courtship train)
  33: [1.04, 1.16], // crowned-crane (tall neck & golden sunburst crown)
};

/** Stable entity IDs remain the camera targets even when snapshot slots are compacted. */
export function entityViewport(
  ctx: UiContext,
  label: string,
  target: FollowTarget,
): InspectionViewport {
  return new InspectionViewport(ctx.actions, label, (snapshot) => {
    const position = resolveFollowTarget(snapshot, target);
    if (!position) return [];
    let framed = position;
    let zoom = 1.35;
    if (target.kind === 'animal' && snapshot) {
      const slot = snapshot.animalIds.indexOf(target.id);
      if (slot >= 0 && slot < snapshot.animals.count) {
        const packed = snapshot.animals.data[slot * SNAPSHOT_STRIDE + 3] ?? 0;
        const speciesId = packed >>> 16;
        const poseState = (packed >>> 8) & 0xff;
        const juvenile = (packed & 3) === 1;
        const framing = ANIMAL_VIEWPORT_FRAMING[speciesId];
        if (framing) {
          const heightScale = (juvenile ? 0.67 : 1) * (poseState === 3 ? 0.55 : 1);
          framed = {
            x: position.x,
            y: position.y,
            z: position.z + Math.round(framing[0] * heightScale * Z_STEP),
          };
          zoom = framing[1];
        }
      }
    }
    return [
      {
        label,
        position: framed,
        zoom,
        guestId: target.kind === 'guest' ? target.id : undefined,
      },
    ];
  });
}

function layerPosition(data: Int32Array, offset: number): FollowPosition {
  return { x: data[offset], y: data[offset + 1], z: data[offset + 2] };
}

export function rideViewportTargets(snapshot: Snapshot, rideId: number): ViewportTarget[] {
  const { rides, rideInfo, tracks, cars } = snapshot;
  let rideOffset = -1;
  for (let row = 0; row < rides.count; row++) {
    const offset = row * RIDE_INFO_STRIDE;
    if (rideInfo[offset + RideInfo.Id] === rideId) {
      rideOffset = offset;
      break;
    }
  }
  if (rideOffset < 0) return [];
  const definition =
    RIDE_CATALOG[rideInfo[rideOffset + RideInfo.Type] as keyof typeof RIDE_CATALOG];
  const station: ViewportTarget = {
    label: 'Ride overview',
    position: {
      x: (rideInfo[rideOffset + RideInfo.RideX] + 0.5) * TILE_UNITS,
      y: (rideInfo[rideOffset + RideInfo.RideY] + 0.5) * TILE_UNITS,
      z: rideInfo[rideOffset + RideInfo.BaseLevel] * Z_STEP,
    },
    zoom: 0.85,
  };
  if (!definition?.usesTrack) return [station];
  for (let i = 0; i < tracks.count; i++) {
    const offset = i * SNAPSHOT_STRIDE;
    const word = tracks.data[offset + 3];
    if (word >>> 16 !== rideId) continue;
    if (!(PIECES_BY_ID[trackPieceType(word)]?.flags & PieceFlag.Station)) continue;
    station.label = 'Station';
    station.position = layerPosition(tracks.data, offset);
    break;
  }

  const targets = [station];
  // Snapshot cars are grouped by train in simulation order. Each train on this ride uses the
  // same consist, so its first published car is a representative position even on banked track.
  const carsPerTrain = carsForCapacity(rideInfo[rideOffset + RideInfo.Capacity] || 16);
  let car = 0;
  for (let i = 0; i < cars.count; i++) {
    const offset = i * SNAPSHOT_STRIDE;
    if (cars.data[offset + 3] >>> 16 !== rideId) continue;
    if (car++ % carsPerTrain === 0) {
      targets.push({
        label: `Train ${targets.length}`,
        position: layerPosition(cars.data, offset),
        zoom: 1.25,
      });
    }
  }
  return targets;
}

/** Finds a tight world-space frame for the enclosure, including irregular footprints. */
export function exhibitViewportTarget(
  membership: Uint16Array,
  map: MapData,
  exhibitId: number,
): ViewportTarget | null {
  let left = map.width;
  let right = -1;
  let top = map.height;
  let bottom = -1;
  let ground = 0;
  let count = 0;
  for (let index = 0; index < membership.length; index++) {
    if (membership[index] !== exhibitId) continue;
    const x = index % map.width;
    const y = Math.floor(index / map.width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    ground += map.heights[index] ?? 0;
    count++;
  }
  if (!count) return null;
  return {
    label: 'Exhibit',
    position: {
      x: ((left + right + 1) * TILE_UNITS) / 2,
      y: ((top + bottom + 1) * TILE_UNITS) / 2,
      z: (ground * Z_STEP) / count,
    },
    zoom: Math.max(0.25, Math.min(1, 5 / (right - left + bottom - top + 2))),
  };
}

export function exhibitViewport(ctx: UiContext, exhibitId: number): InspectionViewport {
  let lastMap: MapData | null = null;
  let lastGeometry: number | Uint16Array | undefined;
  let targets: ViewportTarget[] = [];
  return new InspectionViewport(ctx.actions, 'Live exhibit view', (snapshot, map) => {
    const zoo = zooView(snapshot);
    if (!zoo?.exhibits.some(({ id }) => id === exhibitId)) return [];
    const geometry = zoo.geometryRevision ?? zoo.exhibitOf;
    if (map !== lastMap || geometry !== lastGeometry) {
      const target = exhibitViewportTarget(zoo.exhibitOf, map, exhibitId);
      targets = target ? [target] : [];
      lastMap = map;
      lastGeometry = geometry;
    }
    return targets;
  });
}
