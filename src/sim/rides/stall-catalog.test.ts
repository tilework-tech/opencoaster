import { describe, expect, it } from 'vitest';
import { RIDE_CATALOG, RideType } from './ride-types';
import { SHOP_ITEMS, ShopItem } from './shop-items';

const STALLS = Object.values(RIDE_CATALOG).filter(
  (def) => def.category === 'stall' || def.category === 'facility',
);

describe('stall and facility catalog', () => {
  it.each([
    [RideType.HotDogStall, 'Hot Dog Stall', [ShopItem.HotDog]],
    [RideType.FriedChickenStall, 'Fried Chicken Stall', [ShopItem.FriedChicken]],
    [RideType.ToffeeAppleStall, 'Toffee Apple Stall', [ShopItem.ToffeeApple]],
    [RideType.DoughnutStall, 'Doughnut Stall', [ShopItem.Doughnut]],
    [RideType.CookieStall, 'Cookie Stall', [ShopItem.Cookie]],
    [RideType.FunnelCakeStall, 'Funnel Cake Stall', [ShopItem.FunnelCake]],
    [RideType.PretzelStall, 'Pretzel Stall', [ShopItem.Pretzel]],
    [RideType.SubSandwichStall, 'Sub Sandwich Stall', [ShopItem.SubSandwich]],
    [RideType.RoastSausageStall, 'Roast Sausage Stall', [ShopItem.RoastSausage]],
    [RideType.SeafoodStall, 'Seafood Stall', [ShopItem.FriedSquid]],
    [RideType.BeefNoodleStall, 'Beef Noodle Stall', [ShopItem.BeefNoodles]],
    [RideType.FriedRiceNoodleStall, 'Fried Rice Noodle Stall', [ShopItem.FriedRiceNoodles]],
    [RideType.WontonSoupStall, 'Wonton Soup Stall', [ShopItem.WontonSoup]],
    [RideType.MeatballSoupStall, 'Meatball Soup Stall', [ShopItem.MeatballSoup]],
    [RideType.CoffeeStall, 'Coffee Stall', [ShopItem.Coffee]],
    [RideType.HotChocolateStall, 'Hot Chocolate Stall', [ShopItem.HotChocolate]],
    [RideType.IcedTeaStall, 'Iced Tea Stall', [ShopItem.IcedTea]],
    [RideType.LemonadeStall, 'Lemonade Stall', [ShopItem.Lemonade]],
    [RideType.FruitJuiceStall, 'Fruit Juice Stall', [ShopItem.FruitJuice]],
    [RideType.SoybeanMilkStall, 'Soybean Milk Stall', [ShopItem.SoybeanMilk]],
    [RideType.SujeonggwaStall, 'Sujeonggwa Stall', [ShopItem.Sujeonggwa]],
    [RideType.SunglassesStall, 'Sunglasses Stall', [ShopItem.Sunglasses]],
    [RideType.ToyStall, 'Toy Stall', [ShopItem.CuddlyToy]],
    [RideType.TShirtStall, 'T-Shirt Stall', [ShopItem.TShirt]],
  ])('stall %i is the %s selling %j', (type, name, items) => {
    const def = RIDE_CATALOG[type];
    expect(def.name).toBe(name);
    expect(def.category).toBe('stall');
    expect(def.items).toEqual(items);
    expect(def.defaultPriceCents).toBe(SHOP_ITEMS[items[0]].defaultPriceCents);
    expect(def.serves).toBe(
      SHOP_ITEMS[items[0]].kind === 'souvenir' ? undefined : SHOP_ITEMS[items[0]].kind,
    );
  });

  it('adds First Aid and the Cash Machine as free guest facilities', () => {
    for (const [type, name, service] of [
      [RideType.FirstAid, 'First Aid', 'first-aid'],
      [RideType.CashMachine, 'Cash Machine', 'cash-machine'],
    ] as const) {
      const def = RIDE_CATALOG[type];
      expect(def.name).toBe(name);
      expect(def.category).toBe('facility');
      expect(def.service).toBe(service);
      expect(def.items).toBeUndefined();
      expect(def.defaultPriceCents).toBe(0);
    }
    expect(RIDE_CATALOG[RideType.Toilets].service).toBe('toilet');
  });

  it('gives the new stalls IDs from the W6 range', () => {
    const added = STALLS.filter((def) => def.id > 32);
    expect(added.length).toBeGreaterThan(0);
    for (const def of added) {
      expect(def.id).toBeGreaterThanOrEqual(300);
      expect(def.id).toBeLessThanOrEqual(349);
    }
  });

  it('keeps photos exclusive to ride exits and other items available from stalls', () => {
    const sold = new Set(STALLS.flatMap((def) => def.items ?? []));
    for (const def of Object.values(SHOP_ITEMS)) {
      if (def.id === ShopItem.None) continue;
      const photo = def.id === ShopItem.OnRidePhoto || def.id === ShopItem.DeluxeRidePhoto;
      expect(sold.has(def.id), def.name).toBe(!photo);
    }
  });

  it('names every stall uniquely, so each has its own sprite key', () => {
    const names = STALLS.map((def) => def.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it('makes the new stalls researchable shop inventions with a bounded research cost', () => {
    for (const def of STALLS.filter((d) => d.id >= 300)) {
      expect(def.researchCategory).toBe(5);
      expect(def.researchWorkUnits).toBeLessThanOrEqual(3_000);
    }
  });
});
