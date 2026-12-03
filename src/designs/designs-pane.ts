import { RIDE_CATALOG } from '../sim/rides/ride-types';
import { button, element, fileChooser } from '../ui/dom';
import { formatMoney } from '../ui/format';
import type { UiContext } from '../ui/ui-types';
import type { Snapshot } from '../worker/snapshot';
import { BUILTIN_DESIGNS } from './builtin';
import { DESIGN_EXTENSION, parseDesign } from './format';
import type { TrackDesign } from './format';
import { designsRevision, loadDesigns, removeDesign, saveDesign } from './library';
import { designCost, designRefusal } from './planner';

/**
 * Fills the New Ride window's Designs tab: the built-in blueprints and the player's saved designs,
 * each offered once research has unlocked its ride type. Picking one arms design placement.
 */
export function designsPane(
  pane: HTMLElement,
  ctx: UiContext,
): { update(snapshot: Snapshot): void } {
  const status = element('p', 'ui-help');
  status.setAttribute('role', 'status');
  const builtIn = element('div', 'design-list');
  const saved = element('div', 'design-list');
  const importer = fileChooser((file) => {
    void file.text().then((text) => {
      try {
        const design = parseDesign(text);
        const refusal = designRefusal(design);
        if (refusal) {
          status.textContent = refusal;
          return;
        }
        saveDesign(design);
        status.textContent = `${design.name} added to your designs.`;
      } catch (error) {
        status.textContent = (error as Error).message;
      }
    });
  }, DESIGN_EXTENSION);
  pane.append(
    element('p', 'ui-help', 'Pick a design, then tap a tile you own for its station.'),
    element('h3', 'design-heading', 'Starter designs'),
    builtIn,
    element('h3', 'design-heading', 'Your designs'),
    saved,
    button('Import design file', () => importer.click(), 'ui-button'),
    importer,
    status,
  );

  function row(design: TrackDesign, removable: boolean): HTMLElement {
    const ride = RIDE_CATALOG[design.rideType];
    const item = element('div', 'design-row');
    item.dataset.designRide = String(design.rideType);
    const cost = formatMoney(designCost(design));
    const build = button(
      `${design.name}`,
      () => ctx.actions.chooseDesign(design),
      'ui-button design-build',
    );
    build.setAttribute('aria-label', `Build ${design.name}, ${ride.name}, ${cost}`);
    item.append(
      build,
      element('span', 'design-meta', `${ride.name} · ${design.pieces.length} pieces · ${cost}`),
    );
    if (removable) {
      const remove = button(
        'Delete',
        () => {
          removeDesign(design.name);
          status.textContent = `${design.name} deleted.`;
        },
        'ui-button secondary',
      );
      remove.setAttribute('aria-label', `Delete ${design.name}`);
      item.append(remove);
    }
    return item;
  }

  builtIn.append(...BUILTIN_DESIGNS.map((design) => row(design, false)));
  let shownRevision = -1;

  return {
    update(snapshot) {
      if (shownRevision !== designsRevision()) {
        shownRevision = designsRevision();
        const designs = loadDesigns();
        saved.replaceChildren(
          ...(designs.length > 0
            ? designs.map((design) => row(design, true))
            : [
                element(
                  'p',
                  'ui-help',
                  'Save a finished coaster from its ride window to keep it here.',
                ),
              ]),
        );
      }
      const unlocked = snapshot.research.unlockedRides;
      for (const item of pane.querySelectorAll<HTMLElement>('[data-design-ride]'))
        item.hidden = unlocked[Number(item.dataset.designRide)] !== 1;
    },
  };
}
