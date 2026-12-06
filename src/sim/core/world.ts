import type { SpeciesDef } from '../zoo/species';
import { ConservationState } from '../zoo/conservation';
import { KeeperState } from '../zoo/keeper-state';
import { KeeperTalkState } from '../zoo/keeper-talks';
import { MarineShowState } from '../zoo/marine-shows';
import { AnimalStore } from '../zoo/animal-store';
import { SPECIES_BY_ID } from '../zoo/species';
import { EMPTY_EXHIBIT_INDEX, ExhibitMetadataStore } from '../zoo/exhibits';
import type { ExhibitIndex } from '../zoo/exhibits';
import { Prng } from './prng';
import { EntityStore } from './entity-store';
import { MAX_GUESTS, MAX_LITTER, MAX_STAFF, MAX_VEHICLES } from './constants';
import { TileMap } from '../map/tile-map';
import { generateTerrain } from '../map/terrain';
import { GUEST_SCHEMA } from '../guests/guest-store';
import { BalloonReleases } from '../guests/balloon-releases';
import { STAFF_SCHEMA } from '../staff/staff-store';
import { VEHICLE_SCHEMA } from '../vehicles/vehicle-store';
import { LITTER_SCHEMA } from '../guests/litter-store';
import { createParkState } from '../guests/park';
import { createRideLines } from '../guests/ride-lines';
import { createQueueIndex } from '../rides/queue-lines';
import type { QueueIndex } from '../rides/queue-lines';
import type { RideLines } from '../guests/ride-lines';
import type { ParkState } from '../guests/park';
import { createLedger } from '../economy/ledger';
import type { Ledger } from '../economy/ledger';
import { createWeather } from '../weather/weather';
import type { WeatherState } from '../weather/weather';
import { createResearch } from '../research/research';
import type { ResearchState } from '../research/research';
import { createScenarioState } from '../scenario/scenario';
import type { ScenarioState } from '../scenario/scenario';
import { RIDE_SCHEMA } from '../rides/ride-store';
import type { MazeLayout } from '../rides/maze-store';
import { TrackState } from '../track/track-store';
import type { VehicleTrackRegistry } from '../vehicles/vehicle-track';
import { createFeedback } from './feedback';
import type { CommandFeedback } from './feedback';
import type { AudioEvent } from './audio-event';
import { createCheats } from './cheats';
import type { CheatState } from './cheats';
import { VisualEvents } from './visual-events';

export interface WorldOptions {
  seed: number;
  width: number;
  height: number;
  maxGuests?: number;
}

/** The complete, serialisable simulation state. Systems are pure functions of (World) -> World. */
export class World {
  tick = 0;
  readonly seed: number;
  readonly rng: Prng;
  readonly map: TileMap;
  /** Bit masks for 4×4 patrol blocks, one fixed-capacity row per staff area id. */
  readonly patrolAreas: Uint32Array;
  readonly patrolWordsPerArea: number;
  patrolRevision = 0;
  readonly guests: EntityStore<typeof GUEST_SCHEMA>;
  /** Recent balloon launches for rendering only, outside the hash and save data. */
  readonly balloonReleases = new BalloonReleases();
  /** Umbrella ownership indexed by stable guest id. */
  readonly umbrellas: Uint8Array;
  /** Guest id holding each bench seat, keyed by `tile * 8 + seat code - 1`; rebuilt from guests on load. */
  readonly seatOwners = new Map<number, number>();
  readonly staff: EntityStore<typeof STAFF_SCHEMA>;
  /** Latest staff activity by stable id, available to snapshots and rebuilt as staff update. */
  readonly staffTasks = new Uint8Array(MAX_STAFF);
  readonly animals = new AnimalStore();
  exhibits: ExhibitIndex = EMPTY_EXHIBIT_INDEX;
  /** Static species definitions supplied by the animal catalog, keyed by saved species ID. */
  zooSpecies: Readonly<Partial<Record<number, Pick<SpeciesDef, 'popularity'>>>> = SPECIES_BY_ID;
  readonly exhibitMetadata = new ExhibitMetadataStore();
  readonly keepers = new KeeperState();
  readonly keeperTalks = new KeeperTalkState();
  readonly marineShows = new MarineShowState();
  readonly conservation = new ConservationState();
  /** Player-given staff names by stable staff id; not simulated, saved with the game. */
  readonly staffNames = new Map<number, string>();
  /** Per-tile grass overgrowth and flower-bed state (see staff/grounds.ts). */
  readonly grounds: Uint8Array;
  readonly vehicles: EntityStore<typeof VEHICLE_SCHEMA>;
  /** Runtime track geometry is rebuilt by the track subsystem and consumed by vehicles. */
  vehicleTracks?: VehicleTrackRegistry;
  readonly litter: EntityStore<typeof LITTER_SCHEMA>;
  readonly rides: EntityStore<typeof RIDE_SCHEMA>;
  /** Per-ride editable Hedge Maze footprints, wall masks, and wall styles keyed by stable rideId. */
  readonly mazes = new Map<number, MazeLayout>();
  readonly economy: Ledger;
  readonly weather: WeatherState;
  readonly research: ResearchState;
  readonly scenario: ScenarioState;
  readonly track: TrackState;
  readonly park: ParkState;
  /** Guests lining up for each ride; derived every tick, not hashed or saved. */
  readonly rideLines: RideLines;
  /** Queue lines of every ride, derived from the map; not hashed or saved. */
  readonly queues: QueueIndex;
  /** Outcome of the latest command, for UI display; not hashed or saved. */
  readonly feedback: CommandFeedback = createFeedback();
  readonly audioEvents: AudioEvent[] = [];
  readonly visualEvents = new VisualEvents();
  audioEventSequence = 0;
  audioRegisterTick = -1;
  /** Runtime-only Scenario Editor flag (never serialized or hashed): free $0 edits, all unlocked. */
  editorMode = false;
  /** Optional Creative / Cheats toggles; omitted from Save v59 when all default. */
  readonly cheats: CheatState = createCheats();
  /** Runtime-only ride IDs whose trains are currently holding in station for synced partner(s). */
  readonly syncHoldingRides = new Set<number>();

  constructor(opts: WorldOptions) {
    this.seed = opts.seed;
    this.rng = new Prng(opts.seed);
    this.map = new TileMap(opts.width, opts.height);
    const blocks = Math.ceil(opts.width / 4) * Math.ceil(opts.height / 4);
    this.patrolWordsPerArea = Math.ceil(blocks / 32);
    this.patrolAreas = new Uint32Array(MAX_STAFF * this.patrolWordsPerArea);
    generateTerrain(this.map, new Prng(opts.seed ^ 0x5eed));
    this.guests = new EntityStore(GUEST_SCHEMA, opts.maxGuests ?? MAX_GUESTS);
    this.umbrellas = new Uint8Array(this.guests.capacity);
    this.staff = new EntityStore(STAFF_SCHEMA, MAX_STAFF);
    this.grounds = new Uint8Array(opts.width * opts.height);
    this.vehicles = new EntityStore(VEHICLE_SCHEMA, MAX_VEHICLES);
    this.litter = new EntityStore(LITTER_SCHEMA, MAX_LITTER);
    this.rides = new EntityStore(RIDE_SCHEMA, 256);
    this.rideLines = createRideLines(this.rides.capacity);
    this.queues = createQueueIndex(opts.width * opts.height, this.rides.capacity);
    this.economy = createLedger();
    this.weather = createWeather();
    this.research = createResearch();
    this.scenario = createScenarioState();
    this.track = new TrackState();
    this.park = createParkState();
  }
}
