import { barrierResearchId, speciesResearchId } from '../../sim/research/zoo-research';
import { isZooTool } from '../../app/tools/zoo-tools';
import type { ZooTool, ZooToolSettings } from '../../app/tools/zoo-tools';
import { TERRAIN_MATERIALS } from '../../sim/map/styles';
import { AnimalFlag } from '../../sim/zoo/animal-store';
import { BARRIER_CATALOG } from '../../sim/zoo/barriers';
import { Biome, scoreHabitat } from '../../sim/zoo/habitat';
import type { HabitatBand, HabitatComposition, HabitatRequirements } from '../../sim/zoo/habitat';
import type { ZooAction } from '../../sim/zoo/commands';
import { AnimalInfo } from '../../worker/animal-snapshot';
import type { Snapshot } from '../../worker/snapshot';
import { button, element, gauge, setText, statRow } from '../dom';
import { formatMoney } from '../format';
import { liveViewport } from '../live-viewport';
import type { UiContext, WindowController } from '../ui-types';
import { animalDetail, animalName, animalSlot, animalSpecies, zooView } from '../zoo-data';
import type { ZooExhibitView, ZooSpecies } from '../zoo-data';

const ZOO_TOOLS = [
  ['zoo-barrier', 'Barrier'],
  ['zoo-gate', 'Gate'],
  ['zoo-biome', 'Biome brush'],
  ['zoo-inspect', 'Inspect exhibit'],
] as const satisfies readonly (readonly [ZooTool | 'zoo-inspect', string])[];

function actionButton(label: string, run: () => void): HTMLButtonElement {
  return button(label, run, 'ui-button');
}

function submit(ctx: UiContext, action: ZooAction): void {
  ctx.actions.command({ type: 'zoo', action });
}

function picker(pane: HTMLElement, name: string): HTMLSelectElement {
  const label = element('label', 'zoo-picker', name);
  const select = element('select');
  label.append(select);
  pane.append(label);
  return select;
}

interface Choice {
  id: number;
  name: string;
}

function syncChoices(select: HTMLSelectElement, choices: readonly Choice[]): void {
  select.disabled = choices.length === 0;
  if (
    choices.length === select.options.length &&
    choices.every(
      (choice, index) =>
        select.options[index]?.value === String(choice.id) &&
        select.options[index]?.textContent === choice.name,
    )
  )
    return;
  const value = select.value;
  select.replaceChildren(...choices.map(({ id, name }) => new Option(name, String(id))));
  if (choices.some(({ id }) => String(id) === value)) select.value = value;
}

function choiceId(select: HTMLSelectElement): number | null {
  return select.value === '' ? null : Number(select.value);
}

function syncLinks(
  root: HTMLElement,
  choices: readonly Choice[],
  open: (id: number) => void,
): void {
  if (
    choices.length === root.children.length &&
    choices.every(
      ({ id, name }, index) =>
        (root.children[index] as HTMLElement).dataset.id === String(id) &&
        root.children[index]?.textContent === name,
    )
  )
    return;
  root.replaceChildren(
    ...choices.map(({ id, name }) => {
      const link = actionButton(name, () => open(id));
      link.dataset.id = String(id);
      return link;
    }),
  );
}

