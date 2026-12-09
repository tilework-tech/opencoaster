import {
  getHifiCarModel,
  hifiCarKey,
  peekHifiCarModel,
  storeHifiCarModel,
  type HifiCarArchetype,
  type HifiCarVariant,
  type HifiLod,
} from './coaster-pov-vehicles';
import type { BakedModel } from './coaster-pov-modeling';

/**
 * Bakes the detailed Coaster Cam car models in a Web Worker so ambient-occlusion tracing never
 * stalls a frame. Until a requested LOD arrives, `resolve` returns the coarsest LOD, which is
 * cheap enough to bake synchronously.
 */
export class HifiCarBakery {
  private worker: Worker | null = null;
  private readonly pending = new Map<
    string,
    { arch: HifiCarArchetype; variant: HifiCarVariant; lod: HifiLod }
  >();
  private waiters: Array<() => void> = [];

  constructor() {
    try {
      this.worker = new Worker(new URL('./coaster-pov-vehicles.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (event: MessageEvent<{ key: string; model: BakedModel }>) => {
        storeHifiCarModel(event.data.key, event.data.model);
        this.pending.delete(event.data.key);
        this.flushWaiters();
      };
      this.worker.onerror = () => this.fallBackToMainThread();
    } catch {
      this.worker = null;
    }
  }

  /** Returns the finest already-baked LOD at or below `want` and queues `want` if missing. */
  resolve(arch: HifiCarArchetype, variant: HifiCarVariant, want: HifiLod): HifiLod {
    for (let lod = want; lod <= 2; lod++) {
      if (peekHifiCarModel(arch, variant, lod as HifiLod)) {
        if (lod !== want) this.request(arch, variant, want);
        return lod as HifiLod;
      }
    }
    getHifiCarModel(arch, variant, 2);
    if (want !== 2) this.request(arch, variant, want);
    return 2;
  }

  /** Resolves once every requested model has been baked. */
  idle(): Promise<void> {
    if (this.pending.size === 0) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
    this.flushWaiters();
  }

  private request(arch: HifiCarArchetype, variant: HifiCarVariant, lod: HifiLod): void {
    const key = hifiCarKey(arch, variant, lod);
    if (this.pending.has(key)) return;
    this.pending.set(key, { arch, variant, lod });
    if (this.worker) {
      this.worker.postMessage({ arch, variant, lod, key });
    } else {
      setTimeout(() => this.bakeOnMainThread(key), 0);
    }
  }

  private bakeOnMainThread(key: string): void {
    const job = this.pending.get(key);
    if (!job) return;
    getHifiCarModel(job.arch, job.variant, job.lod);
    this.pending.delete(key);
    this.flushWaiters();
  }

  private fallBackToMainThread(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const key of [...this.pending.keys()]) setTimeout(() => this.bakeOnMainThread(key), 0);
  }

  private flushWaiters(): void {
    if (this.pending.size > 0) return;
    const w = this.waiters;
    this.waiters = [];
    for (const f of w) f();
  }
}
