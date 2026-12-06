import type { World } from '../sim/core/world';
import { SceneryItem } from '../sim/map/scenery';
import { ElementType } from '../sim/map/tile-map';
import { StaffKind } from '../sim/staff/staff-store';
import { exhibitAviaryCoverage } from '../sim/zoo/aviary';
import {
  barrierContainmentStats,
  barrierIsGate,
  barrierIssue,
  FULL_BARRIER_CONDITION,
  type BarrierIssue,
} from '../sim/zoo/barriers';
import { barrierRepairCost, collectExhibitPerimeterBarriers } from '../sim/zoo/barrier-actions';
import { collectAquariumMetrics, type AquariumMetrics } from '../sim/zoo/aquarium';
import { crossesCliff, type BarrierLocation } from '../sim/zoo/exhibits';
import { conservationAppealBonus } from '../sim/zoo/conservation';
import { scoreHabitatValue, type HabitatComposition } from '../sim/zoo/habitat';
import { exhibitWaste, feederStock } from '../sim/zoo/keeper-state';
import {
  podiumExhibit,
  syncKeeperTalkPodiums,
  type TalkIntervalMonths,
  type TalkPhase,
} from '../sim/zoo/keeper-talks';
import {
  BLEACHER_SEATS_PER_SECTION,
  BLEACHER_SPLASH_SEATS_PER_SECTION,
  exhibitBleacherTiles,
  exhibitMarinePerformers,
  showPodiumExhibit,
  showTankBannerAnchor,
  syncMarineShowPodiums,
  type ShowIntervalMonths,
  type ShowPhase,
} from '../sim/zoo/marine-shows';
import { SPECIES_BY_ID, SPECIES_CATALOG, type SpeciesDef } from '../sim/zoo/species';
import { lockedZooResearch } from '../sim/research/zoo-research';

export type ZooSpecies = Pick<
  SpeciesDef,
  | 'id'
  | 'name'
  | 'price'
  | 'popularity'
  | 'compatibilityMask'
  | 'compatibleIds'
  | 'predation'
  | 'walkThroughSafe'
  | 'avian'
  | 'diet'
  | 'habitat'
  | 'groupSize'
  | 'barrier'
  | 'maturityAgeDays'
  | 'marine'
  | 'minDepthLevels'
>;

export interface ExhibitBarrierSummary {
  readonly barrierId: number;
  readonly name: string;
  readonly strength: number;
  readonly effectiveStrength: number;
  readonly height: number;
  readonly climbProof: boolean;
  readonly seeThrough: boolean;
  readonly condition: number;
  readonly isGate: boolean;
  readonly x: number;
  readonly y: number;
}

export type ExhibitPerimeterKind =
  'sheer-cliffs' | 'sheer-cliffs-with-gate' | 'mixed-cliffs' | 'barriers';

export interface ZooExhibitView {
  readonly id: number;
  readonly name: string;
  readonly area: number;
  readonly composition?: HabitatComposition;
  /** Aggregate of the resident species' scores, in thousandths. */
  readonly suitability?: number;
  readonly open?: boolean;
  readonly walkThrough?: boolean;
  readonly aviaryRoofed?: boolean;
  readonly aviaryCoveragePct?: number;
  readonly quarantined?: boolean;
  readonly perimeter?: ExhibitPerimeterKind;
  readonly viewingTiles?: readonly number[];
  readonly healthCheck?: { readonly tick: number; readonly lowestHealth: number };
  readonly feederCount?: number;
  readonly barrierRisks?: readonly (BarrierRisk & { readonly speciesId: number })[];
  readonly weakestBarrier?: ExhibitBarrierSummary;
  readonly perimeterBarriers?: readonly ExhibitBarrierSummary[];
  readonly damagedBarrierCount?: number;
  readonly repairCost?: number;
  readonly waste?: number;
  readonly food?: number;
  readonly donations?: number;
  readonly keeperIds: readonly number[];
  readonly aquarium?: AquariumMetrics;
}

export interface KeeperTalkView {
  readonly tile: number;
  readonly x: number;
  readonly y: number;
  readonly exhibitId: number;
  readonly exhibitName?: string;
  readonly intervalMonths: TalkIntervalMonths;
  readonly phase: TalkPhase;
  readonly phaseTicks: number;
  readonly keeperId: number;
  readonly keeperName?: string;
  readonly nextTalkTick: number;
  readonly talksCompleted: number;
  readonly totalAttendance: number;
  readonly totalDonations: number;
  readonly currentAttendance: number;
  readonly hasAnimals: boolean;
}

export interface MarineShowPerformerSummary {
  readonly speciesId: number;
  readonly name: string;
  readonly count: number;
}

