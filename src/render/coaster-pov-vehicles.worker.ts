import { getHifiCarModel } from './coaster-pov-vehicles';
import type { HifiCarArchetype, HifiCarVariant, HifiLod } from './coaster-pov-vehicles';

/** Bakes Coaster Cam car models (geometry + voxel AO) off the main thread. */
interface BakeRequest {
  arch: HifiCarArchetype;
  variant: HifiCarVariant;
  lod: HifiLod;
  key: string;
}
interface BakeScope {
  onmessage: ((event: MessageEvent<BakeRequest>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
}
const scope = self as unknown as BakeScope;

scope.onmessage = (event) => {
  const { arch, variant, lod, key } = event.data;
  const m = getHifiCarModel(arch, variant, lod);
  // Copies so the worker's cache stays intact if the same key is requested again
  const out = {
    pos: m.pos.slice(),
    nrm: m.nrm.slice(),
    col: m.col.slice(),
    mat: m.mat.slice(),
    slot: m.slot.slice(),
    wear: m.wear.slice(),
    ao: m.ao.slice(),
    convex: m.convex.slice(),
    index: m.index.slice(),
    vertexCount: m.vertexCount,
  };
  scope.postMessage({ key, model: out }, [
    out.pos.buffer,
    out.nrm.buffer,
    out.col.buffer,
    out.mat.buffer,
    out.slot.buffer,
    out.wear.buffer,
    out.ao.buffer,
    out.convex.buffer,
    out.index.buffer,
  ]);
};
