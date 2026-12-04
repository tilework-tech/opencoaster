/**
 * What stalls sell. Costs, values and starting prices follow the RCT2 shop-item table (see
 * docs/mechanics/economy.md); all money is integer cents.
 */
export const enum ShopItem {
  None = 0,
  Balloon = 1,
  Map = 2,
  Umbrella = 3,
  Drink = 4,
  Burger = 5,
  Chips = 6,
  IceCream = 7,
  Candyfloss = 8,
  Pizza = 9,
  Popcorn = 10,
  Hat = 11,
  TShirt = 12,

  CuddlyToy = 13,
  HotDog = 14,
  FriedSquid = 15,
  ToffeeApple = 16,
  Doughnut = 17,
  Coffee = 18,
  FriedChicken = 19,
  Lemonade = 20,
  Pretzel = 21,
  HotChocolate = 22,
  IcedTea = 23,
  FunnelCake = 24,
  Sunglasses = 25,
  BeefNoodles = 26,
  FriedRiceNoodles = 27,
  WontonSoup = 28,
  MeatballSoup = 29,
  FruitJuice = 30,
  SoybeanMilk = 31,
  Sujeonggwa = 32,
  SubSandwich = 33,
  Cookie = 34,
  RoastSausage = 35,

  // W6 stalls and guest items (36–39 free).

  OnRidePhoto = 40,
  DeluxeRidePhoto = 41,
}

export type ShopItemKind = 'food' | 'drink' | 'souvenir';

/** What a guest leaves behind after finishing an item. */
export const enum Container {
  None = 0,
  Rubbish = 1,
  Can = 2,
  BurgerBox = 3,
  DrinkCup = 4,
  FriesBox = 5,
  IceCreamCone = 6,
  Stick = 7,
  PizzaBox = 8,
  PopcornBox = 9,
  Wrapper = 10,
  Bowl = 11,
  Carton = 12,
}

export interface ShopItemDef {
  id: ShopItem;
  name: string;
  kind: ShopItemKind;
  /** Stock cost charged for every sale. */
  costCents: number;
  /** What guests think the item is worth in mild weather, when it is warm, and when it is cold. */
  baseValueCents: number;
  hotValueCents: number;
  coldValueCents: number;
  defaultPriceCents: number;
  /** Ticks a guest takes to finish the item; zero for souvenirs. */
  consumeTicks: number;
  container: Container;
  /** Nobody buys the item in rain or a storm. */
  notInRain?: boolean;
  /** Nobody buys the item below this temperature (degrees Celsius). */
  minTemperature?: number;
}

/** Weather limits on when an item sells. */
interface ItemWeather {
  notInRain?: boolean;
  minTemperature?: number;
}

/** Guests value items at their hot value from this temperature (degrees Celsius) up, cold value from the lower bound down. */
export const WARM_ITEM_TEMPERATURE = 21;
export const COLD_ITEM_TEMPERATURE = 11;
/** Ice cream and sunglasses are never bought below this temperature. */
export const ICE_CREAM_MIN_TEMPERATURE = 12;

function item(
  id: ShopItem,
  name: string,
  kind: ShopItemKind,
  costCents: number,
  baseValueCents: number,
  hotValueCents: number,
  coldValueCents: number,
  defaultPriceCents: number,
  consumeTicks = 0,
  container = Container.None,
  weather: ItemWeather = {},
): ShopItemDef {
  return {
    ...weather,
    id,
    name,
    kind,
    costCents,
    baseValueCents,
    hotValueCents,
    coldValueCents,
    defaultPriceCents,
    consumeTicks,
    container,
  };
}

const SUMMER_ONLY: ItemWeather = { notInRain: true, minTemperature: ICE_CREAM_MIN_TEMPERATURE };
const DRY_ONLY: ItemWeather = { notInRain: true };

/** Food served with a wrapper unless it comes in other packaging. */
function food(
  id: ShopItem,
  name: string,
  values: readonly [cost: number, base: number, hot: number, cold: number, price: number],
  consumeTicks: number,
  container = Container.Wrapper,
): ShopItemDef {
  return item(id, name, 'food', ...values, consumeTicks, container);
}

/** A drink served in a cup unless it comes in other packaging. */
function drink(
  id: ShopItem,
  name: string,
  values: readonly [cost: number, base: number, hot: number, cold: number, price: number],
  consumeTicks: number,
  container = Container.DrinkCup,
): ShopItemDef {
  return item(id, name, 'drink', ...values, consumeTicks, container);
}

