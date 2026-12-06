import { Canvas2DRenderer } from '../render/canvas2d-renderer';
import { cameraForFollowPosition } from '../render/follow-target';
import type { FollowPosition } from '../render/follow-target';
import type { Rotation } from '../render/projection';
import type { Camera, MapData } from '../render/renderer';
import { spritePages } from '../render/sprite-pages';
import type { Snapshot } from '../worker/snapshot';
import { element, iconButton, setText } from './dom';
import type { IconName } from './icons';
import type { GameUIActions } from './ui-types';
import { ViewportGuests } from './viewport-guests';

export function liveViewport(target: string, label = 'Live view'): HTMLDivElement {
  const surface = element('div', 'live-viewport');
  surface.dataset.liveViewport = target;
  surface.setAttribute('role', 'img');
  surface.setAttribute('aria-label', label);
  return surface;
}

/** An inspection camera has a live target and a world-space aim which can be held in place. */
export class ViewportAim {
  following = true;
  target: FollowPosition | null = null;
  center: FollowPosition | null = null;
  private angle: Rotation | undefined;

  get rotation(): Rotation {
    return this.angle ?? 0;
  }

  setInitialRotation(rotation: Rotation): void {
    this.angle ??= rotation;
  }

  rotate(direction: -1 | 1): void {
    this.angle = ((this.rotation + direction + 4) % 4) as Rotation;
  }

  toggleFollow(): void {
    this.following = !this.following;
    if (this.following) this.center = this.target;
  }

  update(target: FollowPosition | null, reframe = false): void {
    this.target = target;
    if (this.following || reframe || !target || !this.center) this.center = target;
  }
}

export interface ViewportTarget {
  label: string;
  position: FollowPosition;
  zoom: number;
  guestId?: number;
}

type Targets = (snapshot: Snapshot, map: MapData) => readonly ViewportTarget[];

export function viewportSize(width: number, height: number) {
  const scale = Math.min(1, 256 / width, 128 / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale,
  };
}

function isViewportVisible(surface: HTMLElement): boolean {
  const bounds = surface.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return false;
  // Hit test the canvas slot, including ancestor scroll clipping and windows higher in the stack.
  for (const y of [0.1, 0.5, 0.9]) {
    for (const x of [0.1, 0.5, 0.9]) {
      if (
        surface.contains(
          document.elementFromPoint(bounds.left + bounds.width * x, bounds.top + bounds.height * y),
        )
      )
        return true;
    }
  }
  return false;
}

const ZOOM_FACTORS = [0.5, 0.72, 1, 1.4, 2] as const;

export class InspectionViewport {
  readonly root = element('div', 'inspection-camera');
  private readonly surface: HTMLElement;
  private readonly output = element('canvas');
  private readonly unavailable = element('span', 'camera-empty', 'Waiting for camera…');
  private readonly aim = new ViewportAim();
  private readonly locate: HTMLButtonElement;
  private readonly follow: HTMLButtonElement;
  private readonly zoomIn: HTMLButtonElement;
  private readonly zoomOut: HTMLButtonElement;
  private readonly selector: HTMLSelectElement | undefined;
  private targets: readonly ViewportTarget[] = [];
  private lastLabels = '';
  private selection = 0;
  private zoomLevel = 2;
  private frameKey = '';
  private renderedMap: MapData | null = null;

  constructor(
    private readonly actions: Pick<GameUIActions, 'camera' | 'map'>,
    label: string,
    private readonly readTargets: Targets,
    chooseTarget = false,
  ) {
    this.surface = element('div', 'live-viewport');
    this.surface.setAttribute('role', 'img');
    this.surface.setAttribute('aria-label', label);
    this.output.hidden = true;
    this.surface.append(this.output, this.unavailable);
    const controls = element('div', 'camera-controls');
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', 'Camera controls');
    const control = (icon: IconName, name: string, click: () => void) =>
      iconButton(icon, name, click, 'ui-button camera-button', undefined, 16);
    this.locate = control('locate', 'Locate', () => this.locateTarget());
    this.follow = control('view', 'Follow', () => {
      this.aim.toggleFollow();
      this.follow.setAttribute('aria-pressed', String(this.aim.following));
    });
    this.follow.setAttribute('aria-pressed', 'true');
    const rotateLeft = control('rotateLeft', 'Rotate mini-view left', () => this.aim.rotate(-1));
    const rotateRight = control('rotateRight', 'Rotate mini-view right', () => this.aim.rotate(1));
    this.zoomOut = control('zoomOut', 'Zoom mini-view out', () => this.zoom(-1));
    this.zoomIn = control('zoomIn', 'Zoom mini-view in', () => this.zoom(1));
    controls.append(this.locate, this.follow, rotateLeft, rotateRight, this.zoomOut, this.zoomIn);
    if (chooseTarget) {
      this.selector = element('select', 'camera-target');
      this.selector.setAttribute('aria-label', 'Camera target');
      this.selector.hidden = true;
      this.selector.addEventListener('change', () => this.select(this.selector!.selectedIndex));
      controls.append(this.selector);
    }
    this.locate.disabled = this.follow.disabled = true;
    this.root.append(this.surface, controls);
  }

  private locateTarget(): void {
    const { target } = this.aim;
    const map = this.actions.map();
    if (!target || !map) return;
    const cam = this.actions.camera();
    const { x, y } = cameraForFollowPosition(target, map.width, map.height, cam.zoom, cam.rotation);
    cam.x = x;
    cam.y = y;
  }

