export type PointerTool = 'select' | 'land' | 'path' | string;

export interface PointerSample {
  pointerId: number;
  x: number;
  y: number;
  pointerType: string;
  shiftKey: boolean;
}

export interface PointerInputActions {
  tool(): PointerTool;
  pan(dx: number, dy: number): void;
  zoomStart(x: number, y: number): void;
  /**
   * Two-finger pinch zoom update.
   * `scale` is the cumulative distance ratio since pinch start (`currDist / startDist`);
   * `scaleDelta` is the incremental frame ratio (`currDist / prevDist`) for smooth clamping.
   */
  zoom(scale: number, x: number, y: number, scaleDelta?: number): void;
  zoomEnd(): void;
  /** Rotates 90° CW (+1) or CCW (-1), optionally anchored at the pinch midpoint `(x, y)`. */
  rotate(direction: -1 | 1, x?: number, y?: number): void;
  /** Called when entering a multi-touch gesture so tools can clear hover/press previews. */
  multiTouchStart?(): void;
  tap(x: number, y: number, shiftKey: boolean): void;
  hold(x: number, y: number): void;
  /** Starts moving a person; true means the gesture should follow the pointer instead of panning. */
  personDragStart?(x: number, y: number): boolean;
  personDragMove?(x: number, y: number): void;
  personDragEnd?(x: number, y: number): void;
  personDragCancel?(): void;
  paint(x: number, y: number, shiftKey: boolean): void;
  /** Starts a footpath run drag; false when the drag should pan the view instead. */
  pathDragStart(x: number, y: number): boolean;
  pathDragMove(x: number, y: number): void;
  pathDragEnd(): void;
  pathDragCancel(): void;
  wallDragStart?(x: number, y: number, shiftKey: boolean): boolean;
  wallDragMove?(x: number, y: number): void;
  wallDragEnd?(): void;
  wallDragCancel?(): void;
  /** A single pointer went down on the map; tools with a live preview show it straight away. */
  press?(x: number, y: number): void;
  /** Land tool: the pointer moved past the tap threshold; the drag began at (x, y). */
  landDragStart?(x: number, y: number): void;
  landDragMove?(x: number, y: number): void;
  landDragEnd?(): void;
  landDragCancel?(): void;
}

interface ActivePointer {
  sample: PointerSample;
  startX: number;
  startY: number;
  moved: boolean;
  held: boolean;
  /** This pointer is laying a footpath run rather than panning. */
  pathDrag: boolean;
  wallDrag: boolean;
  paintDrag: boolean;
  personDrag: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

const DRAG_THRESHOLD = 4;
const HOLD_DELAY_MS = 900;
/** Cumulative two-finger twist required to trigger the first 90° camera turn (~37°). */
export const ROTATE_THRESHOLD_RADIANS = 0.65;
/** Additional same-direction twist required for a subsequent 90° step in one gesture (~60°). */
export const ROTATE_REPEAT_THRESHOLD_RADIANS = 1.05;
/** Opposite-direction twist required to reverse rotation after a step (hysteresis ~49°). */
export const ROTATE_REVERSE_THRESHOLD_RADIANS = 0.85;
/** Minimum finger separation (CSS px) used for stable distance ratios and twist angles. */
const MIN_PINCH_DISTANCE = 8;

export class PointerInput {
  private readonly pointers = new Map<number, ActivePointer>();
  private pinchStartDistance = 0;
  private pinchPrevDistance = 0;
  private pinchLastAngle = 0;
  private rotationRemainder = 0;
  private rotating = false;
  private lastRotateDirection: -1 | 0 | 1 = 0;
  private multiTouchActive = false;
  private landDragging = false;
  /** Two-finger midpoint tracked across moves so simultaneous two-finger pan works in all tools. */
  private lastMidpoint: [number, number] | null = null;

  constructor(private readonly actions: PointerInputActions) {}

  /** True from the moment a second pointer lands until ALL active pointers have lifted. */
  isMultiTouch(): boolean {
    return this.multiTouchActive;
  }

