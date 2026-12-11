# Animal species and care

OpenCoaster uses habitat, diet and social traits from public zoology profiles as a starting point for its species. The tile counts, welfare rates, prices, barrier ratings, lifespans and breeding thresholds are authored gameplay values. The park calendar and the size of a litter are simplified to fit the game.

## Species

| ID | Animal | Zoology reference behind the species design |
| -- | -- | -- |
| 0 | Lion | Open plains and savanna, social prides and litters of cubs. [Smithsonian National Zoo](https://nationalzoo.si.edu/animals/lion) |
| 1 | Plains zebra | Grasslands and scrub, social groups and a single foal. [San Diego Zoo](https://animals.sandiegozoo.org/animals/zebra) |
| 2 | African savanna elephant | Matriarchal family herds in savanna and long gestation. [San Diego Zoo Wildlife Alliance](https://sandiegozoowildlifealliance.org/species/elephant) |
| 3 | Giraffe | Tree-dotted open country and shared calf nurseries. [San Diego Zoo](https://animals.sandiegozoo.org/animals/giraffe) |
| 4 | American bison | Grazing herds in open grasslands and meadows. [Yellowstone National Park](https://www.nps.gov/yell/learn/nature/bison.htm) |
| 5 | Moose | Northern woodland with willow thickets and freshwater habitat. [Alaska Department of Fish and Game](https://www.adfg.alaska.gov/index.cfm?adfg=moose.printerfriendly) |
| 6 | Brown bear | River corridors and upland terrain, with cubs born in winter dens. [Alaska Department of Fish and Game](https://www.adfg.alaska.gov/index.cfm?adfg=brownbear.main) |
| 7 | Gray wolf | Woodland, family packs and den-reared pups. [Voyageurs National Park](https://www.nps.gov/voya/learn/nature/gray-wolf.htm), [Yellowstone National Park](https://www.nps.gov/yell/learn/nature/wolf.htm) |
| 8 | Red fox | Woodland edges and open ground, with adults usually solitary apart from breeding. [Isle Royale National Park](https://www.nps.gov/isro/learn/nature/red-fox.htm) |
| 9 | Snow leopard | Cold rocky mountain habitat and mostly solitary adults. [Snow Leopard Trust](https://snowleopard.org/snow-leopard-facts/) |
| 10 | Common ostrich | Dry open country, flocks and shared nests. [San Diego Zoo](https://animals.sandiegozoo.org/animals/ostrich) |
| 11 | Adélie penguin | Antarctic waters, exposed rocky nesting areas and breeding colonies. [Australian Antarctic Program](https://www.antarctica.gov.au/about-antarctica/animals/penguins/adelie-penguin/) |

## Gameplay

Animals seek accessible food, water, shelter and enrichment inside the habitat. Space depends on how much area every resident species needs. Social welfare depends on the size of the same-species group. Animal compatibility and guests gathering along the fence also affect stress. Sustained low welfare reduces health and can lead to sickness and death. **Sick** and **Injured** badges appear in the Animal window and exhibit roster. Give zookeepers the **Check animal health** order to prioritize treatment for reachable animals during rounds.

At month boundaries, healthy and happy adults can begin a pregnancy when an eligible mate and room for young are available. Gestation continues over simulation ticks. Newborns appear near their mother, use smaller sprites and carry a **Baby** badge in the Animal and Exhibit windows. Guests prefer viewing spots with visible young. A baby in view when a watch finishes adds 25% of the base donation when the guest gives. The bonus ends at the species' maturity age. [Zoo simulation](../../src/sim/zoo/docs.md)

### Donations and education

Donation Boxes and Info Signs are path additions, placed like benches, bins and lamps from **Scenery** or from **Zoo → Donations and viewing**. Put them on an ordinary footpath (not a queue) where guests view an exhibit. A guest watching from a viewing path uses a box or sign on that tile or on a footpath joined to it. A box beside an exhibit, with the path between them, therefore earns nothing; put it on the path. The placement tooltip names the exhibits a box or sign would serve, or reads "Not next to an exhibit viewing area". An Info Sign raises the guest's education, which raises both the chance and the size of a donation. A box credits the exhibit the guest is watching. Inside a walk-through exhibit, a box on any path within two tiles also counts. Parks saved before version 63 have their standalone boxes and signs moved onto the neighbouring viewing path. [Zoo simulation](../../src/sim/zoo/docs.md)

The strongest resident can break through an exhibit's weakest edge at the monthly containment check. Stronger and taller barriers and climb protection depend on the species. Close a gate or repair or replace the breached barrier, then open the escaped animal's window and select **Recapture**. The command tranquilizes the animal, returns it to its exhibit and posts a park news update once the exhibit is secure and suitable. Use the capture destination picker if the animal's original exhibit is unavailable or unknown. [Animal actions](../../src/sim/zoo/animal-actions.ts)
