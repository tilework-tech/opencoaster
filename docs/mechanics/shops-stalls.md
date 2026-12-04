# Shops and stalls: items, prices and purchases

What each stall sells, what the items cost and are worth, when guests buy, what a purchase does to the guest, and what the stall window shows. This implements gap #10 in [gap-audit.md](gap-audit.md). OpenRCT2 is used as a **behaviour reference only**: the numbers below were read from its published item table and purchase routine and re-expressed here; no code was copied. Where OpenCoaster differs from that behaviour, the difference is listed under [Deviations and assumptions](#deviations-and-assumptions).

Sources:

- Item table (cost, base/hot/cold value, default price, consumption time, discarded container): [`ShopItem.cpp`](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/ride/ShopItem.cpp), `rct2: 0x00982164` and `0x00982358`.
- Purchase decision: [`Guest.cpp`](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/entity/Guest.cpp), `GuestDecideAndBuyItem` (`rct2: 0x0069AF1E`).
- Eating and drinking: `Guest::updateConsumptionMotives` (`rct2: 0x0068FA89`); dropping empty containers: `Guest::updateWalking` (`rct2: 0x0069030A`); balloon release: `Guest::updateAnimationGroup` (`rct2: 0x0069B8CC`).
- Hot and cold thresholds: [`ClimateObject.cpp`](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/object/ClimateObject.cpp) (`warmItemTempThreshold` 21, `coldItemTempThreshold` 11).
- Player-facing description: [OpenRCT2 shops and stalls](https://docs.openrct2.io/en/latest/playing/shops_and_stalls/index.html), [RCT2 manual](https://rct2.rctspace.com/rct2_manual.pdf).

## Items

All money is integer cents. "Value" is what a guest thinks the item is worth; the price a guest tolerates is measured from it. Code: [shop-items.ts](../../src/sim/rides/shop-items.ts), tests in [shop-items.test.ts](../../src/sim/rides/shop-items.test.ts).

| Item       | Kind     | Stock cost | Value (mild) | Value (warm, 21 C and up) | Value (cold, 11 C and down) | Start price | Eating time | Leaves        |
| ---------- | -------- | ---------: | -----------: | ------------------------: | --------------------------: | ----------: | ----------: | ------------- |
| Balloon    | souvenir |      $0.30 |        $1.40 |                     $1.40 |                       $1.40 |       $0.90 |           - | -             |
| Park Map   | souvenir |      $0.10 |        $0.70 |                     $0.70 |                       $0.80 |       $0.60 |           - | -             |
| Umbrella   | souvenir |      $2.00 |        $3.50 |                     $2.50 |                       $5.00 |       $2.50 |           - | -             |
| Drink      | drink    |      $0.30 |        $1.20 |                     $2.00 |                       $1.00 |       $1.20 |         100 | drink cup     |
| Burger     | food     |      $0.50 |        $1.90 |                     $1.90 |                       $2.20 |       $1.50 |         150 | burger box    |
| Chips      | food     |      $0.40 |        $1.60 |                     $1.60 |                       $1.80 |       $1.50 |         120 | fries box     |
| Ice Cream  | food     |      $0.40 |        $1.00 |                     $1.50 |                       $0.60 |       $0.90 |          60 | cone          |
| Candyfloss | food     |      $0.30 |        $0.90 |                     $0.90 |                       $0.60 |       $0.80 |          50 | stick         |
| Pizza      | food     |      $0.60 |        $2.10 |                     $2.10 |                       $2.50 |       $1.60 |         150 | pizza box     |
| Popcorn    | food     |      $0.50 |        $1.30 |                     $1.30 |                       $1.10 |       $1.20 |          75 | popcorn box   |
| Hat        | souvenir |      $0.90 |        $2.70 |                     $3.20 |                       $2.40 |       $1.50 |           - | -             |
| T-Shirt    | souvenir |      $2.00 |        $3.70 |                     $3.70 |                       $3.70 |       $3.00 |           - | -             |
| Cuddly Toy | souvenir | $1.50 | $3.00 | $3.00 | $3.00 | $2.50 | - | - |
| Hot Dog | food | $0.50 | $1.70 | $1.70 | $2.00 | $1.00 | 133 | wrapper |
| Fried Squid | food | $1.10 | $2.20 | $2.00 | $1.80 | $1.50 | 110 | stick |
| Toffee Apple | food | $0.40 | $1.00 | $1.00 | $1.00 | $0.70 | 50 | stick |
| Doughnut | food | $0.40 | $0.80 | $0.70 | $1.00 | $0.70 | 80 | wrapper |
| Coffee | drink | $0.30 | $1.10 | $1.50 | $2.00 | $1.20 | 90 | drink cup |
| Fried Chicken | food | $0.50 | $1.90 | $1.90 | $2.20 | $1.50 | 170 | burger box |
| Lemonade | drink | $0.40 | $1.10 | $2.10 | $1.00 | $1.20 | 115 | drink cup |
| Pretzel | food | $0.50 | $1.10 | $1.10 | $1.10 | $1.10 | 70 | wrapper |
| Hot Chocolate | drink | $0.40 | $1.30 | $1.30 | $2.00 | $1.20 | 85 | drink cup |
| Iced Tea | drink | $0.30 | $1.00 | $2.00 | $1.00 | $1.10 | 95 | can |
| Funnel Cake | food | $0.50 | $1.30 | $1.10 | $1.40 | $1.20 | 90 | wrapper |
| Sunglasses | souvenir | $0.80 | $1.50 | $2.00 | $1.20 | $1.50 | - | - |
| Beef Noodles | food | $0.70 | $1.70 | $1.70 | $2.00 | $1.50 | 130 | bowl |
| Fried Rice Noodles | food | $0.60 | $1.70 | $1.70 | $2.00 | $1.50 | 120 | bowl |
| Wonton Soup | food | $0.40 | $1.30 | $1.30 | $1.50 | $1.50 | 100 | bowl |
| Meatball Soup | food | $0.50 | $1.40 | $1.40 | $1.60 | $1.50 | 110 | bowl |
| Fruit Juice | drink | $0.40 | $1.10 | $1.90 | $1.10 | $1.20 | 110 | carton |
| Soybean Milk | drink | $0.40 | $1.00 | $1.40 | $1.00 | $1.20 | 90 | carton |
| Sujeonggwa | drink | $0.30 | $1.10 | $1.40 | $1.10 | $1.20 | 100 | drink cup |
| Sub Sandwich | food | $0.50 | $1.90 | $1.90 | $1.70 | $1.50 | 130 | wrapper |
| Cookie | food | $0.40 | $0.80 | $0.80 | $0.80 | $0.70 | 75 | wrapper |
| Roast Sausage | food | $0.50 | $1.60 | $1.60 | $2.00 | $1.50 | 115 | wrapper |

Item IDs 13 to 35 follow the original table's items in the W6 range. OpenCoaster assigns packaging by product. Products with similar packaging share a litter sprite, such as noodle and soup bowls. The W2 range contains the [ride exit photos](#on-ride-photos).

## What each stall sells

A stall sells up to two items; the first is priced by the ride price, the second by a second price. Ride types in [ride-types.ts](../../src/sim/rides/ride-types.ts).

| Stall (type id)          | First item | Second item |
| ------------------------ | ---------- | ----------- |
| Food Stall (5)           | Burger     | -           |
| Drink Stall (6)          | Drink      | -           |
| Information Kiosk (7)    | Park Map   | Umbrella    |
| Burger Stall (24)        | Burger     | -           |
| Chips Stall (25)         | Chips      | -           |
| Ice Cream Stall (26)     | Ice Cream  | -           |
| Candyfloss Stall (27)    | Candyfloss | -           |
| Balloon Stall (28)       | Balloon    | -           |
| Pizza Stall (29)         | Pizza      | -           |
| Popcorn Stall (30)       | Popcorn    | -           |
| Hat Stall (31)           | Hat        | -           |
| Souvenir Stall (32)      | T-Shirt    | -           |
| First Aid (300) | - (facility) | - |
| Cash Machine (301) | - (facility) | - |
| Hot Dog Stall (302) | Hot Dog | - |
| Fried Chicken Stall (303) | Fried Chicken | - |
| Toffee Apple Stall (304) | Toffee Apple | - |
| Doughnut Stall (305) | Doughnut | - |
| Cookie Stall (306) | Cookie | - |
| Funnel Cake Stall (307) | Funnel Cake | - |
| Pretzel Stall (308) | Pretzel | - |
| Sub Sandwich Stall (309) | Sub Sandwich | - |
| Roast Sausage Stall (310) | Roast Sausage | - |
| Seafood Stall (311) | Fried Squid | - |
| Beef Noodle Stall (312) | Beef Noodles | - |
| Fried Rice Noodle Stall (313) | Fried Rice Noodles | - |
| Wonton Soup Stall (314) | Wonton Soup | - |
| Meatball Soup Stall (315) | Meatball Soup | - |
| Coffee Stall (316) | Coffee | - |
| Hot Chocolate Stall (317) | Hot Chocolate | - |
| Iced Tea Stall (318) | Iced Tea | - |
| Lemonade Stall (319) | Lemonade | - |
| Fruit Juice Stall (320) | Fruit Juice | - |
| Soybean Milk Stall (321) | Soybean Milk | - |
| Sujeonggwa Stall (322) | Sujeonggwa | - |
| Sunglasses Stall (323) | Sunglasses | - |
| Toy Stall (324) | Cuddly Toy | - |
| T-Shirt Stall (325) | T-Shirt | - |

The Food Stall is the starter's generic food stall and sells burgers. Toilets sell no items and keep their per-use fee. Chips, ice cream, candyfloss and balloon stalls are available from the start of every scenario; pizza, popcorn, hat and souvenir stalls are research inventions (shop category) after the burger stall. Build costs and the $3.10 fortnightly running cost for the new stalls are OpenCoaster choices; the source gives running cost only for the original food, drink and toilet types. The stalls and facilities numbered 300 and up are shop-category research inventions in every scenario, appended after the existing invention list, and all available from the start of the open sandbox; their build costs ($200 to $300) and research costs (180 + 45 per research order unit) are OpenCoaster choices.

## First Aid and the Cash Machine

Sources: [`Guest.cpp`](https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/entity/Guest.cpp): the very-sick thought and head-for-First-Aid at nausea 200, the First Aid nausea gate (128) and recovery (`rct2: 0x0068FA89` area), the running-out-of-cash thought (cash $9 or less, happiness 105 or more, energy 70 or more), `PeepShouldUseCashMachine` (`rct2: 0x0069AEB7`) and the $50 withdrawal in `Guest::updateBuying` (`rct2: 0x006912A3`).

- **First Aid.** A guest with nausea 200 or more heads for the nearest First Aid after toilets. On finishing, nausea drops to 0 and happiness and its target rise by 30. Its price starts at nothing.
- **Cash Machine.** A guest with less than $9, happiness 105 or more and energy 80 or more who passes `rand(0..127) + 115 <= happiness` heads for the nearest Cash Machine after First Aid, and withdraws $50 there if they still hold $20 or less and have energy 80 or more. The source makes the roll and the energy-80 check at the machine and seeks at energy 70; OpenCoaster makes them before setting off, so no guest walks to a machine it will not use and keeps coming back. The roll is a stable hash of the guest and a 2,048-tick period, like the souvenir roll, so it does not advance the shared random stream. The withdrawal is not park income and its price starts at nothing. A guest short of money still may leave the park first through the usual leave check (cash under $5).

## When a guest buys

The checks follow `GuestDecideAndBuyItem`, in this order. Any failure means no sale.

1. **Already has it.** A guest can carry one of each souvenir, plus an umbrella and a map. Releasing a balloon allows another purchase. A guest can buy another food or drink after finishing the current item and discarding its packaging.
2. **Nausea.** At nausea 145 or more a guest refuses food and drink.
3. **Rain.** In rain or storm nobody buys balloons, ice cream, candyfloss or sunglasses.
4. **Cold.** Below 12 C nobody buys ice cream or sunglasses.
5. **Hunger and thirst.** Food is bought only at hunger 75 or less, drink at thirst 75 or less (255 is full). Guests head for food or drink at that same threshold.
6. **Souvenir mood.** A souvenir (not a map, and not an umbrella in the rain) needs the guest to have taken at least 3 rides and `rand(0..127) + 115 <= happiness`.
7. **Cash.** The price must not exceed the guest's cash.
8. **Value.** With `value` the hot, mild or cold value for today's temperature: if the price is above the value, the excess (in tenths of a dollar) is halved for happiness 128 or more and halved again for 180 or more, and the guest refuses when it exceeds a draw of 0 to 7. An umbrella in the rain skips this check, as does a map for a lost guest.

A sale at or below value lifts happiness and its target by four per tenth of a dollar saved, counting at least eight tenths: `4 * max(8, floor((value - price) / 10))`, so 32 at least. A voucher skips checks 6 to 8 and the happiness lift. The flat happiness bump every shop sale used to give is gone for items: only a sale at or below value lifts the mood, as in the source. Toilets keep it.

A guest also checks the souvenir mood roll when choosing a souvenir stall, so a guest who would be refused on arrival does not walk there.

Guests look for toilets, First Aid, a cash machine, an umbrella in the rain, and food or drink at the hunger or thirst threshold, in that order. They can also stop at a bench, consider a souvenir stall, or choose a ride or exhibit. A guest with three rides behind them considers a souvenir stall at about one in 64 steps (an OpenCoaster choice; RCT2 guests decide as they pass an entrance). Only lost guests buy maps.

## What a purchase does

- **Money.** Food and drink post to `FoodDrinkSales` with the stock cost to `FoodDrinkStock`; souvenirs, maps and umbrellas post to `ShopSales` with the cost to `ShopStock`.
- **Eating and drinking.** Guests leave the stall carrying the product. They eat and drink while walking or resting, and pause while queuing, riding, or using a facility. Each 3 ticks of consumption grants one step of relief, with a final step for any time left over. A food step raises hunger satisfaction by 7 and toilet need by 2, and reduces thirst satisfaction by 3. A drink step raises thirst satisfaction by 7. Each need stays within 0–255. A burger takes 150 ticks and supplies 50 steps of relief. [Shop-item catalog](../../src/sim/rides/shop-items.ts)
- **Litter.** Guests discard packaging when they finish a product on an ordinary path inside the park. They use a working bin with space on their tile or one connected path tile away. Packaging goes into the side with the most room. Full or broken bins, blocked edges, and separate path layers can leave the guest without an accessible bin. The packaging then falls onto the guest's path. If the guest finishes away from an eligible path, they carry it until they reach one. Handymen sweep containers, and accumulated litter can trigger guest complaints and lower the park rating. [Original game manual, Cleaning Up](https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/285310/manuals/rollercoaster_tycoon.pdf?t=1733161367#page=15)
- **Carried items.** The guest window’s Carrying tab lists the food or drink until the guest finishes it, alongside souvenirs. Balloons, hats, and umbrellas in use also appear on the guest sprite.
- **Stall statistics.** Each stall counts sales and takings per item; profit is takings less stock cost times items sold.

## On-ride photos

Coaster riders can buy an exit photo after their train passes a camera and returns to unload. A shuttle that turns back before reaching the camera offers no photo. The guest can buy a standard On-Ride Photo (item 40) or a Deluxe On-Ride Photo (item 41) at its fixed catalog price. Guests can keep one photo of either kind. Happiness, cash, and a stable guest, ride, and trip roll determine who buys. Guests who qualify for deluxe can buy standard if they have enough cash for it.

The price posts to Shop Sales and the coaster's lifetime takings. The stock cost posts to Shop Stock. The guest window shows the photo and a happy thought. Photos are sold independently of park admission and ride ticket policy. The photo prices and demand rules are OpenCoaster tuning. [Photo purchase rules](../../src/sim/guests/shopping.ts) · [Efteling park regulations on exit photo sales](https://www.efteling.com/en/-/media/files/conditions/28-02-2025/20250228-parkreglement-en.pdf#page=2)

## The stall window

The ride window's financial tab lists each item the stall sells with its own price control (the second price for a kiosk's umbrella), what guests think it is worth today (so the player sees the hot or cold value), items sold, sales and profit. Code: [stall-items.ts](../../src/ui/windows/stall-items.ts), tests in [stall-items.test.ts](../../src/ui/windows/stall-items.test.ts).

## Deviations and assumptions

- One tile of bin reach and the packaging assignments are OpenCoaster choices.
- First Aid cures at the end of a fixed 200-tick visit rather than keeping the guest until nausea falls to 35.
- Sunglasses and cuddly toys are carried and listed in the guest window but not drawn on the guest.
- Balloon releases are triggered by a happy guest reaching the gate on the way out or an occasional stable guest-ID-and-tick roll after a delighted guest completes a ride. The sprite drifts above the launch point and then expires. The [release triggers](../../src/sim/guests/guest-system.ts) are OpenCoaster design choices. Balloons, hats and umbrellas each use one colour (RCT2 uses the stall’s colour scheme). T-shirts appear in the guest window’s carrying list.
- The souvenir urge (one in 64 steps once a guest has taken three rides) and the umbrella-only-in-rain rule are OpenCoaster choices.
- Hot, mild and cold values use the climate object's default thresholds (21 and 11); per-climate thresholds are not read.
- Stall popularity and satisfaction updates in the source are not modelled.
- New stall build costs, the guest-generation bonus (15, as for the existing food and drink stalls) and running costs are OpenCoaster values.