  /** True if `pointerId` is currently tracked as an active pointer. */
  hasPointer(pointerId: number): boolean {
    return this.pointers.has(pointerId);
  }

  pointerDown(sample: PointerSample): void {
    if (this.pointers.has(sample.pointerId)) return;
    const active: ActivePointer = {
      sample,
      startX: sample.x,
      startY: sample.y,
      moved: this.multiTouchActive,
      held: false,
      pathDrag: false,
      wallDrag: false,
      paintDrag: false,
      personDrag: false,
      timer: null,
    };
    this.pointers.set(sample.pointerId, active);

    if (this.pointers.size === 1 && !this.multiTouchActive) {
      this.actions.press?.(sample.x, sample.y);
      if (sample.pointerType === 'touch') {
        active.timer = setTimeout(() => {
          if (
            !this.multiTouchActive &&
            !active.moved &&
            this.pointers.get(sample.pointerId) === active
          ) {
            active.personDrag =
              this.actions.tool() === 'select' &&
              (this.actions.personDragStart?.(active.sample.x, active.sample.y) ?? false);
            active.held = true;
            if (!active.personDrag) this.actions.hold(active.sample.x, active.sample.y);
          }
        }, HOLD_DELAY_MS);
      }
      return;
    }

    if (this.pointers.size === 2) {
      const enteringMultiTouch = !this.multiTouchActive;
      this.multiTouchActive = true;
      this.cancelActiveDrags();
      if (enteringMultiTouch) this.actions.multiTouchStart?.();
      this.initPinchAnchor(true);
    } else if (this.pointers.size > 2) {
      this.multiTouchActive = true;
      this.cancelActiveDrags();
    }
  }

