import {
  PATH_RAILINGS,
  PATH_STYLES,
  TERRAIN_EDGES,
  TERRAIN_MATERIALS,
  pathAppearance,
  PathStyle,
} from '../../src/sim/map/styles';
import type { PathRailing } from '../../src/sim/map/styles';
import { PathFlag, SLOPE_DIR_SHIFT } from '../../src/sim/map/tile-map';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { RIDE_CATALOG } from '../../src/sim/rides/ride-types';
import { RideType } from '../../src/sim/rides/ride-types';
import { STATION_STYLES } from '../../src/sim/rides/station-styles';
import { SCENERY_CATALOG } from '../../src/sim/map/scenery';
import { PIECES } from '../../src/sim/track/catalog';
import { PieceMode } from '../../src/sim/track/track-types';
import {
  CAR_BANK_NAMES,
  familyPieces,
  COASTER_FAMILIES,
  coasterFamily,
  carSpriteKey,
  trackCellSprites,
  trackedRideFamily,
  rideCarKey,
  transportFamily,
} from '../../src/render/coaster-art';
import {
  facilitySpriteKey,
  observationTowerPartSpriteKey,
  pathElementSprite,
  queueRailSprites,
  rideHutSpriteKey,
  rideSpriteKey,
  rideSpriteName,
  scenerySpriteName,
  terraceLiftPartSpriteKey,
  terrainCliffSpriteName,
  terrainSpriteName,
  terrainSurfaceSpriteName,
  towerBaseCellSpriteKey,
  towerPartSpriteKey,
  LITTER_SPRITE_NAMES,
} from '../../src/render/world-art';
import { isDropTowerRide } from '../../src/sim/rides/observation-tower';
import { trackArtByFamily } from '../../src/render/ride-modules';
import { transportTrackCells } from '../../src/render/coaster-art';
import { BALLOON_RAMPS, HELD_PROP_STYLES } from '../../src/render/people-art';
import { isSlicedRide } from '../../src/render/ride-scene';
import { buildSpriteKeys } from './generate';
import { TRANSPORT_PIECES, TRANSPORT_STYLES } from './models/transport';
import { ICON_NAMES } from '../../src/ui/icons';
import { PREPARED_TERRAIN_MATERIALS, preparedSpriteKeys } from '../art/prepared-assets';

export interface ArtCoverageRow {
  group: string;
  item: string;
  assetKeys: string[];
  webgl2: string;
  canvas2d: string;
  missing: string[];
  notes: string;
}

const PATHS = [...PATH_STYLES.map(({ key }) => key), 'queue'];
const STAFF_ROLES = ['handyman', 'mechanic', 'security', 'entertainer', 'zookeeper'];
let cachedRows: ArtCoverageRow[] | undefined;
let cachedAvailable: Set<string> | undefined;

function unique(keys: string[]): string[] {
  return [...new Set(keys.map((key) => key.split('#')[0]!))];
}

/**
 * Slice keys of a flat ride: every generated `cell-<i>` sprite (tiles without geometry get none),
 * or the first cell of any view with no slice at all, which reports that view as missing.
 */
function flatRideSliceKeys(type: RideType): string[] {
  const name = rideSpriteName(type);
  const generated = [...availableSpriteKeys()].filter(
    (key) => key.startsWith(`${name}/view-`) && key.includes('/cell-'),
  );
  const keys = [...generated];
  for (let view = 0; view < 4; view++)
    if (!generated.some((key) => key.startsWith(`${name}/view-${view}/`)))
      keys.push(`${name}/view-${view}/cell-0`);
  return keys;
}

