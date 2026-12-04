import { lastEscapeTickInNews } from '../zoo/animal-news';

/** Money is integer cents. Signed: income positive, expenses negative. */
export enum LedgerCategory {
  RideConstruction,
  RideRunning,
  Land,
  Landscaping,
  Admission,
  RideTickets,
  ShopSales,
  ShopStock,
  FoodDrinkSales,
  FoodDrinkStock,
  Wages,
  Marketing,
  Research,
  Interest,
  Donations,
  AnimalPurchase,
  AnimalFood,
  KeeperWages,
  COUNT,
}

export enum PriceMode {
  Free = 0,
  Admission = 1,
  PerRide = 2,
}

export const BASIS_POINTS = 10_000;
export const HISTORY_MONTHS = 5;
/** Persisted category count through save v43. Keep these IDs and their order stable. */
export const LEGACY_LEDGER_CATEGORY_COUNT = 14;
export const NO_CAMPAIGN = -1;
export const NO_TARGET = -1;

export interface ParkValueRide {
  valueCents: number;
  ridersLast5Minutes: number;
  typeBonus: number;
}

/** Figures refreshed with the park rating that decide how many guests arrive. */
export interface GuestGeneration {
  /** Chance per tick, out of 65536, that a guest arrives. */
  probability: number;
  suggestedGuestMax: number;
  /** Twice the value of open rides beyond what they charge, in cents. */
  rideValueForMoney: number;
}

export interface ActiveAward {
  awardId: number;
  expiresTick: number;
}

export interface ParkNewsItem {
  tick: number;
  awardId: number;
  text: string;
  positive: boolean;
}

/** Park measurements taken at the close of a month. Monetary values are in cents. */
export interface ParkMonthMetrics {
  readonly cash: number;
  readonly parkValue: number;
  readonly companyValue: number;
  readonly rating: number;
  readonly guests: number;
}

/** Values reported by other systems (rides, staff, guests) that the economy reads each refresh. */
export interface EconomyInputs {
  /** Staff wages owed per week, cents. */
  wageBillPerWeek: number;
  /** Ride running costs charged per fortnight, cents. */
  rideUpkeepPerFortnight: number;
  /** Sum of ride values, cents (park value input). */
  rideValue: number;
  /** Count of rides meeting the scenario's qualifying criteria. */
  qualifyingRideCount: number;
  /** Open attractions (rides, not stalls). */
  openAttractionCount: number;
  /** Sum of open attractions' excitement and intensity, in 1/100 units. */
  excitementTotal: number;
  intensityTotal: number;
  /** Guests currently leaving after being lost. */
  lostGuests: number;
  /** Guests who are unhappy, as a whole percent (0-100). */
  unhappyPercent: number;
  /** Average downtime across every ride and stall, as a whole percent (0-100). */
  rideDowntimePercent: number;
  /** Rides and stalls of every kind, open or not. */
  rideCount: number;
  /** Rides that have ratings (tested), open or not, and their summed ratings in eighths of 1/100. */
  ratedRideCount: number;
  ratedExcitementEighths: number;
  ratedIntensityEighths: number;
  /** Guests whose happiness is above the happy threshold. */
  happyGuests: number;
  /** Litter old enough to count against the park rating. */
  litter: number;
  casualties: number;
  drowningCasualties: number;
  fatalRideCrashes: number;
  /** Remaining rating penalty after monthly decay, in points. */
  drowningCasualtyPenalty: number;
  fatalRideCrashPenalty: number;
  /** Rating and attendance contribution of viewable exhibits. */
  zooAppeal?: number;
}

