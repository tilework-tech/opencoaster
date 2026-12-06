import { speciesResearchId, zooResearchAvailable } from '../research/zoo-research';
import { cashAtTile } from '../core/visual-events';
import type { World } from '../core/world';
import { isFreeMoneyMode } from '../core/cheats';
import { charge, earn } from '../economy/api';
import { LedgerCategory } from '../economy/ledger';
import { actionHandler, exhibitId, integer, isRecord, ZooResult } from './action';
import type { ZooActionResult } from './action';
import { arrivalTile, availableAnimalSpace, placeAnimal, spawnAnimal } from './animal-placement';
import { AnimalNews, reportAnimalNews } from './animal-news';
import { AnimalFlag, AnimalSex, MAX_ANIMALS } from './animal-store';
import {
  checkReleaseToWildEligibility,
  CONSERVATION_NEWS_AWARD_BASE,
  conservationGrantCents,
  rehomeRefundCents,
} from './conservation';
import { keeperAccessFor } from './map-keeper-access';
import { SPECIES_BY_ID, speciesPairing } from './species';
import type { SpeciesDef } from './species';

type Arrival = {
  type: 'buyAnimal' | 'adoptAnimal';
  speciesId: number;
  exhibitId: number;
  sex?: AnimalSex;
};
type Capture = { type: 'captureAnimal'; animalId: number; exhibitId?: number };
type Departure = {
  type: 'adoptOutAnimal' | 'sellAnimal' | 'releaseAnimal' | 'rehomeAnimal' | 'releaseToWild';
  animalId: number;
};
export type AnimalAction = Arrival | Capture | Departure;

/** Workstream-local Zoo feedback codes, leaving the foundation and habitat codes untouched. */
export const enum AnimalResult {
  UnknownSpecies = 16,
  ExhibitUnavailable,
  ExhibitFull,
  InsufficientFunds,
  AnimalMissing,
  NotEscaped,
  AnimalEscaped,
  AnimalLimit,
  KeeperGateRequired = 25,
  IncompatibleSpecies,
  WalkThroughPredatorBlocked,
  ReleaseNotEligible,
}

function accepts(value: unknown): value is AnimalAction {
  if (!isRecord(value)) return false;
  if (value.type === 'buyAnimal' || value.type === 'adoptAnimal') {
    return (
      integer(value.speciesId, 0, 255) &&
      exhibitId(value.exhibitId) &&
      (value.sex === undefined || integer(value.sex, AnimalSex.Female, AnimalSex.Male))
    );
  }
  if (!integer(value.animalId, 0, MAX_ANIMALS - 1)) return false;
  return (
    value.type === 'adoptOutAnimal' ||
    value.type === 'sellAnimal' ||
    value.type === 'releaseAnimal' ||
    value.type === 'rehomeAnimal' ||
    value.type === 'releaseToWild' ||
    (value.type === 'captureAnimal' &&
      (value.exhibitId === undefined || exhibitId(value.exhibitId)))
  );
}

function acceptIntoExhibit(
  world: World,
  species: SpeciesDef,
  exhibit: number,
): number | ZooActionResult {
  const marine = Boolean(species.marine);
  const tile = arrivalTile(world, exhibit, marine);
  if (tile < 0 || world.exhibitMetadata.get(exhibit)?.quarantined) {
    return {
      code: AnimalResult.ExhibitUnavailable,
      detail: marine
        ? 'Marine species require a closed, water-filled Aquarium tank (build Aquarium glass walls and fill with deep water).'
        : 'Choose a closed exhibit with dry ground and no quarantine. Close any gaps with barriers.',
    };
  }
  if (!species.walkThroughSafe && world.exhibits.isWalkThrough?.(exhibit)) {
    return {
      code: AnimalResult.WalkThroughPredatorBlocked,
      detail: `${species.name} is a predator and cannot live in a Walk-Through Exhibit. Replace the Walk-Through Gate with a solid barrier or use an elevated viewing bridge.`,
    };
  }
  const { cols, count } = world.animals;
  for (let slot = 0; slot < count; slot++) {
    if (cols.exhibit[slot] !== exhibit) continue;
    const resident = SPECIES_BY_ID[cols.species[slot]];
    if (resident && speciesPairing(species, resident) === 'incompatible') {
      return {
        code: AnimalResult.IncompatibleSpecies,
        detail: `${species.name} cannot share an exhibit with ${resident.name}. Choose a separate exhibit.`,
      };
    }
  }
  if (!availableAnimalSpace(world, species, exhibit)) {
    return {
      code: AnimalResult.ExhibitFull,
      detail: 'Choose a larger exhibit or make room for another animal.',
    };
  }
  return tile;
}

function chooseSex(world: World, speciesId: number, exhibit: number): AnimalSex {
  const { cols, count } = world.animals;
  let balance = 0;
  for (let i = 0; i < count; i++) {
    if (cols.exhibit[i] === exhibit && cols.species[i] === speciesId) {
      balance += cols.sex[i] === AnimalSex.Female ? 1 : -1;
    }
  }
  return balance > 0 ? AnimalSex.Male : AnimalSex.Female;
}

