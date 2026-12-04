import type { World } from '../core/world';
import { isParkInterior } from './park-interior';
import { TILE_UNITS } from '../core/constants';
import {
  ElementType,
  isBoardingGate,
  isPathElementBroken,
  PATH_ADDITION_BROKEN,
  PATH_KEPT_BITS,
  PathFlag,
} from '../map/tile-map';
import { Container } from '../rides/shop-items';

export const enum LitterKind {
  Trash = 0,
  Vomit = 1,
  Can = 2,
  BurgerBox = 3,
  // 4 is the renderer's exhibit waste variant.
  DrinkCup = 5,
  FriesBox = 6,
  IceCreamCone = 7,
  Stick = 8,
  PizzaBox = 9,
  PopcornBox = 10,
  Wrapper = 11,
  Bowl = 12,
  Carton = 13,
}

const CONTAINER_LITTER: Readonly<Record<Container, LitterKind>> = {
  [Container.None]: LitterKind.Trash,
  [Container.Rubbish]: LitterKind.Trash,
  [Container.Can]: LitterKind.Can,
  [Container.BurgerBox]: LitterKind.BurgerBox,
  [Container.DrinkCup]: LitterKind.DrinkCup,
  [Container.FriesBox]: LitterKind.FriesBox,
  [Container.IceCreamCone]: LitterKind.IceCreamCone,
  [Container.Stick]: LitterKind.Stick,
  [Container.PizzaBox]: LitterKind.PizzaBox,
  [Container.PopcornBox]: LitterKind.PopcornBox,
  [Container.Wrapper]: LitterKind.Wrapper,
  [Container.Bowl]: LitterKind.Bowl,
  [Container.Carton]: LitterKind.Carton,
};

export function containerLitter(container: number): LitterKind {
  return CONTAINER_LITTER[container as Container] ?? LitterKind.Trash;
}

export const LITTER_LIMIT = 500;

function evictNewestLitter(w: World): void {
  const litter = w.litter;
  let newest = -1;
  let newestOrder = -1;
  for (let slot = 0; slot < litter.count; slot++) {
    const order = litter.cols.birthOrder[slot];
    if (order > newestOrder) {
      newest = slot;
      newestOrder = order;
    }
  }
  if (newest >= 0) litter.despawnSlot(newest);
}

function assignBirthOrder(w: World, slot: number): void {
  const litter = w.litter;
  let greatest = 0;
  for (let current = 0; current < litter.count; current++)
    greatest = Math.max(greatest, litter.cols.birthOrder[current]);
  if (greatest < 0xffff_fffe) {
    litter.cols.birthOrder[slot] = greatest + 1;
    return;
  }
  const slots = Array.from({ length: litter.count }, (_, index) => index);
  slots.sort((a, b) => litter.cols.birthOrder[a] - litter.cols.birthOrder[b]);
  for (let order = 0; order < slots.length; order++)
    litter.cols.birthOrder[slots[order]] = order + 1;
  litter.cols.birthOrder[slot] = litter.count + 1;
}

/** A guest drops an empty container in the working bin on the tile, if one has room on any side. */
export function useBin(w: World, x: number, y: number): boolean {
  if (!w.map.inBounds(x, y)) return false;
  return fillBin(w, w.map.pathElement(w.map.index(x, y), -1));
}

function fillBin(w: World, element: number, spread = false): boolean {
  if (
    element < 0 ||
    (w.map.elFlags[element] & PathFlag.Bin) === 0 ||
    isPathElementBroken(w.map, element)
  )
    return false;
  const data = w.map.elData[element];
  let room = 0;
  let side = 0;
  for (let corner = 0; corner < 4; corner++) {
    const shift = corner * 2;
    const free = (data >> shift) & 3;
    if (free <= room) continue;
    room = free;
    side = shift;
    if (!spread || room === 3) break;
  }
  if (room === 0) return false;
  w.map.elData[element] = data - (1 << side);
  return true;
}

export function dropLitter(w: World, x: number, y: number, kind: LitterKind): boolean {
  if (!isParkInterior(w, x, y)) return false;
  const tile = w.map.index(x, y);
  if (!w.map.isWalkable(tile) || w.map.isQueue(tile)) return false;
  const element = w.map.pathElement(tile, -1);
  if (
    kind !== LitterKind.Vomit &&
    element >= 0 &&
    (w.map.elFlags[element] & PathFlag.Bin) !== 0 &&
    !isPathElementBroken(w.map, element)
  ) {
    const brokenBit = w.map.elData[element] & PATH_ADDITION_BROKEN;
    let corners = w.map.elData[element] & 0xff;
    if (corners !== 0) {
      for (let corner = 0; corner < 4; corner++) {
        const shift = corner * 2;
        const value = (corners >> shift) & 3;
        if (value > 0 && w.rng.int(8) === 0) corners -= 1 << shift;
      }
      w.map.elData[element] = brokenBit | corners | (w.map.elData[element] & PATH_KEPT_BITS);
      return true;
    }
  }
  const xu = x * TILE_UNITS + (TILE_UNITS >> 1);
  const yu = y * TILE_UNITS + (TILE_UNITS >> 1);
  return placeLitter(w, xu, yu, w.map.heightAt(xu, yu), kind);
}

/** Disposes of packaging on its walking layer, using a bin within one connected path step. */
export function discardContainer(
  w: World,
  xu: number,
  yu: number,
  z: number,
  kind: LitterKind,
): boolean {
  const { map } = w;
  const x = xu >> 8;
  const y = yu >> 8;
  if (!isParkInterior(w, x, y)) return false;

  const tile = map.index(x, y);
  let path = -1;
  for (let element = map.tileHead[tile]; element >= 0; element = map.elNext[element]) {
    if (map.elType[element] !== ElementType.Path || map.pathHeightAt(element, xu, yu) !== z)
      continue;
    path = element;
    break;
  }
  if (path < 0 || (map.elFlags[path] & PathFlag.Queue) !== 0) return false;
  if (fillBin(w, path, true)) return true;

  const edges = map.pathEdgesOf(path);
  for (let dir = 0; dir < 4; dir++) {
    if ((edges & (1 << dir)) === 0) continue;
    const adjacent = map.adjoiningPath(tile, path, dir);
    if (
      adjacent < 0 ||
      (map.elFlags[adjacent] & PathFlag.Queue) !== 0 ||
      isBoardingGate(map, adjacent) ||
      map.wallAcrossEdge(tile, dir, map.pathEdgeHeight(path, dir))
    )
      continue;
    const next = map.neighbor(tile, dir);
    if (
      isParkInterior(w, next % map.width, Math.floor(next / map.width)) &&
      fillBin(w, adjacent, true)
    )
      return true;
  }
  return placeLitter(w, xu, yu, z, kind);
}

function placeLitter(w: World, x: number, y: number, z: number, kind: LitterKind): boolean {
  while (w.litter.count >= LITTER_LIMIT) evictNewestLitter(w);
  const slot = w.litter.spawn();
  if (slot < 0) return false;
  assignBirthOrder(w, slot);
  w.litter.cols.x[slot] = x;
  w.litter.cols.y[slot] = y;
  w.litter.cols.z[slot] = z;
  w.litter.cols.kind[slot] = kind;
  return true;
}

export const LITTER_SCHEMA = {
  x: Int32Array,
  y: Int32Array,
  z: Int32Array,
  kind: Uint8Array,
  age: Uint16Array,
  birthOrder: Uint32Array,
} as const;