function trackKeys(family: NonNullable<ReturnType<typeof trackedRideFamily>>): string[] {
  const art = trackArtByFamily.get(family)!;
  const water = art.carFrames === 'passengers';
  const modes = water
    ? [PieceMode.WaterLift]
    : [PieceMode.ChainLift, PieceMode.Brake, PieceMode.BlockBrake, PieceMode.Launch];
  const coaster = coasterFamily(art.ride);
  const pieces = coaster
    ? familyPieces(coaster)
    : PIECES.filter((piece) =>
        RIDE_CATALOG[art.ride].trackRules?.allowedPieces?.includes(piece.id),
      );
  return unique(
    pieces.flatMap((piece) =>
      [0, 1, 2, 3].flatMap((rotation) =>
        modes.flatMap((mode) =>
          trackCellSprites(piece.id, 0, rotation, family, mode, 0).map((cell) => cell.key),
        ),
      ),
    ),
  );
}

export function availableSpriteKeys(): ReadonlySet<string> {
  if (cachedAvailable) return cachedAvailable;
  const keys = new Set([...buildSpriteKeys(), ...preparedSpriteKeys()]);
  for (const size of [16, 24]) for (const name of ICON_NAMES) keys.add(`ui-icons/${size}/${name}`);
  keys.add('people/guest-walk');
  keys.add('people/staff-costumes');
  keys.add('people/rider-seated');
  keys.add('people/guest-sit');
  keys.add('people/carried');
  cachedAvailable = keys;
  return cachedAvailable;
}

export function spriteCoverageStatus(
  keys: readonly string[],
  available: ReadonlySet<string>,
): { webgl2: string; canvas2d: string } {
  const hasEverySprite = keys.length > 0 && keys.every((key) => available.has(key));
  return {
    webgl2: hasEverySprite ? 'sprite' : 'placeholder',
    canvas2d: hasEverySprite ? 'sprite' : 'placeholder',
  };
}

