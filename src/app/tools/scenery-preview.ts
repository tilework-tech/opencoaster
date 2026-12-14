import { shelterExhibit } from '../../sim/zoo/habitat';
import { formatMoney } from '../../ui/format';
import { heightLimitRefusal } from '../../sim/scenario/restrictions';
import type { SpriteGhost } from '../../render/renderer';
import { placedSceneryKey, sceneryDrawZ, scenerySpriteSlope } from '../../render/world-art';
import {
  SCENERY_BY_ID,
  SceneryResult,
  sceneryFollowsTerrain,
  sceneryFootprint,
  sceneryTileSupportLevel,
} from '../../sim/map/scenery';
import type { SceneryItem } from '../../sim/map/scenery';
import { sceneryColourRgb } from '../../sim/map/scenery-colours';
import type { SimClient } from '../../worker/sim-client';
import { sceneryBox } from '../../render/ground-anchor';
import { Z_STEP } from '../../sim/core/constants';
import { positionTooltip } from './tooltip-position';

/** How long a preview answer may be reused before the sim is asked again, ms (cash can change). */
const REFRESH_MS = 500;

const REFUSAL_TEXT: Readonly<Record<number, string>> = {
  [SceneryResult.Invalid]: 'Scenery cannot go here.',
  [SceneryResult.NotOwned]: 'Buy this land first.',
  [SceneryResult.Underwater]: 'Scenery needs dry ground.',
  [SceneryResult.TooSteep]: 'The ground drops too far beneath this footprint.',
  [SceneryResult.Blocked]: 'Something is in the way.',
  [SceneryResult.InsufficientFunds]: 'Not enough cash.',
  [SceneryResult.HeightLimit]: heightLimitRefusal(),
  [SceneryResult.ResearchRequired]: 'Research this theme first.',
  [SceneryResult.NeedsWater]: 'Marine prop needs water.',
};

export interface SceneryHover {
  /** Tile under the pointer and the ground level it stands on. */
  x: number;
  y: number;
  level: number;
  /** Corner-height bits used to locate the rendered surface at the tile centre. */
  slopeMask: number;
  /** Water surface level on this tile (0 when dry), used to float surface marine props. */
  waterLevel?: number;
  item: SceneryItem;
  z?: number;
  footprintLevel?: number;
  primaryColor?: number;
  secondaryColor?: number;
  heightBadge?: string;
  /** Facing requested by the player for a rotatable scenery object. */
  rotation: number;
  /** Camera view used to choose the visible tile-centre ground surface. */
  viewRotation: number;
  /** Pointer position in client pixels, where the label sits. */
  clientX: number;
  clientY: number;
}

/**
 * Previews the scenery piece under the pointer. The sim judges each spot with the rules the
 * placement uses, so the ghost is red exactly when the placement would be refused; the label beside
 * the pointer shows the price, or the reason the spot is refused.
 */
export class ScenerySpotPreview {
  private readonly label = document.createElement('div');
  private key = '';
  private lastRequestKey = '';
  private requestedAt = 0;
  private pending = false;
  private result: SceneryResult | null = null;

  constructor(
    parent: HTMLElement,
    private readonly sim: SimClient,
  ) {
    this.label.className = 'placement-label';
    this.label.setAttribute('role', 'status');
    this.label.hidden = true;
    parent.append(this.label);
  }

  /** Returns the ghost to draw for this hover, or null while the sim has not answered yet. */
  update(hover: SceneryHover | null, now: number): SpriteGhost | null {
    if (!hover) {
      this.hide();
      return null;
    }
    const key = `${hover.x}:${hover.y}:${hover.item}:${hover.rotation}:${hover.z ?? ''}:${hover.primaryColor ?? 0}:${hover.secondaryColor ?? 0}`;
    if (key !== this.key) {
      this.key = key;
      this.result = null;
    }
    const stale = now - this.requestedAt >= REFRESH_MS;
    if (!this.pending && (key !== this.lastRequestKey || stale)) {
      this.pending = true;
      this.lastRequestKey = key;
      this.requestedAt = now;
      void this.sim
        .previewScenery({
          x: hover.x,
          y: hover.y,
          item: hover.item,
          rotation: hover.rotation,
          z: hover.z,
          primaryColor: hover.primaryColor,
          secondaryColor: hover.secondaryColor,
        })
        .then((result) => {
          this.pending = false;
          if (key === this.key) this.result = result;
        });
    }
    this.showLabel(hover);
    if (this.result === null) return null;
    return sceneryPreviewGhost(hover, this.result);
  }

  hide(): void {
    this.label.hidden = true;
    this.key = '';
    this.result = null;
  }

  dispose(): void {
    this.label.remove();
  }

  private showLabel(hover: SceneryHover): void {
    const definition = SCENERY_BY_ID[hover.item]!;
    const refused = this.result !== null && this.result !== SceneryResult.Ok;
    this.label.hidden = false;
    this.label.dataset.tone = refused ? 'refused' : 'ok';
    this.label.textContent = refused
      ? (REFUSAL_TEXT[this.result!] ?? 'Scenery cannot go here.')
      : `${definition.name} · ${formatMoney(definition.priceCents)}${hover.heightBadge ? ` · ${hover.heightBadge}` : ''}${definition.passThrough ? ' · Pass-through' : ''}`;
    const zoo = this.sim.latest?.zoo;
    const map = this.sim.map;
    if (this.result === SceneryResult.Ok && definition.habitat === 'shelter' && zoo && map) {
      const owners = sceneryFootprint(definition, hover.rotation).map(
        ([dx, dy]) => zoo.exhibitOf[(hover.y + dy) * map.width + hover.x + dx],
      );
      const owner = shelterExhibit(owners);
      const exhibit = zoo.exhibits.find(({ id }) => id === owner);
      this.label.textContent += exhibit
        ? ` · Shelters ${exhibit.name} (+${definition.shelterCapacity})`
        : ' · Outside exhibits — no shelter credit';
    }
    positionTooltip(this.label, hover.clientX, hover.clientY);
  }
}

/** Shared geometry for one scenery sprite in both the spot and brush previews. */
export function sceneryPreviewGhost(
  hover: Omit<SceneryHover, 'clientX' | 'clientY'>,
  result: SceneryResult,
): SpriteGhost {
  const definition = SCENERY_BY_ID[hover.item]!;
  const box = sceneryBox(definition);
  const base =
    hover.z ??
    hover.footprintLevel ??
    sceneryTileSupportLevel(definition, hover.level, hover.slopeMask, hover.rotation);
  const slope = scenerySpriteSlope(definition, hover.level, hover.slopeMask, base);
  const tint = sceneryColourRgb(hover.primaryColor ?? 0, hover.secondaryColor ?? 0);
  return {
    x: hover.x,
    y: hover.y,
    level:
      sceneryDrawZ(
        definition,
        hover.level,
        hover.slopeMask,
        base,
        hover.viewRotation,
        hover.waterLevel ?? 0,
      ) / Z_STEP,
    width: box.width,
    height: box.height,
    sprite: placedSceneryKey(
      definition,
      hover.x,
      hover.y,
      hover.rotation,
      slope,
      hover.viewRotation,
    ),
    kind: 'scenery',
    ...(!sceneryFollowsTerrain(definition) && {
      foundation: { item: hover.item, facing: hover.rotation },
    }),
    edgeWall: definition.edgeWall,
    ...(tint ? { tint } : {}),
    tone: result === SceneryResult.Ok ? 'ok' : 'refused',
  };
}