export const SHOP_ITEMS: Readonly<Record<ShopItem, ShopItemDef>> = {
  [ShopItem.None]: item(ShopItem.None, 'Nothing', 'souvenir', 0, 0, 0, 0, 0),
  [ShopItem.Balloon]: item(
    ShopItem.Balloon,
    'Balloon',
    'souvenir',
    30,
    140,
    140,
    140,
    90,
    0,
    Container.None,
    DRY_ONLY,
  ),
  [ShopItem.Map]: item(ShopItem.Map, 'Park Map', 'souvenir', 10, 70, 70, 80, 60),
  [ShopItem.Umbrella]: item(ShopItem.Umbrella, 'Umbrella', 'souvenir', 200, 350, 250, 500, 250),
  [ShopItem.Drink]: item(
    ShopItem.Drink,
    'Drink',
    'drink',
    30,
    120,
    200,
    100,
    120,
    100,
    Container.DrinkCup,
  ),
  [ShopItem.Burger]: item(
    ShopItem.Burger,
    'Burger',
    'food',
    50,
    190,
    190,
    220,
    150,
    150,
    Container.BurgerBox,
  ),
  [ShopItem.Chips]: item(
    ShopItem.Chips,
    'Chips',
    'food',
    40,
    160,
    160,
    180,
    150,
    120,
    Container.FriesBox,
  ),
  [ShopItem.IceCream]: item(
    ShopItem.IceCream,
    'Ice Cream',
    'food',
    40,
    100,
    150,
    60,
    90,
    60,
    Container.IceCreamCone,
    SUMMER_ONLY,
  ),
  [ShopItem.Candyfloss]: item(
    ShopItem.Candyfloss,
    'Candyfloss',
    'food',
    30,
    90,
    90,
    60,
    80,
    50,
    Container.Stick,
    DRY_ONLY,
  ),
  [ShopItem.Pizza]: item(
    ShopItem.Pizza,
    'Pizza',
    'food',
    60,
    210,
    210,
    250,
    160,
    150,
    Container.PizzaBox,
  ),
  [ShopItem.Popcorn]: item(
    ShopItem.Popcorn,
    'Popcorn',
    'food',
    50,
    130,
    130,
    110,
    120,
    75,
    Container.PopcornBox,
  ),
  [ShopItem.Hat]: item(ShopItem.Hat, 'Hat', 'souvenir', 90, 270, 320, 240, 150),
  [ShopItem.TShirt]: item(ShopItem.TShirt, 'T-Shirt', 'souvenir', 200, 370, 370, 370, 300),
  [ShopItem.CuddlyToy]: item(ShopItem.CuddlyToy, 'Cuddly Toy', 'souvenir', 150, 300, 300, 300, 250),
  [ShopItem.HotDog]: food(ShopItem.HotDog, 'Hot Dog', [50, 170, 170, 200, 100], 133),
  [ShopItem.FriedSquid]: food(
    ShopItem.FriedSquid,
    'Fried Squid',
    [110, 220, 200, 180, 150],
    110,
    Container.Stick,
  ),
  [ShopItem.ToffeeApple]: food(
    ShopItem.ToffeeApple,
    'Toffee Apple',
    [40, 100, 100, 100, 70],
    50,
    Container.Stick,
  ),
  [ShopItem.Doughnut]: food(ShopItem.Doughnut, 'Doughnut', [40, 80, 70, 100, 70], 80),
  [ShopItem.Coffee]: drink(ShopItem.Coffee, 'Coffee', [30, 110, 150, 200, 120], 90),
  [ShopItem.FriedChicken]: food(
    ShopItem.FriedChicken,
    'Fried Chicken',
    [50, 190, 190, 220, 150],
    170,
    Container.BurgerBox,
  ),
  [ShopItem.Lemonade]: drink(ShopItem.Lemonade, 'Lemonade', [40, 110, 210, 100, 120], 115),
  [ShopItem.Pretzel]: food(ShopItem.Pretzel, 'Pretzel', [50, 110, 110, 110, 110], 70),
  [ShopItem.HotChocolate]: drink(
    ShopItem.HotChocolate,
    'Hot Chocolate',
    [40, 130, 130, 200, 120],
    85,
  ),
  [ShopItem.IcedTea]: drink(
    ShopItem.IcedTea,
    'Iced Tea',
    [30, 100, 200, 100, 110],
    95,
    Container.Can,
  ),
  [ShopItem.FunnelCake]: food(ShopItem.FunnelCake, 'Funnel Cake', [50, 130, 110, 140, 120], 90),
  [ShopItem.Sunglasses]: item(
    ShopItem.Sunglasses,
    'Sunglasses',
    'souvenir',
    80,
    150,
    200,
    120,
    150,
    0,
    Container.None,
    SUMMER_ONLY,
  ),
  [ShopItem.BeefNoodles]: food(
    ShopItem.BeefNoodles,
    'Beef Noodles',
    [70, 170, 170, 200, 150],
    130,
    Container.Bowl,
  ),
  [ShopItem.FriedRiceNoodles]: food(
    ShopItem.FriedRiceNoodles,
    'Fried Rice Noodles',
    [60, 170, 170, 200, 150],
    120,
    Container.Bowl,
  ),
  [ShopItem.WontonSoup]: food(
    ShopItem.WontonSoup,
    'Wonton Soup',
    [40, 130, 130, 150, 150],
    100,
    Container.Bowl,
  ),
  [ShopItem.MeatballSoup]: food(
    ShopItem.MeatballSoup,
    'Meatball Soup',
    [50, 140, 140, 160, 150],
    110,
    Container.Bowl,
  ),
  [ShopItem.FruitJuice]: drink(
    ShopItem.FruitJuice,
    'Fruit Juice',
    [40, 110, 190, 110, 120],
    110,
    Container.Carton,
  ),
  [ShopItem.SoybeanMilk]: drink(
    ShopItem.SoybeanMilk,
    'Soybean Milk',
    [40, 100, 140, 100, 120],
    90,
    Container.Carton,
  ),
  [ShopItem.Sujeonggwa]: drink(ShopItem.Sujeonggwa, 'Sujeonggwa', [30, 110, 140, 110, 120], 100),
  [ShopItem.SubSandwich]: food(ShopItem.SubSandwich, 'Sub Sandwich', [50, 190, 190, 170, 150], 130),
  [ShopItem.Cookie]: food(ShopItem.Cookie, 'Cookie', [40, 80, 80, 80, 70], 75),
  [ShopItem.RoastSausage]: food(
    ShopItem.RoastSausage,
    'Roast Sausage',
    [50, 160, 160, 200, 150],
    115,
  ),
  [ShopItem.OnRidePhoto]: item(
    ShopItem.OnRidePhoto,
    'On-Ride Photo',
    'souvenir',
    60,
    180,
    180,
    180,
    180,
  ),
  [ShopItem.DeluxeRidePhoto]: item(
    ShopItem.DeluxeRidePhoto,
    'Deluxe On-Ride Photo',
    'souvenir',
    110,
    300,
    300,
    300,
    300,
  ),
};

