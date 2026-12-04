# Economy

## 1. Overview and player feel

The economy is a pressure system that turns park design into a sequence of bets. The player borrows against a scenario-defined ceiling, spends cash to build and acquire land, then tries to convert guest traffic into admission, ride, and shop revenue before recurring wages, operations, stock, research, marketing, and interest consume the runway. A profitable park is not automatically a successful one: the scenario may instead require a guest count, rating, park value, loan repayment, sales target, or qualifying coasters by a deadline.

The central choice is the scenario's revenue model. In RCT2, scenarios generally allow either admission at the gate or per-ride charges, not both. Shops remain a second stream in either model. New rides draw interest and justify higher prices; age and poor performance erode what guests consider fair. The monthly finance report makes the consequences legible, while the player's short-term cash balance makes them urgent.

**Confidence convention:** *multiple sources* means the RCT2 manual and an independent mechanics reference agree on the behavior; *single source* means one source describes it; *inferred* means this is a proposed OpenCoaster simplification pending validation. Formula guides below often derive from OpenRCT2 analysis; they are behavioral clues, not permission to copy code or a claim that every edge case matches the original executable.

## 2. Rules

### Money, income, and expenses

- **Currency and accounting unit — single source.** RCT2 displays scenario-selected currency and prices in hundredths (e.g. $1.50); implementations should store integer minor units, not floats. Avoid hard-coding a currency symbol. [RCT2 manual](https://rct2.rctspace.com/rct2_manual.pdf)
- **Gate admission vs. pay-per-ride — multiple sources.** In the standard RCT2 scenario rules, charge at the gate or charge for rides, not both. Some scenarios disable money entirely. Store the policy on the scenario and reject/disable incompatible price controls. The scenario editor also sets land prices and construction restrictions. [RCT2 manual](https://rct2.rctspace.com/rct2_manual.pdf), [OpenRCT2 finance guide](https://docs.openrct2.io/en/latest/playing/finances/)
- **Admission price — manual rule and scenario choice.** The manual describes a configurable gate price from free up to $100; the scenario selects whether gate or per-ride pricing is active. The starter uses pay-per-ride and $0 admission. OpenRCT2's new-park $10 gate default is a source reference, not the starter's setting. [RCT2 manual](https://rct2.rctspace.com/rct2_manual.pdf), [OpenRCT2 Park.cpp](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/world/Park.cpp)
- **Guest cash — scenario-defined with OpenRCT2 reference offsets.** The scenario editor sets average guest cash; the starter setting is $50. OpenRCT2 source-derived guest cash uses offsets of -$10, $0, +$10, and +$20 around that configured value. These are compatibility references, not universal RCT2 settings. [RCT2 manual](https://rct2.rctspace.com/rct2_manual.pdf), [OpenRCT2 Park.cpp](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/world/Park.cpp)
- **Guest generation — OpenRCT2 behavior reference.** Every simulation tick, OpenCoaster compares one 16-bit random value against a base arrival rate of 50 plus the park-rating contribution clamped to 0–650 above rating 200. Marketing and awards can modify that rate. Once guest count exceeds the combined guest-generation bonus of open attractions, the rate is divided by four. An entry fee above the combined open-ride value for money (ride value net of ticket prices) divides the rate by four; if half the entry fee still exceeds that value, a second quartering applies. OpenCoaster refreshes the spontaneous-arrival probability, suggested guest maximum, and ride value for money with the park rating every 512 ticks. The suggested maximum sums authored bonuses from guest-serving rides, stalls and facilities, with a legacy table and generic fallbacks for types without authored values. OpenCoaster tunes the expansion ride bonuses against its existing catalog. Marketing uses a separate roll. The starter's seven open types contribute 200 in total: 45 Merry-Go-Round, 45 Ferris Wheel, 35 Swinging Ship, 40 Twist, 15 food stall, 15 drink stall, and 5 toilets. These are OpenRCT2 compatibility references, not values stated in the RCT2 manual. [OpenRCT2 Park.cpp](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/world/Park.cpp), [OpenRCT2 RideData.cpp](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/ride/RideData.cpp)
- **Ride income and price tolerance — implementation plus behavior reference.** Guests pay per ride only in pay-per-ride scenarios. OpenCoaster currently refuses tickets above twice the ride's value, with a $6 minimum threshold; the ride window uses the same rule. The starter defaults are $1.00 for the Merry-Go-Round, Ferris Wheel and Twist, and $1.50 for the Swinging Ship, matching selected OpenRCT2 descriptor references. A community guide reports that original-game willingness-to-pay depends on ride ratings, age and admission, but its detailed formula is not transcribed here and remains unverified. The OpenCoaster threshold is not claimed as confirmed RCT2 behavior. [OpenRCT2 RideData.cpp](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/ride/RideData.cpp), [ride price guide](https://forums.openrct2.org/topic/2737-guide-how-much-can-you-charge-for-your-rides/)
- **Shop and stall revenue — multiple sources.** Stalls sell items, charge per use for some facilities, and incur flat running costs; inventory cost is a separate expense. Item demand depends on guest needs and product; weather changes both demand and acceptable prices. Food and drink can have changing hot/base/cold values. [RCT2 manual](https://rct2.rctspace.com/downloads/RCTycoon%20Manual%2008311.pdf), [Shops & Stalls](https://docs.openrct2.io/en/latest/playing/shops_and_stalls/)
- **Merchandise pricing and stock — source-backed compatibility values.** OpenRCT2's shop-item table sets, for every item, a stock cost, a mild/hot/cold value and a starting price; the starter food stall sells burgers at $1.50 with $0.50 stock cost and the drink stall drinks at $1.20 with $0.30 stock cost. Guests make purchases according to hunger or thirst, nausea, rain, temperature, mood, available cash and price acceptance; there is no fixed purchase count per visit. The full item table, per-stall item lists, purchase checks and eating effects are in [shops-stalls.md](shops-stalls.md). These are OpenRCT2 references, not prices specified by the manual as universal defaults. [OpenRCT2 shops and stalls](https://docs.openrct2.io/en/latest/playing/shops_and_stalls/), [OpenRCT2 ShopItem.cpp](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/ride/ShopItem.cpp), [OpenRCT2 Guest.cpp](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/entity/Guest.cpp)
- **Construction and landscaping — multiple sources.** New rides, shops, landscaping, scenery, and land purchases debit cash when placed; demolishing items can return some cash. OpenCoaster ride demolition refunds the ride's base and track-piece construction costs in full before any guest has been served, or 70% rounded down afterward. This percentage is an OpenCoaster implementation heuristic: the manual distinguishes new from used rides but does not establish this exact rate. Costs are distinct ledger categories, not one generic “build” total. [RCT2 manual](https://rct2.rctspace.com/downloads/RCTycoon%20Manual%2008311.pdf), [Finances](https://docs.openrct2.io/en/latest/playing/finances/)
- **Land ownership — single source.** Scenarios set the price of land and construction rights; these are separate purchase cases. Acquiring construction rights allows building over land without buying the underlying tile. Ownership/rights should be tile state, while purchase cost is an immediate ledger event. OpenCoaster stores ownership and rights per tile and applies fixed named prices; scenario price fields and purchase controls remain deferred. [RCT2 manual](https://www.andrewsteele.me.uk/technology/game_manuals/rollercoaster_tycoon_ii.pdf)
- **Running costs — descriptor values plus an unsettled fallback.** OpenRCT2 ride descriptors report $3.10 per fortnight for the Merry-Go-Round, Ferris Wheel, Swinging Ship, Twist, food stall, drink stall, and toilets. OpenCoaster adopts those seven values. Other types without an explicit descriptor-backed cost still use a build-cost divisor heuristic; public player-facing sources do not establish a universal divisor, so that fallback remains unsettled. Shop stock is charged per sale separately from running costs. [OpenRCT2 finances](https://docs.openrct2.io/en/latest/playing/finances/), [OpenRCT2 RideData.cpp](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/ride/RideData.cpp), [local ride catalog](../../src/sim/rides/ride-types.ts)
- **Staff wages — manual salaries, weekly compatibility cadence.** The RCT2 manual lists monthly salaries of $50 for a handyman, $80 mechanic, $60 security guard, and $55 entertainer. OpenRCT2 documents wages as weekly; OpenCoaster divides each monthly salary into four equal weekly charges. This separates the manual-confirmed wage values from the compatibility-reference cadence. [RCT2 manual](https://rct2.rctspace.com/rct2_manual.pdf), [OpenRCT2 finance guide](https://docs.openrct2.io/en/latest/playing/finances/), [OpenRCT2 Staff.cpp](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/entity/Staff.cpp)

### Loans and interest

- **Loan controls — multiple sources.** Each scenario defines starting debt, maximum debt, and annual interest rate. Player adjustments move in $1,000 increments, and debt may be repaid subject to available cash. Cash-on-hand changes by the borrowed/repaid amount. [RCT2 manual](https://rct2.rctspace.com/downloads/RCTycoon%20Manual%2008311.pdf), [scenario editor manual](https://www.andrewsteele.me.uk/technology/game_manuals/rollercoaster_tycoon_ii.pdf)
- **Interest cadence and formula — compatibility behavior.** The RCT2 manual confirms a scenario-configured annual rate but does not specify arithmetic or rounding. OpenRCT2 documents weekly charges; its compatibility behavior gives $61.03 per week ($244.12 for four charges) on $20,000 at 10%. OpenCoaster now matches that observed conversion and per-payment rounding. This establishes the OpenRCT2 comparator, not original-game confirmation. [OpenRCT2 finances](https://docs.openrct2.io/en/latest/playing/finances/), [OpenRCT2 Finance.cpp](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/management/Finance.cpp), [RCT2 manual](https://rct2.rctspace.com/rct2_manual.pdf)
- **Company value — multiple sources.** `companyValue = parkValue + cashOnHand - loanBalance`. This is a derived metric, not an asset account. [RCT2 manual](https://rctv2.rctspace.com/downloads/RCTycoon%20Manual%2008311.pdf), [finance guide](https://steamcommunity.com/sharedfiles/filedetails/?id=1830311909)

### Monthly financial report

- **Purpose and window — multiple sources.** The income/expenditure report shows a rolling month-by-month ledger; the manual describes it as the detailed statement. Other finance views show cash net of debt, park value, and weekly profit. RCT2/OpenRCT2 finance UI documents six tabs: summary, financial graph, park-value graph, profit graph, marketing, and research funding. [RCT2 manual](https://rctv2.rctspace.com/downloads/RCTycoon%20Manual%2008311.pdf), [OpenRCT2 finances](https://docs.openrct2.io/en/latest/playing/finances/)
- **Ledger categories — multiple sources.** Keep at least: ride construction, ride running costs, land purchase, landscaping, park entrance tickets, ride tickets, shop sales, shop stock, food/drink sales, food/drink stock, staff wages, marketing, research, loan interest, and total. The UI may combine shop and food sales in presentation; preserve separate underlying categories to support objectives. [RCT2 finance breakdown](https://grajcownik.pl/gry-strategiczne/rollercoaster-tycoon-2/finanse/)
- **Posting cadence — compatibility reference.** OpenRCT2 references place wages, research funding, interest, and marketing on weekly boundaries; ride upkeep is charged twice per month and the finance ledger rolls monthly. OpenCoaster follows those periods. The four-week park month makes each wage charge one quarter of the manual's listed monthly salary. Transactions affect cash when posted. Exact same-tick ordering remains an implementation detail. [OpenRCT2 finances](https://docs.openrct2.io/en/latest/playing/finances/), [time/update cycle reference](https://deepwiki.com/OpenRCT2/OpenRCT2/4.5-park-management), [RCT2 finance breakdown](https://grajcownik.pl/gry-strategiczne/rollercoaster-tycoon-2/finanse/)

### Marketing

- **Campaign model — multiple sources.** Marketing is a paid, time-limited weekly campaign intended to increase new guest visits. The player chooses a campaign and duration in weeks; campaign effects stop at expiry. Vouchers promise a specific price/freebie, so campaign fulfillment depends on the park's actual admission or offer. The manual lists free-entry vouchers, free-ride vouchers, half-price entry, free food/drink, park advertising, and ride advertising. [RCT2 manual](https://rct2.rctspace.com/rct2_manual.pdf)
- **Rates and exact response — single source / open question.** Manual transcriptions disagree: one extraction gives voucher campaigns at $50/week and park ads at $350/week; another gives $150/week vouchers and $250/week park ads. The second transcription's layout does not make the sixth campaign/rate clear. This may be OCR/manual-edition variance. Campaign guest multipliers by level/duration and the exact six campaign definitions need direct verification; treat listed prices as hypotheses rather than constants. [Manual transcription A](https://www.andrewsteele.me.uk/technology/game_manuals/rollercoaster_tycoon_ii.pdf), [manual transcription B](https://rct2.rctspace.com/downloads/RCTycoon%20Manual%2008311.pdf)

### Research and development

- **Research tree — multiple sources.** Scenario data defines already available inventions and an ordered/randomized list of unreleased inventions. Research categories/priorities include ride families and scenery; newly completed discoveries add buildable objects. A category with no remaining inventions is unavailable. The manual describes current project, expected completion, and latest completed development. [RCT2 manual](https://rctv2.rctspace.com/downloads/RCTycoon%20Manual%2008311.pdf), [scenario editor manual](https://www.andrewsteele.me.uk/technology/game_manuals/rollercoaster_tycoon_ii.pdf)
- **Funding and priority — multiple sources.** Funding choices are none, minimum, normal, maximum, with an independently selected set of categories to prioritize. More monthly funding advances research faster. If no categories are selected, research makes no progress while the player still pays. [RCT2 manual](https://rctv2.rctspace.com/downloads/RCTycoon%20Manual%2008311.pdf)
- **Funding amounts and unlock interval — single source.** A community research reference reports $100/month minimum, $200/month normal, $400/month maximum, with discoveries approximately every 60/45/30 days respectively. This cadence is approximate and conflicts with the exact 32-day simulation month; treat the amounts and intervals as provisional and validate in RCT2. [Research reference](https://rct.fandom.com/wiki/Research)
- **Selection behavior — open question.** Priority appears to constrain eligible categories, while scenario invention ordering controls which item comes next. Whether the game chooses randomly among selected categories, weights by category, or follows one global shuffled sequence must be established from original-game experiments.

### Park rating, park value, and awards

- **Park rating — multiple sources for range/effect; single source for formula.** Rating ranges 0–999 and affects scenario goals and guest attraction. A detailed formula guide reports a base 1,150 (1,050 in difficult-rating parks), then these factors: guest count (`min(guestCount, 2000) / 13`, subtracted from 150, giving −150 to +3); happiness among guests over 50% (penalty from −500 to 0); lost guests that are leaving (first 25 free, then −7 each); ride uptime (up to −200); average ride excitement/intensity proximity to 3.68/5.20 (up to −100); total excitement and intensity (up to −200 until each total reaches 80.00); litter (−4 each to −600); and casualties (up to −1,000, with decay). Final value clamps to 0–999. This is a single community reverse-engineering source; the manual alone does not publish the formula. [Park rating guide](https://forums.openrct2.org/topic/2798-guide-to-calculate-park-rating/)
- **Park value — single source.** A detailed guide reports that park value adds $7 per current guest to ride values. A ride's contribution uses its stats/value, age, five-minute throughput, and a per-ride-type bonus; duplicate ride types receive a 25% reduction. This changes over time as rides age and throughput changes. The exact displayed formula is image-based in the source; transcribe and validate before implementation. The manual independently describes park value qualitatively as land/equipment, ride quality and profitability, and park reputation/rating. [Park value guide](https://forums.openrct2.org/topic/2876-guide-how-to-calculate-park-value/), [RCT2 manual](https://rctv2.rctspace.com/downloads/RCTycoon%20Manual%2008311.pdf)
- **Awards — single source.** Awards are periodic park assessments with mutually exclusive pairs/categories. A detailed guide reports a positive active award multiplies guest-spawn probability by 1.25 and a negative one by 0.75. Conditions include cleanliness/scenery, ride counts, food/toilets per guest, staff coverage, ride popularity, safety, and price/value. Examples: best roller coasters requires six open coasters; best gentle rides requires ten open gentle rides; safest park checks recent fatal crashes and vandalism thoughts. Implement award definitions as data predicates and reevaluate on a slow cadence; exact thresholds should be verified. [Awards guide](https://forums.openrct2.org/topic/2732-guide-to-win-awards-with-your-park-in-openrct2/)

**Expanded award-catalog candidate (low-confidence, cross-version secondary guide):** The RCT1/RCT2 awards guide describes 17 candidate awards, 12 positive and 5 negative. Its RCT2-only scope is not consistently distinguished, so this is an implementation inventory rather than proof that every entry exists in every RCT2 release. The reported positive set is Best Custom-Designed Rides, Best Gentle Rides, Best Park Food, Best Park Toilets, Best Park Value, Best Roller Coasters, Best Staff, Best Water Rides, Most Beautiful Park, Most Dazzling Ride Color Schemes, Safest Park, and Tidiest Park. The reported negative set is Most Confusing Park Layout, Most Disappointing Park, Untidiest Park, Worst Park Food, and Worst Park Value. OpenCoaster grants at most one eligible award at a month start and caps active awards at four. It uses the guide's five-month duration and ±25% natural guest-generation effects. Advertising uses a separate roll. The water-ride award checks for an open ride that serves guests in the water category. Other criteria use local proxies, such as ride excitement and park rating for Most Beautiful Park. Exact vanilla RCT2 criteria remain unverified. [Out of Games awards guide](https://outof.games/realms/rollercoastertycoon/guides/532-guide-to-awards-in-roller-coaster-tycoon-1-2/)

The Out of Games guide reports a five-month duration, at most four active awards, and multiplicative 1.25 / 0.75 natural-guest-generation factors; it says advertising arrivals are not modified. The older OpenRCT2-derived guide reports four months. OpenCoaster currently chooses five months and the reported multipliers; this is a documented compatibility hypothesis, not a verified vanilla behavior.

**OpenCoaster wildlife award.** A park with animals can earn Best Wildlife Reserve at the monthly review. Each animal needs a closed exhibit, at least 160 happiness out of 255, and at least 800 habitat suitability out of 1,000 for its species. The habitat score accounts for shared space. The park must go one in-game month without an escape. The wildlife award takes the next available slot and uses the standard positive award duration and arrival boost. [Wildlife eligibility](../../src/sim/zoo/wildlife-award.ts) · [Award selection](../../src/sim/economy/awards.ts)

### Scenario objectives and evaluation

- **Objective catalog — multiple sources.** Implemented scenario kinds cover guests and park value by date, guests with a rating requirement/floor, repay loan plus park value, monthly ride-ticket income, monthly food/drink/merchandise profit, build ride counts, qualifying coaster types by excitement and length, completed qualifying coasters, best-ride excitement, and open-ended “Have Fun.” The RCT2 manual establishes the player-facing date-goal model; the fuller inventory comes from game-string labels and remains a compatibility inventory, not proof that every evaluation edge matches vanilla RCT2. [RCT2 manual](https://rct2.rctspace.com/rct2_manual.pdf), [game-string labels](https://github-wiki-see.page/m/openrct2/openrct2/wiki/Strings-used-in-the-game)
- **Evaluation — single source.** Time-limited goals compare current metrics at the first simulation tick at or after the deadline; monthly-income goals read the most recently completed ledger month. Coaster length is the simulation's track centre-line length in `TILE_UNITS`. These deadline and unit choices are implementation decisions; original-game boundary behavior and length conversion remain open. `Repay loan + park value` requires both zero loan and the value threshold.
- **Do not substitute newer variants.** OpenRCT2 adds options and objective extensions; OpenCoaster targets the RCT1/RCT2-era baseline. Keep scenario objective types extensible, but do not silently import later custom-objective features. [Objective overview](https://deepwiki.com/OpenRCT2/OpenRCT2/4.5-park-management)

### Time progression and economy cadence

- **Simulation clock — multiple sources.** Run simulation logic at 40 ticks/sec (25 ms/tick), independent of rendering. One month is 16,384 ticks = 409.6 seconds = 6m49.6s at normal speed. One year is eight months, March through October, or 131,072 ticks = 54m36.8s. A week is one quarter-month (4,096 ticks); a fortnight is half-month (8,192 ticks). Date display maps month progress to 30/31 day labels; it does not change the fixed month duration. [Date and Time reference](https://github-wiki-see.page/m/Sadret/openrct2-plugin-wiki/wiki/Date-and-Time), [speedrunning mechanics discussion](https://www.speedrun.com/rct1/forums/6hmli)
- **Periodic update schedule — inferred from OpenRCT2 references.** OpenRCT2 summaries report weekly wages/research/interest/marketing (4,096 ticks), ride upkeep twice monthly (8,192 ticks), monthly report/objective updates (16,384 ticks), and park rating/value refresh every 512 ticks. Use this as an implementation schedule hypothesis, not a verified vanilla RCT2 contract. Exact ordering at shared boundaries is undocumented and must be tested against original behavior. [Simulation update cycle](https://deepwiki.com/OpenRCT2/OpenRCT2/4.5-park-management), [date reference](https://github-wiki-see.page/m/Sadret/openrct2-plugin-wiki/wiki/Date-and-Time)

### RCT1 differences

- **Admission model — single source.** RCT1 allows charging both admission and ride tickets; standard RCT2 scenarios choose one model. Prefer RCT2 behavior for OpenCoaster, but store pricing policy as scenario configuration so an optional legacy mode remains possible. [RCT1/RCT2 pricing discussion](https://forums.openrct2.org/topic/5602-charging-for-both-rides-and-park-entrance/)
- **Calendar — single source.** Both versions use the distinctive eight-month park year in the RCT1/RCT2 family. Use the RCT2 40 Hz and fixed 16,384-tick month mapping above as the target; verify on original RCT2 before claiming exact compatibility. [Date and Time reference](https://github-wiki-see.page/m/Sadret/openrct2-plugin-wiki/wiki/Date-and-Time)

## 3. Data model proposal

Use deterministic integer money and fixed-point values. Keep scenario definitions and research/award/objective rules as small immutable tables. Park economy is mostly aggregate state; the high-cardinality entities are guests, rides, shops, staff, and tiles.

```ts
type Money = number; // signed integer minor units (1/100 currency)
type Tick = number;  // integer simulation ticks
type ScenarioPriceMode = "admission" | "per-ride" | "free";
type LedgerCategory =
  | "rideConstruction" | "rideRunning" | "land" | "landscaping"
  | "admission" | "rideTickets" | "shopSales" | "shopStock"
  | "foodDrinkSales" | "foodDrinkStock" | "wages" | "marketing"
  | "research" | "interest";

interface EconomyState {
  cash: Money;
  loan: Money;
  maxLoan: Money;
  annualInterestBps: number;
  admissionPrice: Money;
  priceMode: ScenarioPriceMode;
  ledgerMonth: number;
  ledger: Float64Array; // integer minor units, category x rolling 5 months
  tickOfLastWeeklyCharge: Tick;
  tickOfLastFortnightCharge: Tick;
  tickOfLastMonthRollover: Tick;
}

interface ResearchState {
  funding: 0 | 1 | 2 | 3; // none/minimum/normal/maximum
  enabledCategoryMask: number;
  progress: number;      // integer work units
  inventionCursor: number;
  discovered: Uint8Array; // scenario invention index -> 0/1
}

interface MarketingCampaignState {
  campaignId: number;
  targetRideId: number; // -1 for park-wide
  weeksRemaining: number;
  paidThroughTick: Tick;
}

interface RideEconomyColumns {
  price: Int32Array;
  constructionCost: Int32Array;
  runningCostPerFortnight: Int32Array;
  salesThisMonth: Int32Array;
  stockCostThisMonth: Int32Array;
  ridersLast5Minutes: Uint16Array;
  ageMonths: Uint16Array;
}

interface StallEconomyColumns {
  priceByItem: Int32Array;
  salesThisMonth: Int32Array;
  stockCostThisMonth: Int32Array;
  stockCostPerItem: Uint16Array;
  runningCostPerHour: Uint16Array;
  weatherBand: Uint8Array;
}
```

Guests should use existing SoA fields (cash, happiness, hunger/thirst, purchase/ride decisions) rather than per-guest economy objects. Tile ownership and construction rights belong in world tile columns. Keep each transaction in integer minor units; use wide/safe integer arithmetic for `principal * rate` and park-value intermediate sums. Ledger entries can aggregate by category and month; retain individual transaction events only if an audit/activity log is needed.

**Per-tick cost target (inferred):** Do not scan every guest, ride, or tile for economy work each tick. Per tick update the clock and check a few counters; charge due systems only on 4,096/8,192/16,384-tick boundaries. Guest purchases add a constant-time transaction to cash and category totals. Ride/stall pricing checks happen only when a guest considers purchase. Monthly ledger shift is O(categories × retained months); research selection is O(number of eligible inventions) only on a research completion boundary. Park-value work can be O(rides) every 512 ticks initially. Natural arrivals roll every tick against the cached probability, which includes the effect of active awards. The monthly review scans wildlife eligibility outside the guest update path. Target thousands of guests at 40 Hz: aggregate economy overhead should be O(1) per tick plus O(number of purchase events), with no O(guests) economy sweep.

## 4. Dependencies on other subsystems

- **Guests:** cash, happiness, needs, ride valuation, price rejection, item purchases, admission decisions, marketing attraction, and guest thoughts that feed park rating and awards.
- **Rides and track:** construction cost, capacity/throughput, operating costs, ride uptime, age, stats, rider counts, and ticket sales; track design determines construction and some operating cost.
- **Shops/stalls:** item catalog, weather-sensitive demand/value, inventory cost, sales events, and facility fees.
- **Staff and world:** wage counts; tile ownership/construction rights; terrain/scenery spending; service quality influences guest happiness/rating and award conditions.
- **Research:** scenario invention list, category filters, completion/unlock events, build catalog availability, and novelty/guest attraction.
- **Scenario/objective system:** starting cash/debt, loan cap/rate, land prices, price mode, research availability, marketing restrictions, objective thresholds/deadlines, and success/failure evaluation.
- **Simulation clock:** fixed tick schedule is the source of truth for weekly, fortnightly, monthly, and deadline events.
- **Rendering/UI:** finance report, price controls, loan/research/marketing panels, award notifications, graphs; UI reads snapshots and emits commands, never owns money calculations.

## 5. Prioritized implementation checklist

### MVP

1. Store cash, debt, maximum debt, interest rate, price mode, admission/ride/shop prices, and all money as integer minor units.
2. Implement scenario-configured admission vs. per-ride modes and guest purchase transactions; add item stock cost and income ledger entries.
3. Debit construction, landscaping, land, and construction-right purchases at action time; ride demolition currently refunds full construction cost before service and 70% after service, with the used-ride rate retained as a game-balance heuristic pending original-game verification.
4. Add scenario staff wages, ride/stall running costs, and interest as recurring charges; show cash changes immediately. OpenCoaster currently uses manual monthly staff rates divided by the four weeks in a park month, fortnightly ride upkeep, and weekly interest/marketing.
5. Implement deterministic 40 Hz clock with 16,384 ticks/month and 8 months/year; make pause/speed affect wall time, not ticks per game month.
6. Implement rolling monthly income/expense summary and `companyValue = parkValue + cash - loan`.
7. Support basic objective predicates: guests by date, park value by date, monthly sales/income, repay loan + value, and qualifying coaster count/length/excitement.
8. Add data-driven research funding/priorities and limited invention completion; persist scenario invention state.

### Fidelity

9. Verify and implement original-game ride price valuation, ride aging, admission interaction, and guest price rejection.
10. Add per-item stock costs, weather-dependent shop pricing and purchase rules, cash machines, toilets, and voucher steering toward the named target.
11. Reproduce marketing campaign prices, weekly guest multipliers, ride targeting, duration, and fulfillment complaints.
12. Verify loan-interest rounding and exact charge boundary ordering; support scenario currency conversion/display.
13. Implement park rating, park value, award predicates, spawn effects, objective failure/warning rules, and detailed report graphs.
14. Optimize rating/value aggregation for large parks; validate economy event throughput at 40 ticks/sec with thousands of guests.

## 6. Open questions and sources

### Open questions

1. Which of the conflicting RCT2 manual transcriptions has correct marketing campaign costs for the target edition and currency?
2. What exact unit and rounding rule applies to the configured annual interest rate, and is interest charged on each weekly boundary before or after other ledger entries?
3. What are the exact original-game ride valuation, age multipliers, and guest willingness-to-pay formulas? The community guide's formulas are image-based and derived from OpenRCT2 analysis.
4. Are minimum/normal/maximum research funding exactly 100/200/400 currency units per month, and are 60/45/30-day discoveries fixed or dependent on remaining inventions/categories?
5. How does RCT2 select the next invention among enabled research categories, and how does priority interact with a scenario's ordered invention list?
6. What are the exact sales-conversion probabilities for each marketing campaign and which outcomes differ for existing versus prospective guests?
7. Is park value exactly `sum(ride value) + 7 * guests`, with duplicate-type penalty and no direct land/cash contribution, across all RCT2 editions?
8. What exact date boundary does a deadline objective evaluate, and what is the order of the monthly ledger rollover, recurring charges, research completion, guest generation, and success checks when they coincide?
9. Which park rating and award thresholds differ between RCT1 and RCT2, and which are only display-label changes?

### Sources

- [RCT2 manual — finances, research, marketing, land, scenario objectives](https://rct2.rctspace.com/downloads/RCTycoon%20Manual%2008311.pdf)
- [RCT2 manual mirror — scenario editor, objectives, financial parameters](https://www.andrewsteele.me.uk/technology/game_manuals/rollercoaster_tycoon_ii.pdf)
- [OpenRCT2 Finances documentation](https://docs.openrct2.io/en/latest/playing/finances/)
- [OpenRCT2 Shops & Stalls documentation](https://docs.openrct2.io/en/latest/playing/shops_and_stalls/)
- [Park rating formula guide](https://forums.openrct2.org/topic/2798-guide-how-to-calculate-park-rating/)
- [Park value formula guide](https://forums.openrct2.org/topic/2876-guide-how-to-calculate-park-value/)
- [Ride pricing guide](https://forums.openrct2.org/topic/2737-guide-how-much-can-you-charge-for-your-rides/)
- [Shop item pricing guide](https://forums.openrct2.org/topic/2747-guide-how-much-can-you-charge-for-your-shops/)
- [Awards guide](https://forums.openrct2.org/topic/2732-guide-to-win-awards-with-your-park-in-openrct2/)
- [Date and tick mapping reference](https://github-wiki-see.page/m/Sadret/openrct2-plugin-wiki/wiki/Date-and-Time)
- [Tick and update cadence summary](https://deepwiki.com/OpenRCT2/OpenRCT2/4.5-park-management)
- [Financial summary notes](https://rct.fandom.com/wiki/Financial_Summary)
- [Research reference](https://rct.fandom.com/wiki/Research)
- [RCT1/RCT2 admission difference discussion](https://forums.openrct2.org/topic/5602-charging-for-both-rides-and-park-entrance/)