export interface Ledger {
  cash: number;
  loan: number;
  maxLoan: number;
  annualInterestBps: number;
  /** Scenario option: the park rating starts from the lower difficult-rating base. */
  difficultRating: boolean;
  priceMode: PriceMode;
  admissionPrice: number;
  inputs: EconomyInputs;
  /** Net per category for the month in progress. */
  monthlyTotals: Float64Array;
  /** Ring of the last HISTORY_MONTHS completed months, category-major within each month. */
  history: Float64Array;
  /** Shares the ledger's history cursor. Older saves have no measurements for these slots. */
  parkHistory: Array<ParkMonthMetrics | null>;
  historyHead: number;
  monthsCompleted: number;
  campaignId: number;
  campaignWeeksLeft: number;
  /** Ride or item the running campaign targets, or NO_TARGET. */
  campaignTarget: number;
  parkValue: number;
  parkRating: number;
  guestGeneration: GuestGeneration;
  activeAwards: ActiveAward[];
  parkNews: ParkNewsItem[];
  /** Latest escape even if newer messages have replaced its news entry. */
  lastAnimalEscapeTick?: number;
}

export function createLedger(): Ledger {
  return {
    cash: 1_000_000,
    loan: 0,
    maxLoan: 0,
    annualInterestBps: 0,
    difficultRating: false,
    priceMode: PriceMode.Free,
    admissionPrice: 0,
    inputs: {
      wageBillPerWeek: 0,
      rideUpkeepPerFortnight: 0,
      rideValue: 0,
      qualifyingRideCount: 0,
      openAttractionCount: 0,
      excitementTotal: 0,
      intensityTotal: 0,
      lostGuests: 0,
      unhappyPercent: 0,
      rideDowntimePercent: 0,
      rideCount: 0,
      ratedRideCount: 0,
      ratedExcitementEighths: 0,
      ratedIntensityEighths: 0,
      happyGuests: 0,
      litter: 0,
      casualties: 0,
      drowningCasualties: 0,
      fatalRideCrashes: 0,
      drowningCasualtyPenalty: 0,
      fatalRideCrashPenalty: 0,
    },
    monthlyTotals: new Float64Array(LedgerCategory.COUNT),
    history: new Float64Array(HISTORY_MONTHS * LedgerCategory.COUNT),
    parkHistory: new Array<ParkMonthMetrics | null>(HISTORY_MONTHS).fill(null),
    historyHead: 0,
    monthsCompleted: 0,
    campaignId: NO_CAMPAIGN,
    campaignWeeksLeft: 0,
    campaignTarget: NO_TARGET,
    parkValue: 0,
    parkRating: 0,
    guestGeneration: { probability: 0, suggestedGuestMax: 0, rideValueForMoney: 0 },
    activeAwards: [],
    parkNews: [],
  };
}

export function post(l: Ledger, category: LedgerCategory, signedCents: number): void {
  l.cash += signedCents;
  l.monthlyTotals[category] += signedCents;
}

/** Net for a completed month: monthsAgo 0 is the most recent. Zero if that month never completed. */
export function completedMonthTotal(l: Ledger, category: LedgerCategory, monthsAgo = 0): number {
  if (monthsAgo < 0 || monthsAgo >= Math.min(l.monthsCompleted, HISTORY_MONTHS)) return 0;
  const slot = (l.historyHead - monthsAgo + HISTORY_MONTHS) % HISTORY_MONTHS;
  return l.history[slot * LedgerCategory.COUNT + category];
}

export function rollMonth(l: Ledger): void {
  l.historyHead = (l.historyHead + 1) % HISTORY_MONTHS;
  l.history.set(l.monthlyTotals, l.historyHead * LedgerCategory.COUNT);
  l.parkHistory[l.historyHead] = null;
  l.monthlyTotals.fill(0);
  l.monthsCompleted++;
}

interface LedgerCategorySave {
  current: number;
  /** Physical ring order, indexed by historyHead. */
  history: number[];
}

export interface LedgerSave {
  cash: number;
  loan: number;
  maxLoan: number;
  annualInterestBps: number;
  difficultRating?: boolean;
  priceMode: PriceMode;
  admissionPrice: number;
  inputs: EconomyInputs;
  categories?: Record<string, LedgerCategorySave>;
  /** Positional ring in saves through v43. */
  monthlyTotals?: number[];
  history?: number[];
  parkHistory?: Array<ParkMonthMetrics | null>;
  historyHead: number;
  monthsCompleted: number;
  campaignId: number;
  campaignWeeksLeft: number;
  campaignTarget?: number;
  parkValue: number;
  parkRating: number;
  guestGeneration?: GuestGeneration;
  activeAwards?: ActiveAward[];
  parkNews?: ParkNewsItem[];
  lastAnimalEscapeTick?: number;
}