export function openZooTools(
  ctx: UiContext,
  settings: ZooToolSettings,
  overlay: { enabled: boolean },
): WindowController {
  const { window: win } = ctx.windows.open({
    id: 'zoo',
    title: 'Zoo tools',
    kind: 'tool',
    width: 310,
    onClose: () => {
      const tool = ctx.currentTool();
      if (isZooTool(tool) || tool === 'zoo-inspect') ctx.chooseTool('select');
    },
  });
  const pane = win.pane();
  const tools = element('div', 'zoo-actions');
  const controls = element('div', 'zoo-tool-settings');
  const toolButtons = ZOO_TOOLS.map(([tool, label]) =>
    actionButton(label, () => {
      ctx.chooseTool(ctx.currentTool() === tool ? 'select' : tool);
      updateTool();
    }),
  );
  tools.append(...toolButtons);
  pane.append(tools, controls);
  const barrier = picker(controls, 'Barrier type');
  const barrierChoices = BARRIER_CATALOG.map(({ id, name, cost }) => ({
    id,
    name: `${name} (${formatMoney(cost)})`,
  }));
  function updateBarriers(locked: readonly number[]) {
    syncChoices(
      barrier,
      barrierChoices.filter(({ id }) => !locked.includes(barrierResearchId(id))),
    );
    if (settings.barrierId !== null) barrier.value = String(settings.barrierId);
    if (barrier.selectedIndex < 0 && barrier.options.length) barrier.selectedIndex = 0;
    settings.barrierId = choiceId(barrier);
  }
  updateBarriers([]);
  const removeBarrier = element('input');
  removeBarrier.type = 'checkbox';
  removeBarrier.checked = settings.removeBarrier;
  const removeLabel = element('label', 'zoo-picker', 'Remove barriers');
  removeLabel.append(removeBarrier);
  controls.append(removeLabel);
  const gate = picker(controls, 'Gate action');
  gate.append(
    new Option('Add or close gate', 'closed'),
    new Option('Open gate', 'open'),
    new Option('Remove gate', 'remove'),
  );
  gate.value = settings.gate;
  const material = picker(controls, 'Biome material');
  material.append(...TERRAIN_MATERIALS.map(({ id, label }) => new Option(label, String(id))));
  material.value = String(settings.material);
  barrier.addEventListener('change', () => {
    settings.barrierId = choiceId(barrier);
  });
  removeBarrier.addEventListener('change', () => {
    settings.removeBarrier = removeBarrier.checked;
  });
  gate.addEventListener('change', () => {
    settings.gate = gate.value as ZooToolSettings['gate'];
  });
  material.addEventListener('change', () => {
    settings.material = Number(material.value);
  });

  const overlayButton = actionButton('Habitat overlay', () => {
    overlay.enabled = !overlay.enabled;
    updateOverlay();
  });
  const legend = element(
    'p',
    'ui-help',
    'Red indicates low suitability. Green indicates high suitability.',
  );
  const exhibits = element('div', 'zoo-actions');
  const animals = element('div', 'zoo-actions');
  const exhibitNote = element('p', 'ui-help');
  pane.append(
    overlayButton,
    legend,
    actionButton('Buy animal', () => ctx.openWindow('buy-animal')),
    element('h3', 'zoo-heading', 'Exhibits'),
    exhibitNote,
    exhibits,
    element('h3', 'zoo-heading', 'Animals'),
    animals,
  );

  function updateTool(): void {
    const tool = ctx.currentTool();
    for (const [index, [mode]] of ZOO_TOOLS.entries())
      toolButtons[index]!.setAttribute('aria-pressed', String(mode === tool));
    barrier.parentElement!.hidden = tool !== 'zoo-barrier';
    removeLabel.hidden = tool !== 'zoo-barrier';
    gate.parentElement!.hidden = tool !== 'zoo-gate';
    material.parentElement!.hidden = tool !== 'zoo-biome';
  }

  function updateOverlay(): void {
    overlayButton.setAttribute('aria-pressed', String(overlay.enabled));
    legend.hidden = !overlay.enabled;
  }

  updateTool();
  updateOverlay();
  return {
    update(snapshot) {
      const data = zooView(snapshot);
      updateBarriers(data?.lockedResearchIds ?? []);
      setText(
        exhibitNote,
        data
          ? data.exhibits.length
            ? ''
            : 'Build an enclosure to create an exhibit.'
          : 'Exhibit data unavailable.',
      );
      exhibitNote.hidden = !!data?.exhibits.length;
      syncLinks(exhibits, data?.exhibits ?? [], (id) => ctx.openWindow(`exhibit-${id}`));
      syncLinks(animals, snapshot ? animalChoices(snapshot) : [], (id) =>
        ctx.openWindow(`animal-${id}`),
      );
      updateTool();
    },
  };
}

function animalChoices(snapshot: Snapshot, exhibitId?: number): Choice[] {
  const choices: Choice[] = [];
  for (let slot = 0; slot < snapshot.animals.count; slot++) {
    if (exhibitId !== undefined && animalDetail(snapshot, slot, AnimalInfo.Exhibit) !== exhibitId)
      continue;
    choices.push({ id: snapshot.animalIds[slot]!, name: animalName(snapshot, slot) });
  }
  return choices.sort((a, b) => a.id - b.id);
}

function percent(thousandths: number): string {
  return `${Math.round(thousandths) / 10}%`;
}

function bandTarget([min, max]: HabitatBand): string {
  return min === max ? percent(min) : `${Math.round(min) / 10}–${percent(max)}`;
}

interface Requirement {
  label: string;
  target: string;
  current?: string;
}