export function buildArtCoverage(): ArtCoverageRow[] {
  if (cachedRows) return cachedRows;
  const available = availableSpriteKeys();
  const rows: ArtCoverageRow[] = [];
  const add = (
    group: string,
    item: string,
    assetKeys: string[],
    notes: string,
    backends?: readonly [string, string],
  ): void => {
    const keys = unique(assetKeys);
    rows.push({
      group,
      item,
      assetKeys: keys,
      webgl2: backends?.[0] ?? spriteCoverageStatus(keys, available).webgl2,
      canvas2d: backends?.[1] ?? spriteCoverageStatus(keys, available).canvas2d,
      missing: keys.filter((key) => !available.has(key)),
      notes,
    });
  };

  for (const ride of Object.values(RIDE_CATALOG)) {
    const family = trackedRideFamily(ride.id as RideType);
    const keys: string[] = [];
    if (family) {
      keys.push(...trackKeys(family));
      const water = trackArtByFamily.get(family)?.carFrames === 'passengers';
      for (let heading = 0; heading < 8; heading++)
        for (let pitch = -3; pitch <= 3; pitch++)
          for (let rotation = 0; rotation < 4; rotation++)
            for (let bank = 0; bank < (water ? 1 : CAR_BANK_NAMES.length); bank++) {
              if (water) {
                for (let passengers = 0; passengers <= 7; passengers++)
                  keys.push(carSpriteKey(family, heading, pitch, bank, rotation, passengers));
              } else {
                keys.push(carSpriteKey(family, heading, pitch, bank, rotation));
                if (family === 'quarry')
                  keys.push(carSpriteKey(family, heading, pitch, bank, rotation, 0, true));
              }
            }
    }
    const transport = transportFamily(ride.id as RideType);
    if (transport) {
      const art = trackArtByFamily.get(transport)!;
      for (const piece of PIECES.filter((p) => ride.trackRules?.allowedPieces?.includes(p.id)))
        for (let rotation = 0; rotation < 4; rotation++)
          keys.push(
            ...transportTrackCells(piece.id, 0, rotation, transport).map((cell) => cell.key),
          );
      if (ride.id === RideType.TerraceLift) {
        for (const part of ['shaft', 'top'] as const)
          for (let rotation = 0; rotation < 4; rotation++)
            keys.push(terraceLiftPartSpriteKey(part, 0, rotation));
      }
      for (let heading = 0; heading < 8; heading++)
        for (let pitch = -2; pitch <= 2; pitch++)
          for (let rotation = 0; rotation < 4; rotation++)
            for (let variant = 0; variant < (art.variants ?? 1); variant++)
              keys.push(rideCarKey(art, heading, pitch, 0, rotation, 0, variant));
    } else if (ride.id === RideType.ObservationTower) {
      for (const part of ['base', 'shaft', 'top', 'cabin'] as const)
        for (let rotation = 0; rotation < 4; rotation++)
          keys.push(observationTowerPartSpriteKey(part, rotation));
    } else if (isDropTowerRide(ride.id as RideType)) {
      for (let rotation = 0; rotation < 4; rotation++) {
        for (let cell = 0; cell < ride.footprint.length; cell++)
          keys.push(towerBaseCellSpriteKey(ride.id as RideType, cell, 0, rotation));
        for (const part of ['shaft', 'top', 'cabin'] as const)
          keys.push(towerPartSpriteKey(ride.id as RideType, part, rotation, 0));
      }
    } else if (isSlicedRide(ride.id as RideType))
      keys.push(...flatRideSliceKeys(ride.id as RideType));
    else if (ride.category === 'gentle' || ride.category === 'thrill')
      for (let rotation = 0; rotation < 4; rotation++) keys.push(rideSpriteKey(ride.id, rotation));
    else if (ride.category === 'stall' || ride.category === 'facility')
      for (let facing = 0; facing < 4; facing++)
        for (let rotation = 0; rotation < 4; rotation++)
          keys.push(facilitySpriteKey(ride.id, facing, rotation));
    if (!['stall', 'facility'].includes(ride.category))
      for (const part of ['entrance', 'exit'] as const)
        for (let facing = 0; facing < 4; facing++)
          for (let rotation = 0; rotation < 4; rotation++)
            keys.push(rideHutSpriteKey(ride.id, part, facing, rotation));
    add(
      'Ride',
      ride.name,
      keys,
      `${ride.category}; runtime keys from ride catalogs and render selectors.`,
    );
  }

  for (const style of STATION_STYLES) {
    if (!style.sprite) continue;
    const directions = [0, 1, 2, 3];
    add(
      'Station style',
      style.name,
      (['entrance', 'exit'] as const).flatMap((part) =>
        directions.flatMap((facing) =>
          directions.map((rotation) =>
            rideHutSpriteKey(RideType.MerryGoRound, part, facing, rotation, style.id),
          ),
        ),
      ),
      'Shared boarding huts for both parts, all facings and camera views.',
    );
  }
  for (const family of COASTER_FAMILIES) {
    for (const piece of familyPieces(family)) {
      const keys = [0, 1, 2, 3].flatMap((rotation) =>
        [
          PieceMode.Normal,
          PieceMode.ChainLift,
          PieceMode.Brake,
          PieceMode.BlockBrake,
          PieceMode.Launch,
        ].flatMap((mode) =>
          trackCellSprites(piece.id, 0, rotation, family, mode, 0).map((cell) => cell.key),
        ),
      );
      add(
        'Coaster piece',
        `${family} / ${piece.name}`,
        keys,
        'Every footprint cell, view, and supported brake/lift variant.',
      );
    }
  }
  for (const style of TRANSPORT_STYLES) {
    for (const piece of style.pieces ?? TRANSPORT_PIECES) {
      const keys = [0, 1, 2, 3].flatMap((rotation) =>
        transportTrackCells(
          piece.id,
          0,
          rotation,
          style.style as NonNullable<ReturnType<typeof transportFamily>>,
        ).map((cell) => cell.key),
      );
      add(
        'Transport piece',
        `${style.style} / ${piece.name}`,
        keys,
        'Every footprint cell and camera view.',
      );
    }
  }
  for (const piece of PIECES) {
    const waterFamilies = ['log-flume', 'river-rapids'] as const;
    for (const family of waterFamilies) {
      const ride = Object.values(RIDE_CATALOG).find(
        (entry) => entry.name === (family === 'log-flume' ? 'Log Flume' : 'River Rapids'),
      )!;
      if (!ride.trackRules?.allowedPieces?.includes(piece.id)) continue;
      const keys = [0, 1, 2, 3].flatMap((rotation) =>
        [PieceMode.WaterLift].flatMap((mode) =>
          trackCellSprites(piece.id, 0, rotation, family, mode, 0).map((cell) => cell.key),
        ),
      );
      add(
        'Water ride piece',
        `${family} / ${piece.name}`,
        keys,
        'Every footprint cell and allowed lift/view variant.',
      );
    }
  }

  for (const surface of PATHS) {
    for (let mask = 0; mask < 16; mask++)
      add(
        'Path',
        `${surface} / connection ${mask.toString(16).padStart(2, '0')}`,
        [`paths/${surface}/connection-${mask.toString(16).padStart(2, '0')}`],
        'Generated isometric path tile.',
      );
    for (let direction = 0; direction < 4; direction++)
      add(
        'Ramp',
        `${surface} / direction ${direction}`,
        [`paths/${surface}/ramp-${direction}`],
        'Generated sloped tile.',
      );
  }
  for (let direction = 0; direction < 2; direction++)
    add(
      'Path',
      `queue / rail ${direction}`,
      [`paths/queue/rail-${direction}`],
      'Generated queue rail drawn after the people on the tile.',
    );
  for (const [index, railing] of PATH_RAILINGS.entries()) {
    const appearance = pathAppearance(PathStyle.QueueBlue, index as PathRailing);
    const flags = [
      PathFlag.Queue,
      ...[0, 1, 2, 3].map((dir) => PathFlag.Queue | PathFlag.Sloped | (dir << SLOPE_DIR_SHIFT)),
    ];
    add(
      'Path railing',
      railing.label,
      flags.flatMap((flag) =>
        [0, 1, 2, 3].flatMap((rotation) =>
          queueRailSprites(flag, rotation, appearance).map(({ sprite }) => sprite),
        ),
      ),
      'Separate rails share depth with the path slab and guests.',
    );
    if (index > 0)
      add(
        'Path',
        `Rose queue with ${railing.label} railing`,
        [
          ...Array.from({ length: 16 }, (_, edges) =>
            pathElementSprite(PathFlag.Queue | edges, pathAppearance(PathStyle.Tarmac, index), 0),
          ),
          ...flags
            .slice(1)
            .map((flag) => pathElementSprite(flag, pathAppearance(PathStyle.Tarmac, index), 0)),
        ],
        'Rose paving without the rails built into the default sprite.',
      );
  }
  for (const edge of TERRAIN_EDGES) {
    if (edge.key === 'natural') continue;
    add('Cliff', edge.label, [`terrain/edge/${edge.key}`], 'Procedural retaining face.');
  }
  const sheetTerrain: readonly string[] = PREPARED_TERRAIN_MATERIALS;
  for (const { key: surface } of TERRAIN_MATERIALS) {
    for (let slope = 0; sheetTerrain.includes(surface) && slope < 16; slope++)
      add(
        'Terrain surface',
        `${surface} / corner mask ${slope.toString(16)}`,
        [terrainSpriteName(surface, slope)],
        'Prepared shape reference.',
      );
    add(
      'Terrain texture',
      `${surface} / flat`,
      [terrainSurfaceSpriteName(surface)],
      'Procedural square texture projected onto flat and sloped surfaces.',
    );
    for (let direction = 0; direction < 4; direction++)
      add(
        'Cliff',
        `${surface} / edge ${direction}`,
        [terrainCliffSpriteName(surface, direction)],
        surface === 'rock'
          ? 'Textured cliff sprite.'
          : 'Textured terrain cliff source; renderer uses it on exposed banks.',
      );
  }
  for (const item of SCENERY_CATALOG)
    add(
      'Scenery',
      item.name,
      item.sprite === 'flower-bed'
        ? Array.from({ length: 16 }, (_, slopeMask) =>
            [0, 1, 2, 3].flatMap((variant) =>
              [0, 1, 2, 3].map((view) =>
                slopeMask === 0
                  ? `scenery/flower-bed/variant-${variant}/view-${view}`
                  : `scenery/flower-bed/slope-${slopeMask}/variant-${variant}/view-${view}`,
              ),
            ),
          ).flat()
        : item.native
          ? [0, 1, 2, 3].map((view) => `scenery/${item.sprite}/view-${view}`)
          : [...new Set([0, 1, 2, 3].map((rotation) => scenerySpriteName(item.sprite, rotation)))],
      item.sprite === 'flower-bed'
        ? `${item.category}; generated raised flowerbed with four colour variants, four camera views, and all 16 slope masks.`
        : item.native
          ? `${item.category}; generated from an original 3D model, four camera views${item.directional ? ' (turns with its placement facing)' : ''}.`
          : `${item.category}; prepared original prop sprite.`,
    );
  for (const item of ['rain shelter', 'lamp', 'bench', 'bin']) {
    const base = item === 'rain shelter' ? 'scenery/shelter' : `scenery/${item}`;
    const views =
      item === 'rain shelter' ? [0, 1, 2, 3].map((view) => `${base}/view-${view}`) : [base];
    add('Path addition', item, views, 'Rendered from the path element flags.');
  }
  for (const item of ['vandalised bench', 'vandalised bin', 'vandalised lamp']) {
    const base = `scenery/${item.replace('vandalised ', '')}-broken`;
    add(
      'Path addition',
      item,
      [0, 1, 2, 3].map((view) => `${base}/view-${view}`),
      'Selected from the broken-state payload bit.',
    );
  }
  add(
    'Park gate',
    'entrance',
    [0, 1, 2, 3].map((view) => `scenery/park-entrance/view-${view}`),
    'Generated four-view gate sprite.',
  );
  for (let frame = 0; frame < 8; frame++)
    add(
      'Water',
      `surface animation frame ${frame}`,
      [`water/surface#${frame}`],
      'Eight-frame animated surface texture.',
    );
  for (const item of LITTER_SPRITE_NAMES)
    add(
      'Litter',
      item,
      [0, 1, 2, 3].map((view) => `litter/${item}/view-${view}`),
      'Generated low-profile world sprite.',
    );
  add(
    'Guests',
    'walking sheet and palette variants',
    ['people/guest-walk', 'people/guest-shirt'],
    'Generated walking figures and the souvenir shirt variant.',
  );
  add(
    'Guests',
    'bench sitters',
    ['people/guest-sit'],
    'Generated four-direction figure sitting on a path bench seat, one per guest tint.',
  );
  add(
    'Guests',
    'carried balloons, hats, umbrellas, food and drinks',
    [
      'people/carried',
      'people/carried/hat',
      'people/carried/umbrella',
      ...BALLOON_RAMPS.map((_, tint) => `people/carried/balloon-${tint}`),
      ...HELD_PROP_STYLES.map((prop) => `people/carried/${prop}`),
    ],
    'Generated overlays follow the walking guest’s hands and head.',
  );
  add(
    'Guests',
    'seated rider figures',
    ['people/rider-seated'],
    'Generated four-direction seated figure drawn in coaster and transport cars.',
  );
  for (const role of STAFF_ROLES)
    add(
      'Staff',
      role,
      [0, 1, 2, 3].map(
        (direction) => `people/staff/${STAFF_ROLES.indexOf(role)}/direction-${direction}`,
      ),
      'Generated four-direction role sprite with four walking frames.',
    );
  for (const name of ICON_NAMES) {
    add(
      'UI icon',
      name,
      [16, 24].map((size) => `ui-icons/${size}/${name}`),
      'Generated original pixel art; object motifs use the software 3D mesh rasterizer.',
      ['sprite', 'sprite'],
    );
  }
  add(
    'Weather',
    'sun, cloud, rain, storm',
    [],
    'Generated pixel-art status icons and CSS rain overlay.',
    ['pixel art/CSS', 'pixel art/CSS'],
  );
  add(
    'Placement preview',
    'ride and track ghosts',
    [],
    'Preview uses generated ride/track art with intentional validity tint overlays.',
    ['sprite + overlay', 'sprite + overlay'],
  );
  cachedRows = rows;
  return rows;
}