  private zoom(direction: -1 | 1): void {
    this.zoomLevel = Math.max(0, Math.min(ZOOM_FACTORS.length - 1, this.zoomLevel + direction));
    this.zoomIn.disabled = this.zoomLevel === ZOOM_FACTORS.length - 1;
    this.zoomOut.disabled = this.zoomLevel === 0;
  }

  private select(index: number): void {
    const next = this.targets[index] ? index : 0;
    this.aim.update(this.targets[next]?.position ?? null, next !== this.selection);
    this.selection = next;
  }

  update(snapshot: Snapshot | null, map: MapData | null, rotation: Rotation): void {
    this.aim.setInitialRotation(rotation);
    this.targets = snapshot && map ? this.readTargets(snapshot, map) : [];
    this.select(this.selection);
    this.locate.disabled = this.follow.disabled = !this.aim.target;
    if (!this.aim.target) {
      this.frameKey = '';
      this.output.hidden = true;
      setText(this.unavailable, 'Target unavailable');
      this.unavailable.hidden = false;
    }
    if (this.selector) {
      const labels = this.targets.map(({ label }) => label);
      const signature = labels.join('|');
      if (signature !== this.lastLabels) {
        this.selector.replaceChildren(...labels.map((label) => new Option(label)));
        this.lastLabels = signature;
      }
      this.selector.hidden = labels.length < 2;
      this.selector.selectedIndex = this.selection;
    }
  }

  paint(
    snapshot: Snapshot,
    map: MapData,
    mainCamera: Camera,
    draw: (camera: Camera, width: number, height: number, guestId?: number) => HTMLCanvasElement,
  ): boolean {
    const center = this.aim.center;
    if (!center || !isViewportVisible(this.surface)) return false;
    const { width, height, scale } = viewportSize(
      this.surface.clientWidth,
      this.surface.clientHeight,
    );
    const zoom = this.targets[this.selection].zoom * ZOOM_FACTORS[this.zoomLevel] * scale;
    const { rotation } = this.aim;
    const frameKey = [
      snapshot.revision,
      spritePages.version,
      width,
      height,
      zoom,
      rotation,
      center.x,
      center.y,
      center.z,
      mainCamera.dayNight,
      mainCamera.frozenHour ?? '',
      mainCamera.lampLights,
    ].join(':');
    if (this.renderedMap === map && this.frameKey === frameKey) return false;

    const camera = {
      ...cameraForFollowPosition(center, map.width, map.height, zoom, rotation),
      dayNight: mainCamera.dayNight,
      frozenHour: mainCamera.frozenHour,
      lampLights: mainCamera.lampLights,
    };
    const frame = draw(camera, width, height, this.targets[this.selection].guestId);
    if (this.output.width !== width) this.output.width = width;
    if (this.output.height !== height) this.output.height = height;
    this.output.getContext('2d', { alpha: false })?.drawImage(frame, 0, 0);
    this.output.hidden = false;
    this.unavailable.hidden = true;
    this.frameKey = frameKey;
    this.renderedMap = map;
    return true;
  }
}

/** One reusable, small Canvas2D renderer works with either main renderer. Never retain a snapshot. */
export class InspectionViewportRenderer {
  private renderer: Canvas2DRenderer | null = null;
  private buffer: HTMLCanvasElement | null = null;
  private map: MapData | null = null;
  private readonly guests = new ViewportGuests();
  private skipPaint = false;
  private nextView = 0;
  private nextPaint = 0;

  update(
    views: readonly InspectionViewport[],
    snapshot: Snapshot | null,
    actions: Pick<GameUIActions, 'camera' | 'map'>,
    now: number,
  ): void {
    if (views.length === 0) {
      this.dispose();
      return;
    }
    const camera = actions.camera();
    const map = actions.map();
    for (const view of views) view.update(snapshot, map, camera.rotation);
    if (this.skipPaint) {
      this.skipPaint = false;
      return;
    }
    if (!snapshot || !map || document.hidden || now < this.nextPaint) return;
    for (let offset = 0; offset < views.length; offset++) {
      const index = (this.nextView + offset) % views.length;
      const started = performance.now();
      const painted = views[index].paint(snapshot, map, camera, (aim, width, height, guestId) =>
        this.draw(snapshot, map, aim, width, height, guestId),
      );
      if (painted) {
        this.nextView = (index + 1) % views.length;
        // Keep a main-view frame between paints even when the browser runs below the panel rate.
        this.skipPaint = true;
        // Allocate about 4% of elapsed time to camera drawing, with a limit on visual lag.
        const paintMs = performance.now() - started;
        this.nextPaint = now + Math.min(750, Math.max(125, paintMs * 25));
        break;
      }
    }
  }

  private draw(
    snapshot: Snapshot,
    map: MapData,
    camera: Camera,
    width: number,
    height: number,
    guestId: number | undefined,
  ) {
    if (!this.renderer || !this.buffer) {
      this.buffer = element('canvas');
      this.renderer = new Canvas2DRenderer();
      this.renderer.attach(this.buffer);
    }
    if (this.map !== map) {
      this.renderer.setMap(map);
      this.map = map;
    }
    if (this.buffer.width !== width || this.buffer.height !== height)
      this.renderer.resize(width, height, 1);
    this.renderer.draw(
      this.guests.forCamera(snapshot, map, camera, width, height, guestId),
      camera,
    );
    return this.buffer;
  }

  dispose(): void {
    if (!this.renderer) return;
    this.renderer.dispose();
    this.renderer = null;
    this.buffer = null;
    this.map = null;
    this.skipPaint = false;
    this.nextView = 0;
    this.nextPaint = 0;
  }
}