function acquire(world: World, action: Arrival): ZooActionResult {
  const species = SPECIES_BY_ID[action.speciesId];
  if (!species) return { code: AnimalResult.UnknownSpecies };
  if (!zooResearchAvailable(world.research, speciesResearchId(species.id)))
    return { code: ZooResult.ResearchRequired };
  if (!world.animals.freeCount) return { code: AnimalResult.AnimalLimit };
  const tile = acceptIntoExhibit(world, species, action.exhibitId);
  if (typeof tile !== 'number') return tile;
  if (
    !species.marine &&
    !keeperAccessFor(world)
      ?.gates()
      .some(({ exhibitId }) => exhibitId === action.exhibitId)
  ) {
    return {
      code: AnimalResult.KeeperGateRequired,
      detail: 'Add a closed keeper gate facing a regular footpath at the same height.',
    };
  }
  const adopted = action.type === 'adoptAnimal';
  const price = adopted ? Math.floor(species.price / 2) : species.price;
  if (!isFreeMoneyMode(world) && world.economy.cash < price)
    return { code: AnimalResult.InsufficientFunds };
  const slot = spawnAnimal(
    world,
    species,
    action.exhibitId,
    tile,
    action.sex ?? chooseSex(world, species.id, action.exhibitId),
    adopted ? AnimalFlag.Adopted : 0,
  );
  charge(world, LedgerCategory.AnimalPurchase, price);
  return { code: ZooResult.Ok, subject: world.animals.slotToId[slot] };
}

function apply(world: World, action: AnimalAction): ZooActionResult {
  if (!('animalId' in action)) return acquire(world, action);
  const { animals } = world;
  const slot = animals.idToSlot[action.animalId];
  if (slot < 0) return { code: AnimalResult.AnimalMissing };
  const escaped = animals.cols.exhibit[slot] === 0;
  const species = SPECIES_BY_ID[animals.cols.species[slot]];
  if (!species) return { code: AnimalResult.UnknownSpecies };
  if (action.type === 'captureAnimal') {
    if (!escaped) return { code: AnimalResult.NotEscaped };
    const exhibit = action.exhibitId ?? animals.cols.escapeExhibit[slot];
    if (!exhibit) {
      return {
        code: AnimalResult.ExhibitUnavailable,
        detail: 'Choose a secure exhibit for recapture.',
      };
    }
    const tile = acceptIntoExhibit(world, species, exhibit);
    if (typeof tile !== 'number') return tile;
    placeAnimal(world, slot, exhibit, tile);
    const destination = world.exhibitMetadata.get(exhibit)?.name ?? `Exhibit ${exhibit}`;
    reportAnimalNews(
      world,
      action.animalId,
      AnimalNews.Recapture,
      `${species.name} #${action.animalId + 1} was tranquilized and recaptured. It is safe in ${destination}.`,
    );
  } else if (action.type === 'rehomeAnimal') {
    if (escaped) return { code: AnimalResult.AnimalEscaped };
    const refund = rehomeRefundCents(species, animals.cols.flags[slot]!);
    const ax = animals.cols.x[slot]! >> 8;
    const ay = animals.cols.y[slot]! >> 8;
    earn(world, LedgerCategory.AnimalPurchase, refund);
    cashAtTile(world, ax, ay, refund);
    world.audioEvents.push({ id: ++world.audioEventSequence, type: 'register' });
    animals.despawnSlot(slot);
    return {
      code: ZooResult.Ok,
      subject: action.animalId,
      detail: `${species.name} #${action.animalId + 1} safely rehomed (+$${(refund / 100).toFixed(2)}).`,
    };
  } else if (action.type === 'releaseToWild') {
    if (escaped) return { code: AnimalResult.AnimalEscaped };
    const { cols } = animals;
    const check = checkReleaseToWildEligibility(
      cols.flags[slot]!,
      cols.ageDays[slot]!,
      cols.health[slot]!,
      cols.happiness[slot]!,
      species,
    );
    if (!check.eligible) {
      return { code: AnimalResult.ReleaseNotEligible, detail: check.reason };
    }
    const parkBorn = cols.parentA[slot]! >= 0 || cols.parentB[slot]! >= 0;
    const grant = conservationGrantCents(species, parkBorn);
    const ax = cols.x[slot]!;
    const ay = cols.y[slot]!;
    const az = cols.z[slot]!;
    earn(world, LedgerCategory.Donations, grant);
    cashAtTile(world, ax >> 8, ay >> 8, grant);
    world.conservation.releasedCount++;
    world.conservation.grantsEarnedCents += grant;
    world.visualEvents.emit(world.tick, 'celebrate', ax, ay, az);
    world.audioEvents.push({
      id: ++world.audioEventSequence,
      type: 'cheer',
      x: ax,
      y: ay,
      z: az,
      intensity: 1,
    });
    world.audioEvents.push({ id: ++world.audioEventSequence, type: 'register' });
    const newsItems = world.economy.parkNews;
    newsItems.push({
      tick: world.tick,
      awardId: CONSERVATION_NEWS_AWARD_BASE + world.conservation.releasedCount,
      text: `Conservation Grant! ${species.name} #${action.animalId + 1} released to the wild (+$${(grant / 100).toFixed(2)} & Zoo Conservation boosted)!`,
      positive: true,
    });
    if (newsItems.length > 32) newsItems.splice(0, newsItems.length - 32);
    animals.despawnSlot(slot);
    return {
      code: ZooResult.Ok,
      subject: action.animalId,
      detail: `Released ${species.name} #${action.animalId + 1} to the wild! Conservation Grant +$${(grant / 100).toFixed(2)}.`,
    };
  } else {
    if (escaped) return { code: AnimalResult.AnimalEscaped };
    if (action.type !== 'releaseAnimal') {
      earn(world, LedgerCategory.AnimalPurchase, Math.floor(species.price / 4));
    }
    animals.despawnSlot(slot);
  }
  return { code: ZooResult.Ok, subject: action.animalId };
}

export const animalActions = actionHandler(accepts, apply);