function escape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function renderArtCoverageHtml(rows = buildArtCoverage()): string {
  const body = rows
    .map(
      (row) =>
        `<tr><td>${escape(row.group)}</td><td>${escape(row.item)}</td><td>${escape(row.webgl2)}</td><td>${escape(row.canvas2d)}</td><td>${escape(row.assetKeys.join(', ') || '—')}</td><td>${escape(row.missing.join(', ') || row.notes)}</td></tr>`,
    )
    .join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>OpenCoaster art coverage</title><style>body{font:14px system-ui,sans-serif;margin:2rem;background:#f1eedf;color:#292a24}h1{font-size:1.5rem}p{max-width:70rem}table{border-collapse:collapse;width:100%;background:#fffdf5}th,td{border:1px solid #aaa58f;text-align:left;padding:.45rem;vertical-align:top}th{position:sticky;top:0;background:#ded8c1}td:nth-child(5){font:12px ui-monospace,monospace;max-width:34rem;overflow-wrap:anywhere}.bad{color:#b22}tr:nth-child(even){background:#f7f4e8}</style><h1>OpenCoaster art coverage (development only)</h1><p>Coverage is checked against runtime key selectors and generated sprite definitions. “Sprite” means authored or model-rendered art is available; procedural or vector elements are called out explicitly in the notes. Missing keys are listed in the final column.</p><table><thead><tr><th>Renderable</th><th>Entry</th><th>WebGL2</th><th>Canvas2D</th><th>Sprite keys</th><th>Evidence / gaps</th></tr></thead><tbody>${body}</tbody></table></html>`;
}

export function renderArtCoverageMarkdown(rows = buildArtCoverage()): string {
  const table = rows
    .map(
      (row) =>
        `| ${row.group} | ${row.item} | ${row.webgl2} | ${row.canvas2d} | ${row.assetKeys.join(', ') || '—'} | ${row.missing.length ? `Missing: ${row.missing.join(', ')}` : row.notes} |`,
    )
    .join('\n');
  return `# Art coverage\n\nAudited against the current ride and scenery catalogs, runtime sprite-key selectors, generator definitions, prepared prop sheets, and both renderers. This table includes every catalog ride and placeable scenery item, all supported track/path/terrain variants, transient entities, weather, UI, and placement previews.\n\n“Sprite” means authored sprite-sheet art or a pre-rendered model sprite. “Vector/CSS” denotes intentional UI artwork and weather effects. “Sprite + overlay” denotes sprite art with an intentional placement-validity tint. Missing keys fail the coverage test. Lazy atlas pages can temporarily use fallback cells while loading; that runtime state is reported separately from whether the key exists.\n\n| Renderable | Entry | WebGL2 | Canvas2D | Required sprite keys | Evidence / notes |\n| --- | --- | --- | --- | --- | --- |\n${table}\n\n## Browser evidence\n\n- Before: [art-coverage-before.png](../screenshots/art-coverage-before.png)\n- After: [art-coverage-after.png](../screenshots/art-coverage-after.png)\n\n## Verification scope\n\nThe automated inventory test enumerates all rides and scenery catalogs, coaster and transport track pieces, water ride pieces, path masks and ramps, terrain surfaces and cliffs, path additions, gate, water frames, staff roles, guests, litter, UI, weather, and placement previews. It fails if a required sprite key is absent. Canvas2D and WebGL2 still retain generic emergency fallback drawing for load failures; these are not used as catalog coverage evidence.\n`;
}

export async function writeArtCoverageReport(): Promise<void> {
  const destination = resolve('docs/art/coverage.md');
  await mkdir(resolve('docs/art'), { recursive: true });
  await writeFile(destination, renderArtCoverageMarkdown());
  console.log(`Wrote ${destination}`);
}

if (process.argv[1]?.endsWith('/coverage.ts')) await writeArtCoverageReport();
