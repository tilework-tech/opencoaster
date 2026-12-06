import { barrierDefinition } from '../sim/zoo/barriers';
import { isSceneryAnchor } from '../sim/map/scenery';
import { ElementType } from '../sim/map/tile-map';
import type { TileMap } from '../sim/map/tile-map';

export interface RenderMapData {
  width: number;
  height: number;
  heights: Uint8Array;
  surface: Uint8Array;
  terrain: Uint8Array;
  slope: Uint8Array;
  waterLevel: Uint8Array;
  ownership: Uint8Array;
  pathElements: Int32Array;
  pathCount: number;
  sceneryElements: Int32Array;
  sceneryCount: number;
  sceneryColours?: Uint8Array;
  scenerySignText?: Readonly<Record<number, string>>;
}

export function extractMapData(map: TileMap): RenderMapData {
  const pathElements = new Int32Array(map.elementCapacity * 6);
  let pathCount = 0;
  const sceneryElements = new Int32Array(map.elementCapacity * 5);
  const sceneryColours = new Uint8Array(map.elementCapacity);
  let hasSceneryColours = false;
  let sceneryCount = 0;
  const scenerySignText: Record<number, string> = {};
  for (let tile = 0; tile < map.width * map.height; tile++) {
    for (let element = map.firstElement(tile); element >= 0; element = map.nextElement(element)) {
      if (map.elType[element] !== ElementType.Path) continue;
      const offset = pathCount++ * 6;
      pathElements[offset] = tile % map.width;
      pathElements[offset + 1] = Math.floor(tile / map.width);
      pathElements[offset + 2] = map.elBase[element];
      pathElements[offset + 3] = map.elFlags[element];
      pathElements[offset + 4] = map.elData[element];
      pathElements[offset + 5] = map.pathStyle[element];
    }
    for (let element = map.firstElement(tile); element >= 0; element = map.nextElement(element)) {
      const type = map.elType[element];
      const data = map.elData[element];
      const barrier = type === ElementType.Wall && barrierDefinition(data) !== undefined;
      if (!barrier && !isSceneryAnchor(type, map.elFlags[element])) continue;
      const text = map.scenerySignText.get(element);
      if (text !== undefined) scenerySignText[sceneryCount] = text;
      const colour = barrier ? 0 : (map.pathStyle[element] ?? 0);
      if (colour !== 0) {
        sceneryColours[sceneryCount] = colour;
        hasSceneryColours = true;
      }
      const offset = sceneryCount++ * 5;
      sceneryElements[offset] = tile % map.width;
      sceneryElements[offset + 1] = Math.floor(tile / map.width);
      sceneryElements[offset + 2] = map.elBase[element];
      sceneryElements[offset + 3] = map.elFlags[element];
      sceneryElements[offset + 4] = barrier ? -data - 1 : data;
    }
  }
  return {
    width: map.width,
    height: map.height,
    heights: map.heights.slice(),
    surface: map.surface.slice(),
    terrain: map.terrain.slice(),
    slope: map.slope.slice(),
    waterLevel: map.waterLevel.slice(),
    ownership: map.ownership.slice(),
    pathElements: pathElements.slice(0, pathCount * 6),
    pathCount,
    sceneryElements: sceneryElements.slice(0, sceneryCount * 5),
    sceneryCount,
    ...(hasSceneryColours ? { sceneryColours: sceneryColours.slice(0, sceneryCount) } : {}),
    ...(map.scenerySignText.size > 0 ? { scenerySignText } : {}),
  };
}
