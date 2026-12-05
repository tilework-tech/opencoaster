import { project } from '../render/projection';
import type { Camera, MapData } from '../render/renderer';
import { GUEST_DETAIL_STRIDE, SNAPSHOT_STRIDE, isRidingGuestRow } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';

export const VIEWPORT_GUEST_LIMIT = 96;
const SPRITE_MARGIN = 48;

/** Cull before the Canvas2D painter allocates and sorts guest sprites. Sample dense crowds. */
export class ViewportGuests {
  private readonly point = new Float64Array(2);
  private readonly positions = {
    count: 0,
    data: new Int32Array(VIEWPORT_GUEST_LIMIT * SNAPSHOT_STRIDE),
  };
  private readonly ids = new Int32Array(VIEWPORT_GUEST_LIMIT);
  private readonly details = new Int32Array(VIEWPORT_GUEST_LIMIT * GUEST_DETAIL_STRIDE);
  private visible = new Uint32Array(0);

  forCamera(
    snapshot: Snapshot,
    map: MapData,
    camera: Camera,
    width: number,
    height: number,
    inspectedId: number | undefined,
  ): Snapshot {
    const { data, count } = snapshot.guests;
    if (count <= VIEWPORT_GUEST_LIMIT) return snapshot;
    if (this.visible.length < count) this.visible = new Uint32Array(count);

    const halfWidth = width / (2 * camera.zoom) + SPRITE_MARGIN;
    const halfHeight = height / (2 * camera.zoom) + SPRITE_MARGIN;
    let visibleCount = 0;
    let inspectedSlot = -1;
    for (let slot = 0; slot < count; slot++) {
      const offset = slot * SNAPSHOT_STRIDE;
      if (isRidingGuestRow(data[offset + 3])) continue;
      project(
        data[offset],
        data[offset + 1],
        data[offset + 2],
        map.width,
        map.height,
        camera.rotation,
        this.point,
      );
      if (
        Math.abs(this.point[0] - camera.x) > halfWidth ||
        Math.abs(this.point[1] - camera.y) > halfHeight
      )
        continue;
      if (snapshot.guestIds[slot] === inspectedId) inspectedSlot = slot;
      else this.visible[visibleCount++] = slot;
    }

    const countInView = Math.min(visibleCount, VIEWPORT_GUEST_LIMIT - Number(inspectedSlot >= 0));
    for (let row = 0; row < countInView; row++) {
      this.copyRow(snapshot, this.visible[Math.floor((row * visibleCount) / countInView)], row);
    }
    if (inspectedSlot >= 0) this.copyRow(snapshot, inspectedSlot, countInView);
    this.positions.count = countInView + Number(inspectedSlot >= 0);
    return {
      ...snapshot,
      guests: this.positions,
      guestIds: this.ids,
      guestDetails: this.details,
    };
  }

  private copyRow(snapshot: Snapshot, from: number, to: number): void {
    const position = from * SNAPSHOT_STRIDE;
    const detail = from * GUEST_DETAIL_STRIDE;
    this.positions.data.set(
      snapshot.guests.data.subarray(position, position + SNAPSHOT_STRIDE),
      to * SNAPSHOT_STRIDE,
    );
    this.details.set(
      snapshot.guestDetails.subarray(detail, detail + GUEST_DETAIL_STRIDE),
      to * GUEST_DETAIL_STRIDE,
    );
    this.ids[to] = snapshot.guestIds[from];
  }
}