const EMPTY_HABITAT: HabitatComposition = {
  area: 0,
  terrain: {},
  water: 0,
  foliage: {},
  rocks: 0,
  shelterCapacity: 0,
  enrichment: 0,
  minElevation: 0,
  maxElevation: 0,
};

const BIOME_NAMES: Readonly<Partial<Record<number, string>>> = {
  [Biome.Savanna]: 'Savanna',
  [Biome.Rainforest]: 'Rainforest',
  [Biome.Tundra]: 'Tundra',
  [Biome.Desert]: 'Desert',
  [Biome.Wetland]: 'Wetland',
};

function habitatRequirements(
  habitat: HabitatRequirements,
  composition?: HabitatComposition,
  residents = 1,
): Requirement[] {
  return scoreHabitat(composition ?? EMPTY_HABITAT, habitat, residents).factors.map((factor) => {
    const { kind, current, target } = factor;
    if (kind === 'terrain' || kind === 'foliage' || kind === 'water') {
      const label =
        kind === 'terrain'
          ? (TERRAIN_MATERIALS.find(({ id }) => id === factor.id)?.label ?? `Terrain ${factor.id}`)
          : kind === 'foliage'
            ? `${BIOME_NAMES[factor.id ?? 0] ?? `Biome ${factor.id}`} foliage`
            : 'Water';
      return {
        label,
        target: bandTarget(target),
        current: composition ? percent(current) : undefined,
      };
    }
    const labels = { rocks: 'Rocks', shelter: 'Shelter capacity', area: 'Space' };
    const unit = kind === 'area' ? ' tiles' : '';
    return {
      label: labels[kind],
      target: `≥ ${target[0]}${unit}`,
      current: composition ? `${current}${unit}` : undefined,
    };
  });
}

function renderRequirements(root: HTMLElement, requirements: readonly Requirement[]): void {
  const rows = requirements.map(
    ({ label, target, current }) =>
      [label, current === undefined ? target : `${current} / ${target}`] as const,
  );
  if (
    rows.length === root.children.length &&
    rows.every(
      ([label, value], index) =>
        root.children[index]?.firstElementChild?.textContent === label &&
        root.children[index]?.lastElementChild?.textContent === value,
    )
  )
    return;
  root.replaceChildren(...rows.map(([label, value]) => statRow(label, value).row));
}

export function openBuyAnimal(
  ctx: UiContext,
  id: string,
  initialExhibit?: number,
): WindowController {
  const { window: win } = ctx.windows.open({ id, title: 'Buy animal', kind: 'park', width: 340 });
  const pane = win.pane();
  const species = picker(pane, 'Species');
  species.size = 6;
  const exhibit = picker(pane, 'Exhibit');
  const details = element('div');
  const note = element('p', 'ui-help');
  const buy = actionButton('Buy', () => {
    const speciesId = choiceId(species);
    const exhibitId = choiceId(exhibit);
    if (speciesId !== null && exhibitId !== null)
      submit(ctx, { type: 'buyAnimal', speciesId, exhibitId });
  });
  pane.append(details, note, buy);
  let selectedExhibit = initialExhibit;
  let latest: Snapshot | null = null;
  const refresh = () => {
    const data = zooView(latest);
    syncChoices(
      species,
      (data?.species ?? []).filter(
        ({ id }) => !data?.lockedResearchIds?.includes(speciesResearchId(id)),
      ),
    );
    if (species.selectedIndex < 0 && species.options.length) species.selectedIndex = 0;
    const destinations = (data?.exhibits ?? []).filter(
      ({ open, quarantined }) => !open && !quarantined,
    );
    syncChoices(exhibit, destinations);
    if (selectedExhibit === undefined) selectedExhibit = choiceId(exhibit) ?? undefined;
    else exhibit.value = String(selectedExhibit);
    const selected = data?.species.find(({ id }) => id === choiceId(species));
    buy.disabled =
      !selected || choiceId(exhibit) === null || (latest?.park.cash ?? 0) < selected.price;
    setText(
      note,
      !selected
        ? 'No species available.'
        : choiceId(exhibit) === null
          ? destinations.length
            ? 'Choose an exhibit for this animal.'
            : 'Build a closed exhibit before buying an animal.'
          : buy.disabled
            ? 'Insufficient park funds.'
            : '',
    );
    note.hidden = !note.textContent;
    renderRequirements(
      details,
      selected
        ? [
            { label: 'Price', target: formatMoney(selected.price) },
            { label: 'Diet', target: selected.diet },
            { label: 'Group size', target: selected.groupSize.join('–') },
            {
              label: 'Barrier',
              target: `Height ≥ ${selected.barrier.height}, strength ≥ ${selected.barrier.strength}${selected.barrier.climbProof ? ', climb-proof' : ''}`,
            },
            ...habitatRequirements(selected.habitat),
          ]
        : [],
    );
  };
  species.addEventListener('change', refresh);
  exhibit.addEventListener('change', () => {
    selectedExhibit = choiceId(exhibit) ?? undefined;
    refresh();
  });
  refresh();
  return {
    update(snapshot) {
      latest = snapshot;
      refresh();
    },
  };
}