  pointerMove(sample: PointerSample): void {
    const active = this.pointers.get(sample.pointerId);
    if (!active) return;
    const previous = active.sample;
    active.sample = sample;

    if (this.pointers.size >= 2) {
      const [first, second] = this.twoPointers();
      first.moved = true;
      second.moved = true;
      this.cancelHolds();

      const rawDistance = this.distance(first.sample, second.sample);
      const safeDistance = Math.max(rawDistance, MIN_PINCH_DISTANCE);
      const [centerX, centerY] = this.midpoint(first.sample, second.sample);

      if (this.lastMidpoint) {
        const panDx = centerX - this.lastMidpoint[0];
        const panDy = centerY - this.lastMidpoint[1];
        if (panDx !== 0 || panDy !== 0) this.actions.pan(panDx, panDy);
      }
      this.lastMidpoint = [centerX, centerY];

      if (this.pinchStartDistance > 0 && this.pinchPrevDistance > 0) {
        const scale = safeDistance / this.pinchStartDistance;
        const scaleDelta = safeDistance / this.pinchPrevDistance;
        this.pinchPrevDistance = safeDistance;
        this.actions.zoom(scale, centerX, centerY, scaleDelta);
      }

      if (rawDistance >= MIN_PINCH_DISTANCE) {
        const angle = this.angle(first.sample, second.sample);
        this.rotationRemainder += this.normalizeAngle(angle - this.pinchLastAngle);
        this.pinchLastAngle = angle;

        const cwThreshold =
          this.lastRotateDirection === 1
            ? ROTATE_REPEAT_THRESHOLD_RADIANS
            : this.lastRotateDirection === -1
              ? ROTATE_REVERSE_THRESHOLD_RADIANS
              : ROTATE_THRESHOLD_RADIANS;
        const ccwThreshold =
          this.lastRotateDirection === -1
            ? ROTATE_REPEAT_THRESHOLD_RADIANS
            : this.lastRotateDirection === 1
              ? ROTATE_REVERSE_THRESHOLD_RADIANS
              : ROTATE_THRESHOLD_RADIANS;

        if (this.rotationRemainder >= cwThreshold) {
          this.actions.rotate(1, centerX, centerY);
          this.rotationRemainder = 0;
          this.rotating = true;
          this.lastRotateDirection = 1;
        } else if (this.rotationRemainder <= -ccwThreshold) {
          this.actions.rotate(-1, centerX, centerY);
          this.rotationRemainder = 0;
          this.rotating = true;
          this.lastRotateDirection = -1;
        }
      }
      return;
    }

    // Keep single-finger tool/pan suppressed until ALL pointers lift after a multi-touch gesture.
    if (this.multiTouchActive) return;

    const dx = sample.x - active.startX;
    const dy = sample.y - active.startY;
    if (!active.moved && Math.abs(dx) + Math.abs(dy) <= DRAG_THRESHOLD) return;
    const startsDrag = !active.moved;
    if (startsDrag) {
      active.moved = true;
      this.cancelHold(active);
      if (this.landDragTool()) {
        this.landDragging = true;
        this.actions.landDragStart?.(active.startX, active.startY);
      } else if (this.actions.tool() === 'land')
        this.actions.paint(active.startX, active.startY, sample.shiftKey);
      else if (this.actions.tool() === 'path')
        active.pathDrag = this.actions.pathDragStart(active.startX, active.startY);
      else if (
        [
          'scenery',
          'flowerbed',
          'zoo-barrier',
          'zoo-gate',
          'zoo-biome',
          'maze',
          'blueprint',
        ].includes(this.actions.tool())
      )
        active.wallDrag =
          this.actions.wallDragStart?.(active.startX, active.startY, sample.shiftKey) ?? false;
      else if (this.actions.tool() === 'select' && sample.pointerType === 'mouse')
        active.personDrag = this.actions.personDragStart?.(active.startX, active.startY) ?? false;
      else if (this.actions.tool() === 'patrol') {
        active.paintDrag = true;
        this.actions.paint(active.startX, active.startY, sample.shiftKey);
      }
    }

    if (active.personDrag) this.actions.personDragMove?.(sample.x, sample.y);
    else if (this.landDragging) this.actions.landDragMove?.(sample.x, sample.y);
    else if (this.actions.tool() === 'land')
      this.paintBetween(startsDrag ? { x: active.startX, y: active.startY } : previous, sample);
    else if (active.paintDrag)
      this.paintBetween(startsDrag ? { x: active.startX, y: active.startY } : previous, sample);
    else if (active.pathDrag) this.actions.pathDragMove(sample.x, sample.y);
    else if (active.wallDrag) this.actions.wallDragMove?.(sample.x, sample.y);
    else if (startsDrag) this.actions.pan(dx, dy);
    else this.actions.pan(sample.x - previous.x, sample.y - previous.y);
  }

  pointerUp(sample: PointerSample): void {
    const active = this.pointers.get(sample.pointerId);
    if (!active) return;
    active.sample = sample;
    this.cancelHold(active);
    this.pointers.delete(sample.pointerId);

    if (this.multiTouchActive) {
      if (this.pointers.size >= 2) {
        this.initPinchAnchor(false);
        return;
      }
      if (this.pointers.size === 1) {
        const [remaining] = this.pointers.values();
        remaining.moved = true;
        this.endPinch();
        return;
      }
      this.endPinch();
      this.multiTouchActive = false;
      this.rotating = false;
      this.lastRotateDirection = 0;
      return;
    }

    if (active.pathDrag) this.actions.pathDragEnd();
    if (active.wallDrag) this.actions.wallDragEnd?.();
    if (active.personDrag) this.actions.personDragEnd?.(sample.x, sample.y);
    this.endLandDrag();

    if (!active.moved && !active.held && !this.rotating)
      this.actions.tap(sample.x, sample.y, sample.shiftKey);
    if (this.pointers.size === 0) this.rotating = false;
  }

