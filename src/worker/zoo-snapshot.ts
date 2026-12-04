import type { World } from '../sim/core/world';
import { SceneryItem } from '../sim/map/scenery';
import { ElementType } from '../sim/map/tile-map';
import { StaffKind } from '../sim/staff/staff-store';
import { barrierIssue, type BarrierIssue } from '../sim/zoo/barriers';
import type { BarrierLocation } from '../sim/zoo/exhibits';
import { scoreHabitatValue, type HabitatComposition } from '../sim/zoo/habitat';
import { exhibitWaste, feederStock } from '../sim/zoo/keeper-state';
import { SPECIES_BY_ID, SPECIES_CATALOG, type SpeciesDef } from '../sim/zoo/species';
import { lockedZooResearch } from '../sim/research/zoo-research';

export type ZooSpecies = Pick<
  SpeciesDef,
  | 'id'
  | 'name'
  | 'price'
  | 'popularity'
  | 'compatibilityMask'
  | 'predation'
  | 'diet'
  | 'habitat'
  | 'groupSize'
  | 'barrier'
  | 'maturityAgeDays'
>;

export interface ZooExhibitView {
  readonly id: number;
  readonly name: string;
  readonly area: number;
  readonly composition?: HabitatComposition;
  /** Aggregate of the resident species' scores, in thousandths. */
  readonly suitability?: number;
  readonly open?: boolean;
  readonly quarantined?: boolean;
  readonly viewingTiles?: readonly number[];
  readonly healthCheck?: { readonly tick: number; readonly lowestHealth: number };
  readonly feederCount?: number;
  readonly barrierRisks?: readonly (BarrierRisk & { readonly speciesId: number })[];
  readonly waste?: number;
  readonly food?: number;
  readonly donations?: number;
  readonly keeperIds: readonly number[];
}

/** Optional snapshot projection. The worker owns exhibit geometry, maintenance and inventory. */
export interface ZooView {
  readonly species: readonly ZooSpecies[];
  readonly exhibits: readonly ZooExhibitView[];
  readonly keepers: readonly {
    readonly id: number;
    readonly name: string;
    readonly exhibitIds?: readonly number[];
  }[];
  /** Map row-major, with zero reserved for land outside an exhibit. */
  readonly exhibitOf: Uint16Array;
  readonly geometryRevision?: number;
  readonly lockedResearchIds?: readonly number[];
  /** Only live pregnancies are listed. Omitted when breeding data is unavailable. */
  readonly pregnancyTicks?: Readonly<Record<number, number>>;
  /** Former exhibit IDs for current escapees with a known home. */
  readonly escapeExhibits?: Readonly<Record<number, number>>;
}

interface BarrierRisk {
  readonly issue: BarrierIssue;
  readonly edge: BarrierLocation;
}

interface Geometry {
  readonly index: World['exhibits'];
  readonly indexRevision: number | undefined;
  readonly revision: number;
  readonly membership: Uint16Array;
  feeders: Map<number, number[]>;
  barrierIssues: Map<number, Map<number, BarrierRisk | undefined>>;
  mapRevision: number;
}

const geometryByWorld = new WeakMap<World, Geometry>();
let nextGeometryRevision = 1;

function geometryOf(world: World): Geometry {
  const { exhibits, map } = world;
  let geometry = geometryByWorld.get(world);
  if (!geometry || geometry.index !== exhibits || geometry.indexRevision !== exhibits.revision) {
    geometry = {
      index: exhibits,
      indexRevision: exhibits.revision,
      revision: nextGeometryRevision++,
      membership: Uint16Array.from({ length: map.width * map.height }, (_, tile) =>
        exhibits.exhibitOf(tile),
      ),
      feeders: new Map(),
      barrierIssues: new Map(),
      mapRevision: -1,
    };
    geometryByWorld.set(world, geometry);
  }
  if (geometry.mapRevision !== map.revision) {
    geometry.feeders.clear();
    geometry.barrierIssues.clear();
    for (const id of world.exhibitMetadata.keys()) {
      for (const tile of exhibits.tiles?.(id) ?? []) {
        for (let el = map.firstElement(tile); el >= 0; el = map.nextElement(el)) {
          if (
            map.elType[el] !== ElementType.SmallScenery ||
            map.elData[el] !== SceneryItem.ExhibitFeeder
          )
            continue;
          const feeders = geometry.feeders.get(id) ?? [];
          feeders.push(tile);
          geometry.feeders.set(id, feeders);
          break;
        }
      }
    }
    geometry.mapRevision = map.revision;
  }
  return geometry;
}

