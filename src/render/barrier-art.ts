import { SCENERY_BY_ID, SceneryCategory } from '../sim/map/scenery';
import type { SceneryDefinition } from '../sim/map/scenery';
import {
  BARRIER_CATALOG,
  barrierCondition,
  barrierDefinition,
  barrierIsGate,
  gateIsOpen,
} from '../sim/zoo/barriers';

export const KEEPER_GATE_CLOSED = 'keeper-gate-closed';
export const KEEPER_GATE_OPEN = 'keeper-gate-open';
export const BROKEN_BARRIER = 'broken-barrier';

export const ZOO_WALL_STYLES = [
  ...BARRIER_CATALOG.map(({ key }) => `barrier-${key}`),
  KEEPER_GATE_CLOSED,
  KEEPER_GATE_OPEN,
  BROKEN_BARRIER,
];

const definitions = new Map(
  ZOO_WALL_STYLES.map((sprite, index): [string, SceneryDefinition] => [
    sprite,
    {
      id: -1 - index,
      name: sprite,
      sprite,
      category: SceneryCategory.Fences,
      priceCents: 0,
      removalPriceCents: 0,
      height: BARRIER_CATALOG[index]?.height ?? 3,
      width: 48,
      edgeWall: true,
      blurb: '',
    },
  ]),
);

/** Catalog scenery uses nonnegative IDs; a wall row carries its full payload as a negative ID. */
export function renderedScenery(id: number): SceneryDefinition | undefined {
  if (id >= 0) return SCENERY_BY_ID[id];
  const data = -id - 1;
  const barrier = barrierDefinition(data);
  if (!barrier) return undefined;
  const sprite =
    barrierCondition(data) === 0
      ? BROKEN_BARRIER
      : barrierIsGate(data)
        ? gateIsOpen(data)
          ? KEEPER_GATE_OPEN
          : KEEPER_GATE_CLOSED
        : `barrier-${barrier.key}`;
  return definitions.get(sprite);
}