export interface MarineShowView {
  readonly tile: number;
  readonly x: number;
  readonly y: number;
  readonly exhibitId: number;
  readonly exhibitName?: string;
  readonly bannerX: number;
  readonly bannerY: number;
  readonly bannerLevel: number;
  readonly intervalMonths: ShowIntervalMonths;
  readonly phase: ShowPhase;
  readonly phaseTicks: number;
  readonly keeperId: number;
  readonly keeperName?: string;
  readonly nextShowTick: number;
  readonly showsCompleted: number;
  readonly totalAttendance: number;
  readonly totalSplashZoneGuests: number;
  readonly totalDonations: number;
  readonly currentAttendance: number;
  readonly currentSplashZoneGuests: number;
  readonly bleacherCount: number;
  readonly bleacherSeats: number;
  readonly splashZoneSeats: number;
  readonly performers: readonly MarineShowPerformerSummary[];
  readonly hasWater: boolean;
  readonly hasPerformers: boolean;
}

export interface ZooConservationView {
  readonly releasedCount: number;
  readonly grantsEarnedCents: number;
  readonly appealBonus: number;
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
  /** Placed Keeper Talk podiums and their schedules/live states. */
  readonly talks?: readonly KeeperTalkView[];
  /** Placed Marine Show podiums and their schedules, bleachers, performers, and live states. */
  readonly marineShows?: readonly MarineShowView[];
  /** Park-wide Conservation Release-to-Wild counters. */
  readonly conservation?: ZooConservationView;
}

interface BarrierRisk {
  readonly issue: BarrierIssue;
  readonly edge: BarrierLocation;
}

interface PerimeterSnapshot {
  readonly weakestBarrier?: ExhibitBarrierSummary;
  readonly perimeterBarriers: readonly ExhibitBarrierSummary[];
  readonly damagedBarrierCount: number;
  readonly repairCost: number;
}

interface Geometry {
  readonly index: World['exhibits'];
  readonly indexRevision: number | undefined;
  readonly revision: number;
  readonly membership: Uint16Array;
  feeders: Map<number, number[]>;
  perimeterKinds: Map<number, ExhibitPerimeterKind>;
  barrierIssues: Map<number, Map<number, BarrierRisk | undefined>>;
  perimeters: Map<number, PerimeterSnapshot>;
  mapRevision: number;
}

function hasGateOnEdge(world: World, tile: number, edge: number): boolean {
  const { map } = world;
  for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
    if (
      map.elType[e] === ElementType.Wall &&
      (map.elFlags[e] & 3) === edge &&
      barrierIsGate(map.elData[e])
    )
      return true;
  }
  return false;
}

function classifyPerimeter(world: World, id: number): ExhibitPerimeterKind | undefined {
  const tiles = world.exhibits.tiles?.(id);
  if (!tiles || tiles.length === 0) return undefined;
  const { map, exhibits } = world;
  let cliffEdges = 0;
  let wallEdges = 0;
  let gateEdges = 0;
  for (const tile of tiles) {
    for (let edge = 0; edge < 4; edge++) {
      const outside = map.neighbor(tile, edge);
      if (outside < 0 || exhibits.exhibitOf(outside) === id) continue;
      if (crossesCliff(map, tile, outside, edge)) {
        cliffEdges++;
        continue;
      }
      wallEdges++;
      if (hasGateOnEdge(world, tile, edge) || hasGateOnEdge(world, outside, edge ^ 2)) {
        gateEdges++;
      }
    }
  }
  if (cliffEdges === 0) return 'barriers';
  if (wallEdges === 0) return 'sheer-cliffs';
  if (wallEdges === gateEdges) return 'sheer-cliffs-with-gate';
  return 'mixed-cliffs';
}

const geometryByWorld = new WeakMap<World, Geometry>();
let nextGeometryRevision = 1;