export function openExhibit(
  ctx: UiContext,
  exhibitId: number,
  initial: ZooExhibitView | undefined,
): WindowController {
  const { window: win } = ctx.windows.open({
    id: `exhibit-${exhibitId}`,
    title: initial?.name ?? `Exhibit ${exhibitId}`,
    kind: 'park',
    width: 372,
  });
  const pane = win.pane();
  const summary = element('div');
  const animals = element('div', 'zoo-actions');
  const heading = element('h3', 'zoo-heading', 'Habitat (current / target)');
  const details = element('div');
  const keepers = picker(pane, 'Keeper');
  let current: ZooExhibitView | undefined;
  const assign = actionButton('Assign keeper', () => {
    const staffId = choiceId(keepers);
    if (staffId === null || !current) return;
    submit(ctx, {
      type: 'assignKeeper',
      staffId,
      exhibitId,
      assigned: !current.keeperIds.includes(staffId),
    });
  });
  const updateAssignment = () => {
    const staffId = choiceId(keepers);
    assign.disabled = !current || staffId === null;
    setText(
      assign,
      staffId !== null && current?.keeperIds.includes(staffId)
        ? 'Unassign keeper'
        : 'Assign keeper',
    );
  };
  keepers.addEventListener('change', updateAssignment);
  const buy = actionButton('Buy animal', () => ctx.openWindow(`buy-animal-${exhibitId}`));
  pane.prepend(summary, element('h3', 'zoo-heading', 'Animals'), animals, buy, heading, details);
  pane.append(assign);
  return {
    update(snapshot) {
      const data = zooView(snapshot);
      current = data?.exhibits.find(({ id }) => id === exhibitId);
      const title = current?.name ?? `Exhibit ${exhibitId}`;
      win.setTitle(title);
      win.root.setAttribute('aria-label', title);
      const species = new Map<number, { definition: ZooSpecies; residents: number }>();
      if (current && snapshot) {
        for (let slot = 0; slot < snapshot.animals.count; slot++) {
          if (animalDetail(snapshot, slot, AnimalInfo.Exhibit) !== exhibitId) continue;
          const id = animalSpecies(snapshot, slot);
          const existing = species.get(id);
          if (existing) existing.residents++;
          else {
            const definition = data?.species.find((entry) => entry.id === id);
            if (definition) species.set(id, { definition, residents: 1 });
          }
        }
      }
      renderRequirements(
        summary,
        current
          ? [
              { label: 'Area', target: `${current.area} tiles` },
              ...(current.open ? [{ label: 'Status', target: 'Open enclosure' }] : []),
              {
                label: 'Suitability',
                target:
                  current.suitability === undefined ? 'Unavailable' : percent(current.suitability),
              },
              { label: 'Waste', target: current.waste?.toString() ?? 'Unavailable' },
              { label: 'Food stock', target: current.food?.toString() ?? 'Unavailable' },
              {
                label: 'Donations',
                target:
                  current.donations === undefined ? 'Unavailable' : formatMoney(current.donations),
              },
              { label: 'Assigned keepers', target: String(current.keeperIds.length) },
            ]
          : [{ label: 'Status', target: 'Exhibit unavailable' }],
      );
      syncLinks(animals, snapshot ? animalChoices(snapshot, exhibitId) : [], (id) =>
        ctx.openWindow(`animal-${id}`),
      );
      const breakdown = [...species.values()].flatMap(({ definition, residents }) => [
        { label: 'Species', target: definition.name },
        ...habitatRequirements(definition.habitat, current?.composition, residents),
      ]);
      renderRequirements(
        details,
        breakdown.length
          ? breakdown
          : [{ label: 'Targets', target: 'Add an animal to compare habitat requirements.' }],
      );
      syncChoices(
        keepers,
        (data?.keepers ?? []).map(({ id, name }) => ({
          id,
          name: current?.keeperIds.includes(id) ? `${name} (assigned)` : name,
        })),
      );
      updateAssignment();
      buy.disabled = !current || current.open === true || current.quarantined === true;
    },
  };
}

