/**
 * Atlas page categories. Each category packs into its own pages so the runtime can load the
 * pages of a lazy category only when something of that kind is first drawn or offered.
 */
export interface AtlasCategoryRule {
  /** Page group name, or the prefix of `<category>-<subdirectory>` when `perFirstSegment` is set. */
  category: string;
  /** Sprite key prefixes (including the trailing slash) that belong to the category. */
  prefixes: readonly string[];
  /** Lazy pages load the first time one of their sprites is wanted; eager pages load at start. */
  lazy: boolean;
  /** Group by the first segment after the prefix (for example one per coaster family). */
  perFirstSegment?: boolean;
}

const SCENERY_THEMES = [
  'amber',
  'cinderworks',
  'copper',
  'dune',
  'fern',
  'glasshouse',
  'juniper',
  'moonseed',
  'moss',
  'orchard',
  'saltwind',
  'starling',
  'sundial',
  'tideglass',
  'winter',
] as const;

/** First matching rule wins. Sprites matching no rule belong to the eager `world` category. */
export const ATLAS_CATEGORIES: readonly AtlasCategoryRule[] = [
  { category: 'animals', prefixes: ['animals/'], lazy: true },
  {
    category: 'zoo-walls',
    prefixes: ['scenery/barrier-', 'scenery/keeper-gate-', 'scenery/broken-barrier/'],
    lazy: true,
  },
  ...SCENERY_THEMES.map((theme) => ({
    category: `scenery-${theme}`,
    prefixes: [`scenery/${theme}-`],
    lazy: true,
  })),
  { category: 'people', prefixes: ['people/', 'guests/', 'staff/'], lazy: false },
  { category: 'stations', prefixes: ['rides/stations/'], lazy: true, perFirstSegment: true },
  {
    category: 'flat-rides-swinging-ship-preview',
    prefixes: ['rides/flat/swinging-ship/preview/'],
    lazy: true,
    perFirstSegment: true,
  },
  {
    category: 'flat-rides-swinging-ship',
    prefixes: ['rides/flat/swinging-ship/'],
    lazy: true,
    perFirstSegment: true,
  },
  { category: 'flat-rides', prefixes: ['rides/flat/'], lazy: true, perFirstSegment: true },
  { category: 'transport', prefixes: ['transport/', 'rides/transport/'], lazy: true },
  { category: 'stalls', prefixes: ['stalls/', 'facilities/'], lazy: true },
  { category: 'coaster', prefixes: ['rides/coaster/'], lazy: true, perFirstSegment: true },
  { category: 'water', prefixes: ['rides/water/'], lazy: true, perFirstSegment: true },
  { category: 'track', prefixes: ['track/'], lazy: true, perFirstSegment: true },
  { category: 'vehicles', prefixes: ['vehicles/'], lazy: true },
];

export const DEFAULT_ATLAS_CATEGORY = 'world';

export interface ResolvedCategory {
  name: string;
  lazy: boolean;
}

export function categoryForSprite(
  spriteKey: string,
  rules: readonly AtlasCategoryRule[] = ATLAS_CATEGORIES,
): ResolvedCategory {
  for (const rule of rules) {
    const prefix = rule.prefixes.find((candidate) => spriteKey.startsWith(candidate));
    if (!prefix) continue;
    if (!rule.perFirstSegment) return { name: rule.category, lazy: rule.lazy };
    const [segment] = spriteKey.slice(prefix.length).split('/');
    return { name: segment ? `${rule.category}-${segment}` : rule.category, lazy: rule.lazy };
  }
  return { name: DEFAULT_ATLAS_CATEGORY, lazy: false };
}
