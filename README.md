# OpenCoaster

**Build roller coasters, run a theme park and wildlife zoo, and ride your creations in 3D POV — right in your browser.**

OpenCoaster is an open-source, clean-room theme-park and zoo management game inspired by classic late-1990s and early-2000s isometric coaster sims. Lay out paths, engineer coasters with lift hills, loops and corkscrews, ride them in first-person 3D Coaster Cam, care for 12 zoo animal species across 5 habitat biomes, hire staff, set prices and watch thousands of simulated guests decide whether your park is worth the ticket.

### [▶ Play now at opencoaster.noriagentic.com](https://opencoaster.noriagentic.com/)

No install, no account. Runs on desktop and phones, and works offline once loaded.

[![Watch the OpenCoaster Launch Trailer on YouTube](docs/screenshots/readme/trailer-poster.jpg)](https://youtu.be/sdc8Wgl4uwQ)

**Watch the Launch Trailer:** [YouTube (1080p60)](https://youtu.be/sdc8Wgl4uwQ) · [Interactive Trailer Page](https://opencoaster.noriagentic.com/trailer/)

## Showcase

![Emerald Lake Flagship overview in OpenCoaster: wooden and steel looping coasters, Ferris wheels, variable-height drop towers, log flume, wooden piers across Emerald Lake and a bustling brick midway.](docs/screenshots/readme/emerald-lake-hero.jpg)

_Emerald Lake Flagship — full park overview rendered in WebGL2 with 2× Retina HD sprites._

|                                                                                                                                                                                                      |                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ![Emerald Lakefront close-up showing a wooden pier, Ferris wheel, spiral slide, boat hire, log flume and guests carrying colorful balloons.](docs/screenshots/readme/emerald-lakefront.jpg)          | ![Snowcap Alpine Cliffs close-up with stone terraces, illuminated path lamps, timber bridges over alpine water and mountain coasters.](docs/screenshots/readme/alpine-cliffs.jpg)                            |
| **Emerald Lakefront** — boardwalks, flat rides, boat hire and poppable balloons.                                                                                                                     | **Snowcap Alpine Cliffs** — tiered mountain paths, timber bridges and dusk lighting.                                                                                                                         |
| ![Wildheart Safari Zoo Exhibits with lions, elephants, giraffes, zebras, ostriches and penguins in multi-biome habitats bordered by bustling walkways.](docs/screenshots/readme/safari-exhibits.jpg) | ![Coral Cove Tropical Lagoon spanning palm-lined islands connected by timber piers, with a steel looping coaster, water rides and beach boardwalks.](docs/screenshots/readme/coral-cove-lagoon.jpg)          |
| **Wildheart Safari** — 12 zoo species across 5 habitat biomes with viewing paths and donations.                                                                                                      | **Coral Cove Lagoon** — tropical island piers, water rides and over-water coasters.                                                                                                                          |
| ![Dragonspire Medieval Castle island surrounded by a moat, stone battlements, gatehouses, banners, fire braziers, drop tower and steel coaster.](docs/screenshots/readme/dragonspire-castle.jpg)     | ![Redrock Canyon Ravine featuring a crimson steel coaster sweeping over a desert river, wooden canyon bridge, drop tower and desert stalls.](docs/screenshots/readme/redrock-canyon.jpg)                     |
| **Dragonspire Medieval Castle** — moated battlements, banners and themed midways.                                                                                                                    | **Redrock Canyon Ravine** — desert coasters weaving across rivers and canyons.                                                                                                                               |
| ![3D First-Person Coaster Cam POV looking down a crimson steel drop track from the front car over a canyon river and bustling midway.](docs/screenshots/readme/coaster-cam-3d-pov.jpg)               | ![Playable in-game classic UI showing the top toolbar, exhibit habitat inspector window with species suitability gauges, live guest counter and park rating.](docs/screenshots/readme/ingame-classic-ui.jpg) |
| **3D First-Person Coaster Cam POV** — ride any coaster you build from the front seat.                                                                                                                | **Classic In-Game UI** — floating inspector windows, habitat telemetry and two-row toolbar.                                                                                                                  |

## What you can do

- **Build 114 rides & attractions.** Design **35 roller coaster types** piece by piece (lift hills, banked turns, vertical loops, corkscrews, vertical drops, cable lifts and heartline rolls), plus **27 flat & thrill rides**, **7 water rides**, **6 transport rides**, and **39 shops, stalls & facilities**. Customize **editable Go-Karts tracks, Hedge Mazes, and 5-Hole Mini Golf** courses, and tune **variable-height drop towers** (Launched Freefall, Roto-Drop and Terrace Lift). Save finished coasters as `.ocdesign` files and place them again in one tap.
- **Ride your coasters in 3D First-Person Coaster Cam POV.** Hop into the front car of any coaster in your park to experience your hills, banked turns, inversions and skyline in real-time 3D — day, dusk or night.
- **Build wildlife exhibits alongside rides.** Care for **12 zoo animal species across 5 habitat biomes** right inside any playable park. Enclose exhibits with barriers and gates, balance terrain, water, foliage, rocks and shelters, place enrichment items, assign keepers and collect guest viewing donations.
- **Decorate with 245 scenery pieces across 15 themes.** Shape terrain and water, buy land and construction rights, lay footpaths, queues, ramps and raised bridges, and theme your park with castles, safari shelters, tropical palms, desert outposts, gardens, fountains, statues, benches, bins and dusk-lit lamps.
- **Watch thousands of guests think for themselves.** Every guest tracks hunger, thirst, toilet needs, energy, nausea and happiness, has a thrill preference and budget, evaluates ride and ticket prices, queues single file, watches zoo habitats, carries **poppable balloons** and shares live thoughts.
- **Hire and manage staff.** Handymen sweep, mow, water and empty bins; mechanics inspect and repair rides; zookeepers feed and care for exhibits; security guards deter vandals; entertainers cheer guests up. Assign patrol areas and work orders.
- **Play 27 scenarios, Sandbox, or Scenario Editor.** Tackle **27 original scenarios** across varied maps and climates with deadline goals (guests and park rating, park value, repaying the loan, ride income, food profit, ride counts or coaster challenges), relax in an unrestricted **Sandbox**, or craft custom maps and goals in the **Scenario Editor**.
- **Balance the books and weather the elements.** Choose entry fees or pay-per-ride, manage loans, fund research, run marketing campaigns and win park awards as weather shifts between sun, cloud, rain and storms and parks transition from day to lamp-lit night.
- **Save anywhere.** Save to in-browser slots, or export and import `.ocsave` files.

Everything runs locally in your browser: the deterministic simulation runs in a Web Worker, the world renders in **WebGL2 with 2× Retina HD sprites** (plus a Canvas2D fallback), and all art, music and sound effects are original or procedurally generated.

### Play together (4-player WebRTC co-op multiplayer)

The host can open **Multiplayer** from the title screen to start a shared sandbox, or from **Game options** in an existing park. Choose **Host game**, then **Generate invite** and send the invite code to one player at a time. Each guest opens **Multiplayer → Join game**, pastes the invite, and sends back the answer code. The host pastes that answer and selects **Connect player**. A room supports the host and up to three guests (4 players total).

Everyone can build in the same park. The host controls the clock and saves the park. Keep the host tab open while playing. If a connection ends, exchange a fresh invite and answer to rejoin. Play requires a direct WebRTC route, so some networks cannot connect.

### What's not there yet

OpenCoaster is playable and in active development. Some rating and guest-behaviour formulas are still being tuned, and cross-network TURN-only WebRTC relay coverage remains open. Open gaps are tracked in [docs/mechanics/gap-audit.md](docs/mechanics/gap-audit.md) and [docs/fidelity/](docs/fidelity/).

## Built with Nori Projects

OpenCoaster was built by AI coding agents running on [Nori](https://noriagentic.com), working as one Nori Project with people steering along the way.

- **It started as a goal.** The owner gave the project one goal: an efficient, open-source browser game in the spirit of classic coaster tycoon games, built by researching how each game mechanic works, parallelizing aggressively, and alternating between Anthropic, OpenAI and Google coding models.
- **A coordinator broke it up.** A persistent project coordinator kept the goal and shared context, split the work into mechanics research and implementation tasks, and handed each one to its own cloud subworker.
- **Many agents worked in parallel.** Subworkers ran side by side on separate branches. Mechanics research was written up with public sources in [docs/mechanics/](docs/mechanics/) before code was written against it.
- **Work was checked, not just merged.** Each change came in as a pull request with tests, and UI and art changes carried browser screenshots that were reviewed before merging. Proof captures live on the repository's `nori/pr-proofs` branch.
- **Playtests fed back into the work.** Agents played the live build through a real browser and wrote up what broke (see [docs/playtest/](docs/playtest/)). The owner played builds too and sent feedback, such as lamps that turn on after dark, queue lines that stay single file, and harder scenarios with awkward terrain, and the coordinator turned that feedback into new tasks.

The commit history, pull requests and [docs/DECISIONS.md](docs/DECISIONS.md) record how the game came together.

## Run it locally

You need Node.js 20.19+ or 22.12+ and pnpm 10 (`corepack enable` provides the pinned version).

```sh
git clone https://github.com/tilework-tech/opencoaster.git
cd opencoaster
pnpm install
pnpm dev       # Vite dev server at http://localhost:5173
```

The first `pnpm dev` or `pnpm build` generates the sprite pages from the art sources, which takes a few minutes.

Checks:

```sh
pnpm check     # lint, format, typecheck, unit tests and production build (what CI runs)
pnpm e2e:quick # desktop Playwright subset for UI changes
pnpm e2e       # full Playwright suite, desktop and Pixel 8
pnpm bench     # simulation benchmark
```

Pushes to `main` deploy to GitHub Pages at [opencoaster.noriagentic.com](https://opencoaster.noriagentic.com/) ([docs/deploy/README.md](docs/deploy/README.md)).

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first: the clean-room rules are mandatory, so never use original game assets, decompiled code or code from incompatibly licensed projects. Then see [AGENTS.md](AGENTS.md) for commands and conventions and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the simulation, worker and renderers fit together.

## License

[MIT](LICENSE). This clean-room project is not affiliated with or endorsed by the publishers of any commercial game, and contains none of their assets or code. All art and audio are original or procedurally generated.
