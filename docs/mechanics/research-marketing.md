# Research and Marketing

This note records OpenCoaster’s research and marketing mechanics. The RCT2 manual describes research funding, category focus, and marketing campaigns as player controls. [RCT2 manual](https://rct2.rctspace.com/rct2_manual.pdf)

## Research and Development

RCT2 research covers Transport Rides, Gentle Rides, Roller Coasters, Thrill Rides, Water Rides, Shops & Stalls, and Scenery & Themeing. The player chooses None, Minimum, Normal, or Maximum funding and selects the categories to prioritize. The monthly research costs are $0, $100, $200, and $400 respectively; the simulation pays these as four equal weekly charges, matching the game's four-week finance cadence. [Research funding reference](https://rct.fandom.com/wiki/Financial_Summary)

Each scenario supplies its own ordered invention list. The next invention is the first undiscovered item in that order whose category is selected. Funding adds work at the existing project rates; when an item finishes, the game unlocks it and carries excess work to the next eligible invention. The Research window shows the next item, progress, and the phase labels “Initial research,” “Designing,” and “Completing design.” The phase labels follow RCT2's staged development presentation; OpenCoaster divides its continuous work total into thirds for display and does not claim that those exact stage boundaries match the original game's internal thresholds. Category selection is the player-facing priority control; the scenario list supplies the order within selected categories.

Newly unlocked rides produce the RCT2-style “New ride/attraction now available” news item. The first snapshot seeds already available items without announcements, preserving the starter scenario's starting ride set from PR #162. The game's strings also establish the category labels and new-ride message wording. [RCT2 game string inventory](https://github-wiki-see.page/m/openrct2/openrct2/wiki/Strings-used-in-the-game)

OpenCoaster treats each researchable scenery theme as one invention. When it completes, every piece in the theme becomes available and a park news item names the theme. A scenario opts into a lock by including that theme in its invention list. Starter Park includes Starling Aerodrome and Moonseed Station. Existing parks keep the invention list from their saves. [Scenery research implementation](../../src/sim/research/docs.md)

## Marketing

Open Marketing from Finances or the Park window. Select a duration of one to six weeks and a target when the campaign calls for one. Different offers can run together, with one active campaign per offer. The countdown badges show the weeks remaining, and each charge is due after a full week of the campaign. The weekly prices and effects are shown below.

| Campaign | Weekly cost | Guest effect |
| --- | ---: | --- |
| Free park-entry vouchers | $50 | Attracts arrivals who enter without paying the gate fee. |
| Park advertising | $350 | Raises park-wide guest arrivals without issuing a voucher. |
| Free ride vouchers | $50 | Attracts arrivals toward the selected ride and gives them a free-ride voucher for it. |
| Half-price park-entry vouchers | $50 | Attracts arrivals who pay half the gate fee. |
| Free food or drink vouchers | $50 | Attracts arrivals carrying a voucher for the selected food or drink stall. |
| Selected-ride advertising | $200 | Raises arrivals and sends them toward the selected ride without a voucher. |
| Half-price ride vouchers | $50 | Attracts arrivals who can pay half the ticket price once at the selected ride. |
| Zoo Wildlife Ad Campaign | $200 | Attracts guests according to the appeal of viewable exhibits and directs them to reachable viewing paths when possible. |

The manual describes the original six offers and their durations. OpenCoaster uses the OpenRCT2 reference prices and recruitment weights for those offers, with the weights interpreted as chances out of 65,536 per tick. Half-price ride vouchers and wildlife advertising use OpenCoaster’s own prices and recruitment weights. [Manual, Research and Marketing](https://rct2.rctspace.com/rct2_manual.pdf#page=26) · [OpenRCT2 marketing reference](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/management/Marketing.cpp)

Campaign recruitment and the recruited guest’s initial profile are deterministic functions of the park seed, tick, and offer. Natural arrivals keep using the park’s shared random stream. Entry vouchers adjust the gate fee. Targeted vouchers stay with the guest until redeemed at the named attraction or discarded after its demolition. A wildlife campaign recruits guests while the park has appeal from viewable exhibits. [Campaign eligibility and rates](../../src/sim/economy/guest-generation.ts) · [Guest arrivals](../../src/sim/guests/docs.md)

## Sources and limits

- [RCT2 manual PDF](https://rct2.rctspace.com/rct2_manual.pdf), pages 50–51: campaign choices, week duration, guest-attraction purpose, research funding levels, and category focus.
- [RCT2 finance reference](https://rct.fandom.com/wiki/Financial_Summary): monthly research costs and their four weekly-quarter charges.
- [OpenRCT2 Research reference](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/management/Research.cpp) and [Marketing reference](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/management/Marketing.cpp): public behavior references, not proof that every detail matches vanilla RCT2.
- [RCT2 string inventory](https://github-wiki-see.page/m/openrct2/openrct2/wiki/Strings-used-in-the-game): category names and new-ride news text.
- The manual’s marketing screenshot has inconsistent prices across reproductions. The table above gives the prices players see in OpenCoaster. [Campaign catalog](../../src/sim/economy/marketing.ts)