export function shopItemDef(id: ShopItem): ShopItemDef {
  return SHOP_ITEMS[id];
}

export function itemValueAtTemperature(id: ShopItem, temperature: number): number {
  const def = shopItemDef(id);
  if (temperature >= WARM_ITEM_TEMPERATURE) return def.hotValueCents;
  if (temperature <= COLD_ITEM_TEMPERATURE) return def.coldValueCents;
  return def.baseValueCents;
}

/** Ticks of eating that pass in one consumption step, and what each step does to a guest. */
export const CONSUME_STEP_TICKS = 3;

export interface ConsumptionRelief {
  hunger: number;
  thirst: number;
  toilet: number;
}

export const RELIEF_PER_STEP: Readonly<Record<ShopItemKind, ConsumptionRelief>> = {
  food: { hunger: 7, thirst: -3, toilet: 2 },
  drink: { hunger: 0, thirst: 7, toilet: 0 },
  souvenir: { hunger: 0, thirst: 0, toilet: 0 },
};

function reliefFor(id: ShopItem): ConsumptionRelief {
  const def = shopItemDef(id);
  const steps = Math.ceil(def.consumeTicks / CONSUME_STEP_TICKS);
  const { hunger, thirst, toilet } = RELIEF_PER_STEP[def.kind];
  return { hunger: steps * hunger, thirst: steps * thirst, toilet: steps * toilet };
}

const RELIEF: Readonly<Record<ShopItem, ConsumptionRelief>> = Object.fromEntries(
  (Object.values(SHOP_ITEMS) as ShopItemDef[]).map((def) => [def.id, reliefFor(def.id)]),
) as Record<ShopItem, ConsumptionRelief>;

/** Total change to hunger, thirst and toilet needs from finishing the item, before capping at 0..255. */
export function consumptionRelief(id: ShopItem): ConsumptionRelief {
  return RELIEF[id];
}