export function projectZoo(world: World): ZooView {
  const geometry = geometryOf(world);
  const { animals, staff } = world;
  const residents = new Map<number, SpeciesDef[]>();
  const pregnancyTicks: Record<number, number> = {};
  const escapeExhibits: Record<number, number> = {};
  for (let slot = 0; slot < animals.count; slot++) {
    const ticks = animals.cols.pregnancyTicks[slot];
    if (ticks > 0) pregnancyTicks[animals.slotToId[slot]] = ticks;
    const id = animals.cols.exhibit[slot];
    const home = animals.cols.escapeExhibit[slot];
    if (!id && home) escapeExhibits[animals.slotToId[slot]] = home;
    const species = SPECIES_BY_ID[animals.cols.species[slot]];
    if (!id || !species) continue;
    const group = residents.get(id) ?? [];
    group.push(species);
    residents.set(id, group);
  }

  const keepers: Array<ZooView['keepers'][number]> = [];
  const assignments = new Map<number, number[]>();
  for (let slot = 0; slot < staff.count; slot++) {
    if (staff.cols.kind[slot] !== StaffKind.Zookeeper) continue;
    const id = staff.slotToId[slot];
    const exhibitIds = world.keepers.assignments.get(id) ?? [];
    keepers.push({ id, name: world.staffNames.get(id) ?? `Zookeeper ${id + 1}`, exhibitIds });
    for (const exhibit of exhibitIds) {
      const keeperIds = assignments.get(exhibit) ?? [];
      keeperIds.push(id);
      assignments.set(exhibit, keeperIds);
    }
  }

  const exhibits: ZooExhibitView[] = [];
  for (const [id, metadata] of world.exhibitMetadata) {
    const composition = world.exhibits.composition(id);
    const open = world.exhibits.isOpen?.(id) === true;
    if (!composition && !open) continue;
    const group = residents.get(id) ?? [];
    const areaUsed = group.reduce((sum, species) => sum + species.habitat.tilesPerAnimal, 0);
    const suitability =
      composition && group.length
        ? Math.floor(
            group.reduce(
              (sum, species) =>
                sum + scoreHabitatValue(composition, species.habitat, group.length, areaUsed),
              0,
            ) / group.length,
          )
        : undefined;
    const feeders = geometry.feeders.get(id) ?? [];
    const barrierRisks = [];
    if (!open && group.length) {
      const issues = geometry.barrierIssues.get(id) ?? new Map<number, BarrierRisk | undefined>();
      geometry.barrierIssues.set(id, issues);
      for (const species of new Set(group)) {
        if (!issues.has(species.id)) {
          const boundary = world.exhibits.weakestBarrier?.(id, species.barrier);
          const issue = boundary && barrierIssue(boundary, species.barrier);
          issues.set(species.id, boundary && issue ? { issue, edge: boundary.edge } : undefined);
        }
        const risk = issues.get(species.id);
        if (risk) barrierRisks.push({ speciesId: species.id, ...risk });
      }
    }
    exhibits.push({
      id,
      name: metadata.name ?? `Exhibit ${id}`,
      area: composition?.area ?? 0,
      composition,
      open,
      quarantined: metadata.quarantined ?? false,
      viewingTiles: world.exhibits.viewingTiles(id),
      suitability,
      waste: exhibitWaste(world, id),
      food: open ? undefined : feeders.reduce((sum, tile) => sum + feederStock(world, tile), 0),
      feederCount: open ? undefined : feeders.length,
      ...(barrierRisks.length ? { barrierRisks } : {}),
      healthCheck: world.keepers.healthChecks.get(id),
      donations: metadata.donationTotal ?? 0,
      keeperIds: assignments.get(id) ?? [],
    });
  }
  return {
    species: SPECIES_CATALOG,
    exhibits,
    keepers,
    exhibitOf: geometry.membership,
    geometryRevision: geometry.revision,
    pregnancyTicks,
    escapeExhibits,
    lockedResearchIds: lockedZooResearch(world.research),
  };
}