const ANIMAL_METERS = [
  ['Happiness', AnimalInfo.Happiness],
  ['Health', AnimalInfo.Health],
  ['Stress', AnimalInfo.Stress],
  ['Hunger', AnimalInfo.Hunger],
  ['Thirst', AnimalInfo.Thirst],
  ['Rest', AnimalInfo.Rest],
  ['Social', AnimalInfo.Social],
  ['Space', AnimalInfo.Space],
  ['Privacy', AnimalInfo.Privacy],
  ['Enrichment', AnimalInfo.Enrichment],
] as const;

export function openAnimal(ctx: UiContext, animalId: number): WindowController {
  const { window: win } = ctx.windows.open({
    id: `animal-${animalId}`,
    title: 'Animal',
    kind: 'guest',
    width: 320,
  });
  const pane = win.pane();
  const name = element('h3', 'zoo-heading');
  const info = element('div');
  const view = liveViewport(`animal:${animalId}`, 'Live animal view');
  view.hidden = true;
  const meters = ANIMAL_METERS.map(([label, column]) => ({ ...gauge(label), column }));
  const follow = actionButton('Follow', () => {
    view.hidden = !view.hidden;
    follow.setAttribute('aria-pressed', String(!view.hidden));
  });
  follow.setAttribute('aria-pressed', 'false');
  const sell = actionButton('Sell animal', () => submit(ctx, { type: 'adoptOutAnimal', animalId }));
  const actions = element('div', 'zoo-actions');
  actions.append(follow, sell);
  pane.append(name, view, actions, info, ...meters.map(({ row }) => row));
  const destination = picker(pane, 'Capture destination');
  const capture = actionButton('Capture animal', () => {
    const exhibitId = choiceId(destination);
    if (exhibitId !== null) submit(ctx, { type: 'captureAnimal', animalId, exhibitId });
  });
  pane.append(capture);
  return {
    update(snapshot) {
      const slot = snapshot ? animalSlot(snapshot, animalId) : -1;
      if (!snapshot || slot < 0) {
        setText(name, 'Animal unavailable');
        view.hidden = true;
        follow.setAttribute('aria-pressed', 'false');
        actions.hidden = info.hidden = destination.parentElement!.hidden = capture.hidden = true;
        for (const { row } of meters) row.hidden = true;
        return;
      }
      setText(name, animalName(snapshot, slot));
      actions.hidden = info.hidden = false;
      const detail = (column: AnimalInfo) => animalDetail(snapshot, slot, column);
      for (const { row, set, column } of meters) {
        row.hidden = false;
        const fraction = detail(column) / 255;
        set(fraction, `${Math.round(fraction * 100)}%`);
      }
      const data = zooView(snapshot);
      const flags = detail(AnimalInfo.Flags);
      const age = detail(AnimalInfo.AgeDays);
      const species = data?.species.find(({ id }) => id === animalSpecies(snapshot, slot));
      const pregnancy = data?.pregnancyTicks?.[animalId] ?? 0;
      const breeding =
        pregnancy > 0
          ? 'Pregnant'
          : flags & AnimalFlag.Juvenile || (species && age < species.maturityAgeDays)
            ? 'Immature'
            : data?.pregnancyTicks
              ? 'Adult'
              : 'Unavailable';
      const exhibitId = detail(AnimalInfo.Exhibit);
      renderRequirements(info, [
        { label: 'Age', target: `${age} days` },
        { label: 'Condition', target: flags & AnimalFlag.Sick ? 'Sick' : 'No illness reported' },
        { label: 'Breeding', target: breeding },
        {
          label: 'Exhibit',
          target:
            data?.exhibits.find(({ id }) => id === exhibitId)?.name ??
            (exhibitId ? `Exhibit ${exhibitId}` : 'Outside an exhibit'),
        },
      ]);
      syncChoices(destination, data?.exhibits ?? []);
      destination.parentElement!.hidden = capture.hidden = exhibitId !== 0;
      capture.disabled = choiceId(destination) === null;
    },
  };
}