export function saveLedger(l: Ledger): LedgerSave {
  const categories: Record<string, LedgerCategorySave> = {};
  for (let category = 0; category < LedgerCategory.COUNT; category++) {
    categories[category] = {
      current: l.monthlyTotals[category],
      history: Array.from(
        { length: HISTORY_MONTHS },
        (_, month) => l.history[month * LedgerCategory.COUNT + category],
      ),
    };
  }
  return {
    cash: l.cash,
    loan: l.loan,
    maxLoan: l.maxLoan,
    annualInterestBps: l.annualInterestBps,
    difficultRating: l.difficultRating,
    priceMode: l.priceMode,
    admissionPrice: l.admissionPrice,
    inputs: { ...l.inputs },
    categories,
    parkHistory: l.parkHistory.slice(),
    historyHead: l.historyHead,
    monthsCompleted: l.monthsCompleted,
    campaignId: l.campaignId,
    campaignWeeksLeft: l.campaignWeeksLeft,
    campaignTarget: l.campaignTarget,
    parkValue: l.parkValue,
    parkRating: l.parkRating,
    guestGeneration: { ...l.guestGeneration },
    activeAwards: l.activeAwards.map((award) => ({ ...award })),
    parkNews: l.parkNews.map((item) => ({ ...item })),
    lastAnimalEscapeTick: l.lastAnimalEscapeTick,
  };
}

export function restoreLedger(l: Ledger, s: LedgerSave): void {
  l.cash = s.cash;
  l.loan = s.loan;
  l.maxLoan = s.maxLoan;
  l.annualInterestBps = s.annualInterestBps;
  l.difficultRating = s.difficultRating ?? false;
  l.priceMode = s.priceMode;
  l.admissionPrice = s.admissionPrice;
  l.inputs = { ...createLedger().inputs, ...s.inputs };
  l.monthlyTotals.fill(0);
  l.history.fill(0);
  for (let category = 0; category < LedgerCategory.COUNT; category++) {
    const saved = s.categories?.[category];
    const legacy = !s.categories && category < LEGACY_LEDGER_CATEGORY_COUNT;
    l.monthlyTotals[category] = saved?.current ?? (legacy ? (s.monthlyTotals?.[category] ?? 0) : 0);
    for (let month = 0; month < HISTORY_MONTHS; month++) {
      l.history[month * LedgerCategory.COUNT + category] =
        saved?.history?.[month] ??
        (legacy ? (s.history?.[month * LEGACY_LEDGER_CATEGORY_COUNT + category] ?? 0) : 0);
    }
  }
  for (let slot = 0; slot < HISTORY_MONTHS; slot++) {
    const sample = Array.isArray(s.parkHistory) ? s.parkHistory[slot] : null;
    l.parkHistory[slot] =
      sample &&
      [sample.cash, sample.parkValue, sample.companyValue, sample.rating, sample.guests].every(
        Number.isSafeInteger,
      )
        ? sample
        : null;
  }
  l.historyHead = s.historyHead;
  l.monthsCompleted = s.monthsCompleted;
  l.campaignId = s.campaignId;
  l.campaignWeeksLeft = s.campaignWeeksLeft;
  l.campaignTarget = s.campaignTarget ?? NO_TARGET;
  l.parkValue = s.parkValue;
  l.parkRating = s.parkRating;
  l.guestGeneration = { ...createLedger().guestGeneration, ...s.guestGeneration };
  l.activeAwards = (s.activeAwards ?? []).map((award) => ({ ...award }));
  l.parkNews = (s.parkNews ?? []).map((item) => ({ ...item }));
  l.lastAnimalEscapeTick = s.lastAnimalEscapeTick ?? lastEscapeTickInNews(l.parkNews);
}
