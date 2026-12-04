import { speciesResearchId, zooResearchAvailable } from '../research/zoo-research';
import type { World } from '../core/world';
import { charge, earn } from '../economy/api';
import { LedgerCategory } from '../economy/ledger';
import { actionHandler, exhibitId, integer, isRecord, ZooResult } from './action';
import type { ZooActionResult } from './action';
import {
  animalEscapePower,
  arrivalTile,
  availableAnimalSpace,
  placeAnimal,
  spawnAnimal,
} from './animal-placement';
import { AnimalNews, reportAnimalNews } from './animal-news';
import { AnimalFlag, AnimalSex, MAX_ANIMALS } from './animal-store';
import { barrierIssue } from './barriers';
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
type Departure = { type: 'adoptOutAnimal' | 'sellAnimal' | 'releaseAnimal'; animalId: number };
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
    (value.type === 'captureAnimal' &&
      (value.exhibitId === undefined || exhibitId(value.exhibitId)))
  );
}

function acceptIntoExhibit(
  world: World,
  species: SpeciesDef,
  exhibit: number,
): number | ZooActionResult {
  const tile = arrivalTile(world, exhibit);
  if (tile < 0 || world.exhibitMetadata.get(exhibit)?.quarantined) {
    return {
      code: AnimalResult.ExhibitUnavailable,
      detail:
        'Choose a closed exhibit with dry ground and no quarantine. Close any gaps with barriers.',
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
  if (world.economy.cash < price) return { code: AnimalResult.InsufficientFunds };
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
    const requirements = { ...species.barrier, strength: animalEscapePower(world, slot) };
    const barrier = world.exhibits.weakestBarrier?.(exhibit, requirements);
    if (barrier && barrierIssue(barrier, requirements)) {
      return {
        code: AnimalResult.ExhibitUnavailable,
        detail: 'Repair or replace unsafe barriers before recapturing this animal.',
      };
    }
    placeAnimal(world, slot, exhibit, tile);
    const destination = world.exhibitMetadata.get(exhibit)?.name ?? `Exhibit ${exhibit}`;
    reportAnimalNews(
      world,
      action.animalId,
      AnimalNews.Recapture,
      `${species.name} #${action.animalId + 1} was tranquilized and recaptured. It is safe in ${destination}.`,
    );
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
