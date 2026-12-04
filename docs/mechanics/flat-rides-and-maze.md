# Flat rides and the Hedge Maze

Covers the base-game flat rides added in workstream W4 (3D Cinema, Circus, Crooked House, Flying Saucers, Dodgems, Launched Freefall, Roto-Drop, Magic Carpet, Motion Simulator, Space Rings, Swinging Inverter Ship) and the Hedge Maze. Facts below are restated in our own words from public wikis and guides; nothing comes from original game data or OpenRCT2 code. Implementation: [src/sim/rides/ride-types/flat.ts](../../src/sim/rides/ride-types/flat.ts) and [src/sim/rides/maze.ts](../../src/sim/rides/maze.ts); footprints and catalog numbers are tabulated in [docs/fidelity/rides.md](../fidelity/rides.md).

## Flat rides

### Reference facts

| Ride | Footprint | Capacity | Other public facts | Sources |
| --- | --- | --- | --- | --- |
| 3D Cinema | 3×3 | 20 | Shows one of several films; the film is chosen like an operating mode | [Fandom](https://rct.fandom.com/wiki/3D_Cinema) |
| Circus | 3×3 | 30 | A seated show | [Fandom](https://rct.fandom.com/wiki/Circus) |
| Crooked House | 3×3 | 5 | Never breaks down | [Fandom](https://rct.fandom.com/wiki/Crooked_House) |
| Flying Saucers | 4×4 | up to 12 | Guests steer their own cars around an arena | [Fandom](https://rct.fandom.com/wiki/Flying_Saucers) |
| Dodgems | 4×4 | up to 12 | Guests steer their own cars around an arena | [Fandom](https://rct.fandom.com/wiki/Dodgems) |
| Launched Freefall | 3×3 | 8 | A tall tower; the car is launched upward, or hoisted and launched downward | [Fandom](https://rct.fandom.com/wiki/Launched_Freefall), [Miraheze](https://rct.miraheze.org/wiki/Launched_Freefall), [StrategyWiki](https://strategywiki.org/wiki/RollerCoaster_Tycoon/Thrill_Rides) |
| Roto-Drop | 3×3 | 16 | A tall tower; a seat ring climbs, then drops | [Fandom](https://rct.fandom.com/wiki/Roto-Drop), [Miraheze](https://rct.miraheze.org/wiki/Roto-Drop), [StrategyWiki](https://strategywiki.org/wiki/RollerCoaster_Tycoon/Thrill_Rides) |
| Magic Carpet | 1×4 | 12 | A swinging platform | [Fandom](https://rct.fandom.com/wiki/Magic_Carpet), [StrategyWiki](https://strategywiki.org/wiki/RollerCoaster_Tycoon/Thrill_Rides) |
| Motion Simulator | 2×2 | — | Shows one of several films; the film is chosen like an operating mode | [Fandom](https://rct.fandom.com/wiki/Motion_Simulator), [StrategyWiki](https://strategywiki.org/wiki/RollerCoaster_Tycoon/Thrill_Rides) |
| Space Rings | 3×3 | 4 | One guest per ring; high nausea | [Fandom](https://rct.fandom.com/wiki/Space_Rings), [Miraheze](https://rct.miraheze.org/wiki/Space_Rings) |
| Swinging Inverter Ship | 1×4 | — | A ship that swings through a full circle | [Fandom](https://rct.fandom.com/wiki/Swinging_Inverter_Ship), [StrategyWiki](https://strategywiki.org/wiki/RollerCoaster_Tycoon/Thrill_Rides) |

### OpenCoaster behaviour

- Footprints and the capacities in the table follow the sources. No capacity was taken from the sources for the rides marked —; the Motion Simulator (8) and Swinging Inverter Ship (12) capacities are OpenCoaster tuning.
- Films and launch directions are `RideMode` entries. A mode is a label plus a rating adjustment; it does not change how the ride cycles. Film names are original to OpenCoaster.
- Every cost, running cost, reliability factor, cycle time and rating (base values and per-mode adjustments) is OpenCoaster tuning, not a measured value.
- The Crooked House has no breakdown types, so it never wears or breaks down. The two drop towers reserve 14 levels of clearance above their base.
- Research: the rides are appended as inventions to every research scenario and are available from the start in Open Grounds. Glacier Point forbids them along with its other flat rides.

## Hedge Maze

### Reference facts

- Hampton Court Palace’s hedge maze has multiple possible paths, turns, and dead ends. [Historic Royal Palaces](https://www.hrp.org.uk/hampton-court-palace/whats-on/the-maze/)
- Guests enter at the entrance and wander the paths until they reach the exit. [Fandom](https://rct.fandom.com/wiki/Maze), [outof.games maze guide](https://outof.games/realms/rollercoastertycoon/guides/495-guide-to-building-a-maze-in-rollercoaster-tycoon-1-2/)
- In the original, the player builds the maze by laying or clearing hedge sections on a grid, and the ratings grow with the maze's size; how winding or complex the paths are does not change them. Same sources.

### OpenCoaster behaviour

| Topic | OpenCoaster | Basis |
| --- | --- | --- |
| Footprint | Choose a 3×3 through 8×8 square before construction. The default is 5×5. Every size needs flat ground and uses the same construction price. | OpenCoaster tuning |
| Walls | Hedges stand on whole tile edges; the perimeter is hedged except where it faces the entrance and exit, and the player toggles interior edges with the Maze tool while the maze is closed | deliberate difference: no quarter-tile build or fill modes |
| Hedge cost | Free | tuning |
| Opening | Refused while hedges cut the entrance off from the exit | inferred from the reference flow |
| Run time | 160 ticks + 48 per tile of the shortest route + 96 per reachable dead end | OpenCoaster tuning |
| Ratings | Base 1.30 / 0.50 / 0.00; excitement and intensity rise with route length (excitement also with dead ends), each capped | deliberate difference, tuning |
| Guests | Ride the maze as a timed batch like other flat rides; up to four walkers are drawn along the route by the renderer, not simulated | deliberate difference |
| Breakdowns | None | tuning |
| Capacity | 16 | tuning |
