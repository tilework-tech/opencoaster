import type { Camera, MapData } from '../../render/renderer';
import { LandResult, type LandEdit } from '../../sim/map/land-tool';
import {
  biomeLandEdit,
  biomeMaterialLabel,
  biomePaintRefusal,
  type HabitatAction,
} from '../../sim/zoo/habitat-actions';
import { LandOverlay } from '../../ui/land-overlay';
import { zooView } from '../../ui/zoo-data';
import type { SimClient } from '../../worker/sim-client';
import type { PlacementHover } from '../input';

export class BiomeBrushPreview {
  private readonly overlay: LandOverlay;
  private readonly tip: HTMLElement;
  private request: { map: MapData; key: string; edit: LandEdit } | null = null;

  constructor(
    parent: HTMLElement,
    private readonly sim: SimClient,
  ) {
    this.overlay = new LandOverlay(parent);
    this.tip = document.createElement('div');
    this.tip.className = 'land-tip biome-brush-tip';
    this.tip.hidden = true;
    parent.append(this.tip);
  }

  update(
    action: HabitatAction | null,
    hover: PlacementHover | null,
    camera: Camera,
    viewport: { width: number; height: number },
  ): void {
    const { map, latest, landPreview } = this.sim;
    if (!action || !hover || !map || !latest?.scenario.zooEnabled) {
      if (this.request) {
        this.request = null;
        this.sim.clearLandPreview();
        this.overlay.clear();
        this.tip.hidden = true;
      }
      return;
    }
    const key = `${action.x0}:${action.y0}:${action.x1}:${action.y1}:${action.material}`;
    if (this.request?.map !== map || this.request.key !== key) {
      if (this.request && this.request.map !== map) this.overlay.clear();
      const edit = biomeLandEdit(action);
      this.request = { map, key, edit };
      this.sim.previewLand(edit);
    }
    const plan = landPreview?.edit === this.request.edit ? landPreview.plan : null;
    const result = plan?.result ?? LandResult.Ok;
    const refused = result !== LandResult.Ok && result !== LandResult.NoChange;
    this.overlay.draw({
      map,
      camera,
      viewport,
      selection: { ...this.request.edit, corners: 0b1111 },
      plan: result === LandResult.NoChange ? null : plan,
      showWholeSelection: true,
    });

    const zoo = zooView(latest);
    const exhibitId = zoo?.exhibitOf[hover.tile[1] * map.width + hover.tile[0]];
    const exhibit = exhibitId ? zoo?.exhibits.find(({ id }) => id === exhibitId) : undefined;
    let text =
      result === LandResult.Ok
        ? `Paint ${biomeMaterialLabel(action.material)}`
        : biomePaintRefusal(result);
    if (!refused && exhibit) {
      text += ` · ${exhibit.name}`;
      if (exhibit.suitability !== undefined)
        text += ` · ${Math.round(exhibit.suitability / 10)}% suitability`;
    }
    if (this.tip.textContent !== text) this.tip.textContent = text;
    this.tip.classList.toggle('land-tip-bad', refused);
    this.tip.style.left = `${Math.max(4, Math.min(window.innerWidth - 284, hover.clientX + 14))}px`;
    this.tip.style.top = `${Math.max(4, Math.min(window.innerHeight - 58, hover.clientY + 14))}px`;
    this.tip.hidden = false;
  }

  dispose(): void {
    this.overlay.clear();
    this.tip.remove();
  }
}