function summarizePerimeter(world: World, id: number): PerimeterSnapshot {
  const segments = collectExhibitPerimeterBarriers(world, id);
  const worstByMaterial = new Map<number, ExhibitBarrierSummary>();
  let weakest: ExhibitBarrierSummary | undefined;
  let damagedBarrierCount = 0;
  let repairCost = 0;
  const width = world.map.width;
  for (const { tile, data, def, condition } of segments) {
    if (condition < FULL_BARRIER_CONDITION) {
      damagedBarrierCount++;
      repairCost += barrierRepairCost(def, condition);
    }
    const stats = barrierContainmentStats(data, def);
    const isGate = barrierIsGate(data);
    const effectiveStrength = Math.floor((stats.strength * condition) / FULL_BARRIER_CONDITION);
    const summary: ExhibitBarrierSummary = {
      barrierId: def.id,
      name: stats.name,
      strength: stats.strength,
      effectiveStrength,
      height: stats.height,
      climbProof: stats.climbProof,
      seeThrough: def.seeThrough,
      condition,
      isGate,
      x: tile % width,
      y: Math.floor(tile / width),
    };
    const materialKey = isGate ? -1 : def.id;
    const prev = worstByMaterial.get(materialKey);
    if (
      !prev ||
      condition < prev.condition ||
      (condition === prev.condition && summary.isGate && !prev.isGate)
    ) {
      worstByMaterial.set(materialKey, summary);
    }
    if (
      !weakest ||
      summary.effectiveStrength < weakest.effectiveStrength ||
      (summary.effectiveStrength === weakest.effectiveStrength &&
        ((!summary.climbProof && weakest.climbProof) ||
          summary.height < weakest.height ||
          (summary.height === weakest.height && summary.isGate && !weakest.isGate)))
    ) {
      weakest = summary;
    }
  }
  return {
    weakestBarrier: weakest,
    perimeterBarriers: [...worstByMaterial.values()],
    damagedBarrierCount,
    repairCost,
  };
}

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
      perimeterKinds: new Map(),
      barrierIssues: new Map(),
      perimeters: new Map(),
      mapRevision: -1,
    };
    geometryByWorld.set(world, geometry);
  }
  if (geometry.mapRevision !== map.revision) {
    geometry.feeders.clear();
    geometry.perimeterKinds.clear();
    geometry.barrierIssues.clear();
    geometry.perimeters.clear();
    for (const id of world.exhibitMetadata.keys()) {
      const perimeterKind = classifyPerimeter(world, id);
      if (perimeterKind) geometry.perimeterKinds.set(id, perimeterKind);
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
      geometry.perimeters.set(id, summarizePerimeter(world, id));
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
    const exhibitTiles = world.exhibits.tiles?.(id) ?? [];
    const aviary = open ? undefined : exhibitAviaryCoverage(world.map, exhibitTiles);
    const barrierRisks = [];
    if (!open && group.length) {
      const issues = geometry.barrierIssues.get(id) ?? new Map<number, BarrierRisk | undefined>();
      geometry.barrierIssues.set(id, issues);
      for (const species of new Set(group)) {
        if (species.avian === 'flier' && !aviary?.roofed) {
          const anchor = exhibitTiles[0] ?? 0;
          barrierRisks.push({
            speciesId: species.id,
            issue: 'unroofed' as const,
            edge: { tile: anchor, direction: 0, level: world.map.heights[anchor] ?? 0 },
          });
          continue;
        }
        if (!issues.has(species.id)) {
          const boundary = world.exhibits.weakestBarrier?.(id, species.barrier);
          const issue = boundary && barrierIssue(boundary, species.barrier);
          issues.set(species.id, boundary && issue ? { issue, edge: boundary.edge } : undefined);
        }
        const risk = issues.get(species.id);
        if (risk) barrierRisks.push({ speciesId: species.id, ...risk });
      }
    }
    const perimeter = geometry.perimeters.get(id);
    const aquarium = open ? undefined : collectAquariumMetrics(world, id);
    exhibits.push({
      id,
      name: metadata.name ?? `Exhibit ${id}`,
      area: composition?.area ?? 0,
      composition,
      open,
      ...(!open && world.exhibits.isWalkThrough?.(id) ? { walkThrough: true } : {}),
      ...(aviary && aviary.covered > 0
        ? { aviaryRoofed: aviary.roofed, aviaryCoveragePct: aviary.coveragePct }
        : {}),
      quarantined: metadata.quarantined ?? false,
      ...(!open && geometry.perimeterKinds.has(id)
        ? { perimeter: geometry.perimeterKinds.get(id) }
        : {}),
      viewingTiles: world.exhibits.viewingTiles(id),
      suitability,
      waste: exhibitWaste(world, id),
      food: open ? undefined : feeders.reduce((sum, tile) => sum + feederStock(world, tile), 0),
      feederCount: open ? undefined : feeders.length,
      ...(barrierRisks.length ? { barrierRisks } : {}),
      ...(perimeter?.weakestBarrier ? { weakestBarrier: perimeter.weakestBarrier } : {}),
      ...(perimeter?.perimeterBarriers.length
        ? { perimeterBarriers: perimeter.perimeterBarriers }
        : {}),
      ...(perimeter && perimeter.damagedBarrierCount > 0
        ? {
            damagedBarrierCount: perimeter.damagedBarrierCount,
            repairCost: perimeter.repairCost,
          }
        : {}),
      healthCheck: world.keepers.healthChecks.get(id),
      donations: metadata.donationTotal ?? 0,
      keeperIds: assignments.get(id) ?? [],
      ...(aquarium ? { aquarium } : {}),
    });
  }
  syncKeeperTalkPodiums(world);
  const talks: KeeperTalkView[] = [];
  const width = world.map.width;
  for (const podium of Array.from(world.keeperTalks.podiums.values()).sort(
    (a, b) => a.tile - b.tile,
  )) {
    const exhibitId = podiumExhibit(world, podium.tile);
    const exhibitMeta = exhibitId > 0 ? world.exhibitMetadata.get(exhibitId) : undefined;
    const exhibitName = exhibitId > 0 ? (exhibitMeta?.name ?? `Exhibit ${exhibitId}`) : undefined;
    const keeperName =
      podium.keeperId >= 0
        ? (world.staffNames.get(podium.keeperId) ?? `Zookeeper ${podium.keeperId + 1}`)
        : undefined;
    talks.push({
      tile: podium.tile,
      x: podium.tile % width,
      y: Math.floor(podium.tile / width),
      exhibitId,
      ...(exhibitName ? { exhibitName } : {}),
      intervalMonths: podium.intervalMonths,
      phase: podium.phase,
      phaseTicks: podium.phaseTicks,
      keeperId: podium.keeperId,
      ...(keeperName ? { keeperName } : {}),
      nextTalkTick: podium.nextTalkTick,
      talksCompleted: podium.talksCompleted,
      totalAttendance: podium.totalAttendance,
      totalDonations: podium.totalDonations,
      currentAttendance: podium.currentAttendance,
      hasAnimals: exhibitId > 0 && (residents.get(exhibitId)?.length ?? 0) > 0,
    });
  }
  syncMarineShowPodiums(world);
  const marineShows: MarineShowView[] = [];
  for (const podium of Array.from(world.marineShows.podiums.values()).sort(
    (a, b) => a.tile - b.tile,
  )) {
    const exhibitId = showPodiumExhibit(world, podium.tile);
    const exhibitMeta = exhibitId > 0 ? world.exhibitMetadata.get(exhibitId) : undefined;
    const exhibitName = exhibitId > 0 ? (exhibitMeta?.name ?? `Exhibit ${exhibitId}`) : undefined;
    const keeperName =
      podium.keeperId >= 0
        ? (world.staffNames.get(podium.keeperId) ?? `Zookeeper ${podium.keeperId + 1}`)
        : undefined;
    const aqMetrics = exhibitId > 0 ? collectAquariumMetrics(world, exhibitId) : undefined;
    const bleacherCount = exhibitId > 0 ? exhibitBleacherTiles(world, exhibitId).length : 0;
    const performerSlots = exhibitId > 0 ? exhibitMarinePerformers(world, exhibitId) : [];
    const bySpecies = new Map<number, number>();
    for (const slot of performerSlots) {
      const sid = world.animals.cols.species[slot]!;
      bySpecies.set(sid, (bySpecies.get(sid) ?? 0) + 1);
    }
    const performers: MarineShowPerformerSummary[] = Array.from(bySpecies.entries()).map(
      ([speciesId, count]) => ({
        speciesId,
        name: SPECIES_BY_ID[speciesId]?.name ?? `Marine Species ${speciesId}`,
        count,
      }),
    );
    const anchor = showTankBannerAnchor(world, podium.tile, exhibitId);
    marineShows.push({
      tile: podium.tile,
      x: podium.tile % width,
      y: Math.floor(podium.tile / width),
      exhibitId,
      ...(exhibitName ? { exhibitName } : {}),
      bannerX: anchor.x,
      bannerY: anchor.y,
      bannerLevel: anchor.level,
      intervalMonths: podium.intervalMonths,
      phase: podium.phase,
      phaseTicks: podium.phaseTicks,
      keeperId: podium.keeperId,
      ...(keeperName ? { keeperName } : {}),
      nextShowTick: podium.nextShowTick,
      showsCompleted: podium.showsCompleted,
      totalAttendance: podium.totalAttendance,
      totalSplashZoneGuests: podium.totalSplashZoneGuests,
      totalDonations: podium.totalDonations,
      currentAttendance: podium.currentAttendance,
      currentSplashZoneGuests: podium.currentSplashZoneGuests,
      bleacherCount,
      bleacherSeats: bleacherCount * BLEACHER_SEATS_PER_SECTION,
      splashZoneSeats: bleacherCount * BLEACHER_SPLASH_SEATS_PER_SECTION,
      performers,
      hasWater: (aqMetrics?.waterTiles ?? 0) > 0,
      hasPerformers: performerSlots.length > 0,
    });
  }
  const conservation: ZooConservationView = {
    releasedCount: world.conservation.releasedCount,
    grantsEarnedCents: world.conservation.grantsEarnedCents,
    appealBonus: conservationAppealBonus(world.conservation),
  };
  return {
    species: SPECIES_CATALOG,
    exhibits,
    keepers,
    exhibitOf: geometry.membership,
    geometryRevision: geometry.revision,
    pregnancyTicks,
    escapeExhibits,
    lockedResearchIds: lockedZooResearch(world.research),
    talks,
    marineShows,
    conservation,
  };
}
