/**
 * Drawn frames in a row with no art loading before a held park view is shown. The check runs after
 * the frame's draw, so one frame that requested no new pages and has every page uploaded is complete.
 */
export const REVEAL_SETTLED_FRAMES = 1;
/** Longest a park view is held for its art; after this it is shown even if pages are still loading. */
export const REVEAL_TIMEOUT_MS = 20_000;
/** Matches the `.park-veil` opacity transition in index.html. */
const VEIL_FADE_MS = 300;

/** What a drawn frame reports to the reveal gate. */
export interface RevealFrameArt {
  /** The snapshot the frame drew; null while a new park's first snapshot has not arrived. */
  snapshot: object | null;
  /** A sprite page the park view draws is loading or queued. */
  worldLoadsPending: boolean;
  /** The renderer has loaded art it has not made usable yet (e.g. awaiting a GPU upload). */
  uploadsPending: boolean;
}

/**
 * True while a held park frame is incomplete. Without a snapshot the frame drew only terrain, so it
 * requested none of the park's ride, stall or scenery pages and cannot show that nothing is loading.
 */
export function revealArtPending(art: RevealFrameArt): boolean {
  return art.snapshot === null || art.worldLoadsPending || art.uploadsPending;
}

/**
 * Decides when a newly loaded park may be shown. `hold` starts a wait; each drawn frame reports
 * whether any sprite art is still loading or waiting to upload. The park is shown once the art has
 * been settled for `REVEAL_SETTLED_FRAMES` drawn frames, or when `REVEAL_TIMEOUT_MS` has passed.
 */
export class ParkRevealGate {
  private heldSince: number | null = null;
  private settledFrames = 0;

  get held(): boolean {
    return this.heldSince !== null;
  }

  hold(now: number): void {
    this.heldSince = now;
    this.settledFrames = 0;
  }

  /** Records a drawn frame; returns true on the frame the park should be revealed. */
  frame(now: number, artPending: boolean): boolean {
    if (this.heldSince === null) return false;
    this.settledFrames = artPending ? 0 : this.settledFrames + 1;
    if (this.settledFrames < REVEAL_SETTLED_FRAMES && now - this.heldSince < REVEAL_TIMEOUT_MS)
      return false;
    this.heldSince = null;
    return true;
  }
}

/**
 * Covers the park canvas with an opaque veil while a park's sprites load, then fades it out, so
 * the park appears complete instead of sprites appearing one by one. The HUD stays above the veil.
 */
export class ParkReveal {
  readonly element: HTMLDivElement;
  private readonly gate = new ParkRevealGate();
  private heldSince = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.element = document.createElement('div');
    this.element.className = 'park-veil';
    this.element.setAttribute('aria-hidden', 'true');
    this.element.hidden = true;
    const label = document.createElement('span');
    label.className = 'park-veil-label';
    label.textContent = 'Loading park…';
    this.element.append(label);
    canvas.after(this.element);
  }

  get held(): boolean {
    return this.gate.held;
  }

  hold(now: number): void {
    this.gate.hold(now);
    this.heldSince = now;
    this.element.hidden = false;
    this.element.classList.remove('park-veil-out');
    this.element.dataset.state = 'loading';
  }

  /**
   * Call after each world draw with whether sprite art is still loading or uploading and how many
   * sprites the frame drew. On reveal the veil records how long the park was held (`data-reveal-ms`),
   * the sprites drawn (`data-reveal-sprites`) and whether art was still pending (`data-timed-out`).
   */
  frame(now: number, artPending: boolean, sprites: number): void {
    if (!this.gate.frame(now, artPending)) return;
    this.element.dataset.state = 'ready';
    this.element.dataset.revealMs = String(Math.round(now - this.heldSince));
    this.element.dataset.revealSprites = String(sprites);
    this.element.dataset.timedOut = String(artPending);
    this.element.classList.add('park-veil-out');
    setTimeout(() => {
      if (!this.gate.held) this.element.hidden = true;
    }, VEIL_FADE_MS);
  }
}