  pointerCancel(pointerId: number): void {
    const active = this.pointers.get(pointerId);
    if (!active) return;
    this.cancelHold(active);
    if (active.pathDrag) this.actions.pathDragCancel();
    if (active.wallDrag) this.actions.wallDragCancel?.();
    if (active.personDrag) this.actions.personDragCancel?.();
    this.cancelLandDrag();
    this.pointers.delete(pointerId);

    if (this.pointers.size >= 2) {
      this.initPinchAnchor(false);
      return;
    }
    if (this.pointers.size === 1) {
      const [remaining] = this.pointers.values();
      remaining.moved = true;
      this.endPinch();
      return;
    }
    this.endPinch();
    this.multiTouchActive = false;
    this.rotating = false;
    this.lastRotateDirection = 0;
  }

  private initPinchAnchor(notifyStart: boolean): void {
    const [first, second] = this.twoPointers();
    first.moved = true;
    second.moved = true;
    const mid = this.midpoint(first.sample, second.sample);
    this.lastMidpoint = mid;
    const distance = Math.max(this.distance(first.sample, second.sample), MIN_PINCH_DISTANCE);
    this.pinchStartDistance = distance;
    this.pinchPrevDistance = distance;
    this.pinchLastAngle = this.angle(first.sample, second.sample);
    this.rotationRemainder = 0;
    this.rotating = false;
    this.lastRotateDirection = 0;
    if (notifyStart) this.actions.zoomStart(mid[0], mid[1]);
  }

  private endPinch(): void {
    if (this.pinchStartDistance > 0) this.actions.zoomEnd();
    this.pinchStartDistance = 0;
    this.pinchPrevDistance = 0;
    this.rotationRemainder = 0;
    this.lastMidpoint = null;
  }

  private cancelActiveDrags(): void {
    this.cancelHolds();
    this.cancelLandDrag();
    for (const pointer of this.pointers.values()) {
      pointer.moved = true;
      if (pointer.pathDrag) {
        this.actions.pathDragCancel();
        pointer.pathDrag = false;
      }
      if (pointer.wallDrag) {
        this.actions.wallDragCancel?.();
        pointer.wallDrag = false;
      }
      if (pointer.personDrag) {
        this.actions.personDragCancel?.();
        pointer.personDrag = false;
      }
      pointer.paintDrag = false;
    }
  }

  private landDragTool(): boolean {
    const tool = this.actions.tool();
    return (tool === 'land' || tool === 'water') && this.actions.landDragStart !== undefined;
  }

  private endLandDrag(): void {
    if (!this.landDragging) return;
    this.landDragging = false;
    this.actions.landDragEnd?.();
  }

  private cancelLandDrag(): void {
    if (!this.landDragging) return;
    this.landDragging = false;
    (this.actions.landDragCancel ?? this.actions.landDragEnd)?.();
  }

  private twoPointers(): [ActivePointer, ActivePointer] {
    const pointers = [...this.pointers.values()];
    return [pointers[0], pointers[1]];
  }

  private cancelHolds(): void {
    for (const pointer of this.pointers.values()) this.cancelHold(pointer);
  }

  private cancelHold(pointer: ActivePointer): void {
    if (pointer.timer === null) return;
    clearTimeout(pointer.timer);
    pointer.timer = null;
  }

  private distance(a: PointerSample, b: PointerSample): number {
    return Math.hypot(b.x - a.x, b.y - a.y);
  }

  private angle(a: PointerSample, b: PointerSample): number {
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  private midpoint(a: PointerSample, b: PointerSample): [number, number] {
    return [(a.x + b.x) / 2, (a.y + b.y) / 2];
  }

  private normalizeAngle(angle: number): number {
    while (angle > Math.PI) angle -= 2 * Math.PI;
    while (angle < -Math.PI) angle += 2 * Math.PI;
    return angle;
  }

  private paintBetween(from: { x: number; y: number }, to: PointerSample): void {
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = Math.ceil(distance / 12);
    for (let step = 1; step <= steps; step++) {
      const progress = step / steps;
      this.actions.paint(
        from.x + (to.x - from.x) * progress,
        from.y + (to.y - from.y) * progress,
        to.shiftKey,
      );
    }
  }
}
