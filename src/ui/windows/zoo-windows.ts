import { barrierResearchId, speciesResearchId } from '../../sim/research/zoo-research';
import { isZooTool } from '../../app/tools/zoo-tools';
import type { ZooTool, ZooToolSettings } from '../../app/tools/zoo-tools';
import { FeedbackDomain } from '../../sim/core/feedback';
import { ZooResult } from '../../sim/zoo/action';
import { AnimalResult } from '../../sim/zoo/animal-actions';
import { TERRAIN_MATERIALS } from '../../sim/map/styles';
import { AnimalPoseState } from '../../sim/zoo/animal-presentation';
import { animalState } from '../../render/animal-art';
import { AnimalFlag, animalHealthStatus } from '../../sim/zoo/animal-store';
import { BARRIER_CATALOG } from '../../sim/zoo/barriers';
import type { BarrierIssue } from '../../sim/zoo/barriers';
import { speciesPairing } from '../../sim/zoo/species';
import { Biome, scoreHabitat } from '../../sim/zoo/habitat';
import type { HabitatBand, HabitatComposition, HabitatRequirements } from '../../sim/zoo/habitat';
import type { ZooAction } from '../../sim/zoo/commands';
import { AnimalInfo } from '../../worker/animal-snapshot';
import { SNAPSHOT_STRIDE } from '../../worker/snapshot';
import type { Snapshot } from '../../worker/snapshot';
import { button, element, gauge, setText, statRow } from '../dom';
import { formatMoney } from '../format';
import { icon } from '../icons';
import { entityViewport, exhibitViewport } from './viewport-window';
import type { UiContext, WindowController } from '../ui-types';
import { animalDetail, animalName, animalSlot, animalSpecies, zooView } from '../zoo-data';
import type { ZooExhibitView, ZooSpecies } from '../zoo-data';

const BUILD_TOOLS = [
  [
    'zoo-barrier',
    'Barrier',
    'Barrier',
    'barrier',
    'Place barriers along tile edges to close the exhibit.',
  ],
  [
    'zoo-gate',
    'Gate',
    'Gate',
    'zooGate',
    'Turn a barrier edge into a keeper gate facing a regular path.',
  ],
  [
    'zoo-biome',
    'Biome brush',
    'Biome',
    'biomeBrush',
    'Paint terrain to match the species’ habitat.',
  ],
  [
    'zoo-inspect',
    'Inspect exhibit',
    'Inspect',
    'locate',
    'Select the inside of a closed exhibit to inspect it.',
  ],
] as const satisfies readonly (readonly [
  ZooTool | 'zoo-inspect',
  string,
  string,
  Parameters<typeof icon>[0],
  string,
])[];

function toolTile(
  picture: Parameters<typeof icon>[0],
  label: string,
  caption: string,
  hint: string,
  run: () => void,
  extraClass = '',
): HTMLButtonElement {
  const control = button('', run, `ui-button icon-tile${extraClass ? ` ${extraClass}` : ''}`);
  control.setAttribute('aria-label', label);
  control.title = hint;
  control.append(icon(picture, 24), element('span', 'icon-tile-caption', caption));
  return control;
}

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
  badges?: readonly AnimalBadge[];
}

type AnimalBadge = 'Baby' | 'Sick' | 'Injured' | 'Escaped';

function renderAnimalBadges(badges: readonly AnimalBadge[]): (string | HTMLElement)[] {
  return badges.flatMap((badge) => [
    ' ',
    element('span', badge === 'Baby' ? 'zoo-badge' : 'zoo-badge zoo-badge-alert', badge),
  ]);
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
      ({ id }, index) => (root.children[index] as HTMLElement).dataset.id === String(id),
    )
  ) {
    choices.forEach(({ name, badges = [] }, index) => {
      const link = root.children[index];
      if (link.textContent !== [name, ...badges].join(' ')) {
        link.replaceChildren(name, ...renderAnimalBadges(badges));
      }
    });
    return;
  }
  root.replaceChildren(
    ...choices.map(({ id, name, badges = [] }) => {
      const link = actionButton(name, () => open(id));
      link.dataset.id = String(id);
      link.append(...renderAnimalBadges(badges));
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
    kind: 'zoo',
    width: 286,
    onClose: () => {
      const tool = ctx.currentTool();
      if (isZooTool(tool) || tool === 'zoo-inspect') ctx.chooseTool('select');
    },
  });
  const pane = win.pane();
  const tools = element('div', 'zoo-tool-grid');
  const controls = element('div', 'zoo-tool-settings');
  const toolButtons = BUILD_TOOLS.map(([tool, label, caption, picture, hint]) =>
    toolTile(picture, label, caption, hint, () => {
      const next = ctx.currentTool() === tool ? 'select' : tool;
      ctx.chooseTool(next);
      updateTool();
      if (ctx.windows.mobile && next !== 'select') {
        win.setCollapsedSummary(`Zoo · ${label}`);
        win.setCollapsed(true);
      }
    }),
  );
  const steps = element('ol', 'zoo-steps');
  steps.hidden = true;
  for (const [label, hint] of [
    ['Enclose', 'Close a loop with barriers.'],
    ['Add a gate', 'Face a closed keeper gate onto a regular footpath.'],
    ['Buy an animal', 'Choose a species and its exhibit.'],
    ['Care for it', 'Match its biome, add a feeder and enrichment, and assign a Zookeeper.'],
  ]) {
    const step = element('li');
    step.append(element('strong', undefined, label), document.createTextNode(` ${hint}`));
    steps.append(step);
  }
  const habitatFeatures = toolTile(
    'scenery',
    'Habitat features',
    'Habitat',
    'Place habitat foliage, feeders, and enrichment.',
    () => ctx.openWindow('habitat-features'),
  );
  const buyAnimal = toolTile(
    'zoo',
    'Buy animal',
    'Buy',
    'Browse species and buy an animal for a closed exhibit.',
    () => ctx.openWindow('buy-animal'),
    'build-primary',
  );
  const overlayButton = toolTile(
    'habitatOverlay',
    'Habitat overlay',
    'Overlay',
    'Toggle exhibit habitat suitability heatmap on the map.',
    () => {
      overlay.enabled = !overlay.enabled;
      updateOverlay();
    },
  );
  const helpToggle = toolTile(
    'help',
    'Exhibit guide',
    'Guide',
    'Toggle the 4-step guide for building an exhibit.',
    () => {
      const open = steps.hidden;
      steps.hidden = !open;
      helpToggle.setAttribute('aria-expanded', String(open));
      helpToggle.setAttribute('aria-pressed', String(open));
    },
  );
  helpToggle.setAttribute('aria-expanded', 'false');
  helpToggle.setAttribute('aria-pressed', 'false');
  tools.append(...toolButtons, habitatFeatures, buyAnimal, overlayButton, helpToggle);
  pane.append(tools, steps, controls);
  const barrier = picker(controls, 'Barrier type');
  const barrierChoices = BARRIER_CATALOG.map(
    ({ id, name, cost, strength, height, climbProof, guestOnly }) => ({
      id,
      name: guestOnly
        ? `${name} · Guests only · ${formatMoney(cost)}`
        : `${name} · Strength ${strength} · ${formatMoney(cost)}`,
      details: guestOnly
        ? 'Decorative rails do not contain animals.'
        : `Strength ${strength} · Height ${height} · ${climbProof ? 'Climb-proof' : 'Climbable'}. Barriers lose strength as they wear.`,
    }),
  );
  const barrierDetails = element('p', 'ui-help');
  controls.append(barrierDetails);
  function updateBarriers(locked: readonly number[]) {
    syncChoices(
      barrier,
      barrierChoices.filter(({ id }) => !locked.includes(barrierResearchId(id))),
    );
    if (settings.barrierId !== null) barrier.value = String(settings.barrierId);
    if (barrier.selectedIndex < 0 && barrier.options.length) barrier.selectedIndex = 0;
    settings.barrierId = choiceId(barrier);
    setText(
      barrierDetails,
      barrierChoices.find(({ id }) => id === settings.barrierId)?.details ??
        'Research a barrier before building.',
    );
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
    setText(
      barrierDetails,
      barrierChoices.find(({ id }) => id === settings.barrierId)?.details ?? '',
    );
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

  const legend = element(
    'p',
    'ui-help',
    'Red indicates low suitability. Green indicates high suitability.',
  );
  const exhibits = element('div', 'zoo-actions');
  const animals = element('div', 'zoo-actions');
  const exhibitNote = element('p', 'ui-help');
  const animalNote = element('p', 'ui-help', 'Animals you buy appear here.');
  const escapeWarning = element('p', 'purchase-note purchase-warning');
  escapeWarning.setAttribute('role', 'status');
  escapeWarning.hidden = true;
  pane.append(
    legend,
    element('h3', 'zoo-heading', 'Exhibits'),
    exhibitNote,
    exhibits,
    element('h3', 'zoo-heading', 'Animals'),
    animalNote,
    escapeWarning,
    animals,
  );

  function updateTool(): void {
    const tool = ctx.currentTool();
    for (const [index, [mode]] of BUILD_TOOLS.entries())
      toolButtons[index]!.setAttribute('aria-pressed', String(mode === tool));
    barrier.parentElement!.hidden = tool !== 'zoo-barrier';
    barrierDetails.hidden = tool !== 'zoo-barrier';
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
            : 'An exhibit appears here when the barrier loop is closed.'
          : 'Exhibit data unavailable.',
      );
      exhibitNote.hidden = !!data?.exhibits.length;
      syncLinks(exhibits, data?.exhibits ?? [], (id) => ctx.openWindow(`exhibit-${id}`));
      const choices = snapshot ? animalChoices(snapshot) : [];
      animalNote.hidden = choices.length > 0;
      let escaped = 0;
      if (snapshot) {
        for (let slot = 0; slot < snapshot.animals.count; slot++) {
          if (animalDetail(snapshot, slot, AnimalInfo.Exhibit) === 0) escaped++;
        }
      }
      escapeWarning.hidden = escaped === 0;
      setText(
        escapeWarning,
        escaped
          ? `${escaped} escaped ${escaped === 1 ? 'animal' : 'animals'}. Secure the enclosure, then open the animal’s window to recapture it.`
          : '',
      );
      syncLinks(animals, choices, (id) => ctx.openWindow(`animal-${id}`));
      updateTool();
    },
  };
}

function animalChoices(snapshot: Snapshot, exhibitId?: number): Choice[] {
  const choices: Choice[] = [];
  for (let slot = 0; slot < snapshot.animals.count; slot++) {
    if (exhibitId !== undefined && animalDetail(snapshot, slot, AnimalInfo.Exhibit) !== exhibitId)
      continue;
    choices.push({
      id: snapshot.animalIds[slot]!,
      name: animalName(snapshot, slot),
      badges: exhibitId === undefined ? undefined : animalBadges(snapshot, slot),
    });
  }
  return choices.sort((a, b) => a.id - b.id);
}

function animalBadges(snapshot: Snapshot, slot: number): AnimalBadge[] {
  const flags = animalDetail(snapshot, slot, AnimalInfo.Flags);
  const condition = animalHealthStatus(flags, animalDetail(snapshot, slot, AnimalInfo.Health));
  const badges: AnimalBadge[] = [];
  if (flags & AnimalFlag.Juvenile) badges.push('Baby');
  if (condition) badges.push(condition);
  if (animalDetail(snapshot, slot, AnimalInfo.Exhibit) === 0) badges.push('Escaped');
  return badges;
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

function exhibitPairingWarning(snapshot: Snapshot, species: ZooSpecies, exhibitId: number): string {
  const data = zooView(snapshot);
  let warning = '';
  for (let slot = 0; slot < snapshot.animals.count; slot++) {
    if (animalDetail(snapshot, slot, AnimalInfo.Exhibit) !== exhibitId) continue;
    const resident = data?.species.find(({ id }) => id === animalSpecies(snapshot, slot));
    if (!resident) continue;
    const pairing = speciesPairing(species, resident);
    if (pairing === 'incompatible') {
      return `${species.name} cannot share an exhibit with ${resident.name}. Choose a separate exhibit.`;
    }
    if (pairing === 'predation' && !warning) {
      const [hunter, prey] =
        species.predation === 'hunter' ? [species, resident] : [resident, species];
      warning = `${hunter.name} can hunt ${prey.name} in this exhibit. Use separate exhibits to keep prey safe.`;
    }
  }
  return warning;
}

export function openBuyAnimal(
  ctx: UiContext,
  id: string,
  initialExhibit?: number,
): WindowController {
  const { window: win } = ctx.windows.open({ id, title: 'Buy animal', kind: 'zoo', width: 360 });
  const pane = win.pane();
  const species = picker(pane, 'Species');
  species.size = 6;
  const card = element('div', 'species-card');
  const name = element('h3', 'species-name');
  const facts = element('div', 'species-facts');
  const details = element('details', 'species-details');
  const requirements = element('div');
  details.append(element('summary', undefined, 'Habitat and care requirements'), requirements);
  card.append(name, facts, details);
  pane.append(card);
  const exhibit = picker(pane, 'Exhibit');
  const note = element('p', 'purchase-note');
  note.setAttribute('role', 'status');
  let selectedExhibit = initialExhibit;
  let latest: Snapshot | null = null;
  let feedbackSeq: number | undefined;
  let refusal = '';
  const buy = actionButton('Buy', () => {
    const speciesId = choiceId(species);
    const exhibitId = choiceId(exhibit);
    if (speciesId === null || exhibitId === null) return;
    refusal = '';
    feedbackSeq = latest?.feedback.seq;
    refresh();
    submit(ctx, { type: 'buyAnimal', speciesId, exhibitId });
  });
  buy.classList.add('build-primary');
  pane.append(note, buy);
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
    const destination = choiceId(exhibit);
    const unavailable = destination === null;
    const affordable = selected && (latest?.park.cash ?? 0) >= selected.price;
    buy.disabled = unavailable || !affordable;
    const warning =
      selected && latest && destination !== null
        ? exhibitPairingWarning(latest, selected, destination)
        : '';
    setText(
      note,
      refusal ||
        (!selected
          ? 'Research a species to make it available for purchase.'
          : unavailable
            ? destinations.length
              ? 'Choose a closed exhibit from the list.'
              : 'Close a loop with barriers and leave dry ground inside to create an exhibit.'
            : !affordable
              ? 'Insufficient park funds.'
              : warning || 'The animal will be placed inside the selected exhibit.'),
    );
    note.classList.toggle('purchase-warning', !!(refusal || warning) || buy.disabled);
    card.hidden = !selected;
    if (!selected) return;
    setText(name, selected.name);
    const biomes = Object.keys(selected.habitat.foliage ?? {}).map((id) => BIOME_NAMES[Number(id)]);
    renderRequirements(facts, [
      { label: 'Biome', target: biomes.filter(Boolean).join(', ') || 'Varies' },
      { label: 'Space', target: `${selected.habitat.tilesPerAnimal} tiles per animal` },
      { label: 'Cost', target: formatMoney(selected.price) },
      { label: 'Guest appeal', target: `${selected.popularity} / 100` },
      { label: 'Recommended barrier strength', target: String(selected.barrier.strength) },
      {
        label: 'Safe companions',
        target:
          (data?.species ?? [])
            .filter(
              (other) => other.id !== selected.id && speciesPairing(selected, other) === 'safe',
            )
            .map(({ name }) => name)
            .join(', ') || 'Own species only',
      },
    ]);
    renderRequirements(requirements, [
      { label: 'Diet', target: selected.diet },
      { label: 'Group size', target: selected.groupSize.join('–') },
      {
        label: 'Barrier',
        target: `Height ≥ ${selected.barrier.height}${selected.barrier.climbProof ? ', climb-proof' : ''}`,
      },
      ...habitatRequirements(selected.habitat).filter(({ label }) => label !== 'Space'),
    ]);
  };
  const changeSelection = () => {
    refusal = '';
    feedbackSeq = undefined;
    refresh();
  };
  species.addEventListener('change', changeSelection);
  exhibit.addEventListener('change', () => {
    selectedExhibit = choiceId(exhibit) ?? undefined;
    changeSelection();
  });
  refresh();
  return {
    update(snapshot) {
      latest = snapshot;
      const feedback = snapshot?.feedback;
      if (
        feedback &&
        feedbackSeq !== undefined &&
        feedback.seq !== feedbackSeq &&
        feedback.domain === FeedbackDomain.Zoo
      ) {
        feedbackSeq = undefined;
        switch (feedback.code) {
          case ZooResult.ResearchRequired:
            refusal = 'Research this species before buying it.';
            break;
          case AnimalResult.AnimalLimit:
            refusal = 'The park has reached its animal limit.';
            break;
          case AnimalResult.InsufficientFunds:
            refusal = 'Insufficient park funds.';
            break;
          case AnimalResult.ExhibitUnavailable:
          case AnimalResult.ExhibitFull:
          case AnimalResult.KeeperGateRequired:
          case AnimalResult.IncompatibleSpecies:
            refusal = feedback.detail ?? '';
            break;
        }
      }
      refresh();
    },
  };
}

const BARRIER_GUIDE: Record<BarrierIssue, string> = {
  short: 'A barrier is too low. Replace it with a taller one.',
  climbable: 'A barrier can be climbed. Replace it with a climb-proof barrier.',
  weak: 'A barrier is below the recommended strength. Replace it with a stronger one.',
  worn: 'A worn barrier is below the recommended strength. Connect a path beside it and give a Handyman the Repair barriers order.',
};

export function openExhibit(
  ctx: UiContext,
  exhibitId: number,
  initial: ZooExhibitView | undefined,
): WindowController {
  const { window: win } = ctx.windows.open({
    id: `exhibit-${exhibitId}`,
    title: initial?.name ?? `Exhibit ${exhibitId}`,
    kind: 'zoo',
    width: 372,
  });
  const pane = win.pane();
  const viewport = exhibitViewport(ctx, exhibitId);
  const summary = element('div');
  const barrierWarning = element('p', 'purchase-note purchase-warning');
  barrierWarning.setAttribute('role', 'status');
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
  pane.prepend(
    viewport.root,
    barrierWarning,
    summary,
    element('h3', 'zoo-heading', 'Animals'),
    animals,
    buy,
    heading,
    details,
  );
  pane.append(assign);
  return {
    viewport,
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
      const warnings =
        current?.barrierRisks?.map(({ speciesId, issue }) => {
          const name = species.get(speciesId)?.definition.name ?? 'Animal';
          return `${name} escape risk. ${BARRIER_GUIDE[issue]}`;
        }) ?? [];
      if (current?.open)
        warnings.unshift(
          'Enclosure open. Close gaps or replace damaged barriers to prevent escapes.',
        );
      barrierWarning.hidden = warnings.length === 0;
      setText(barrierWarning, warnings.join(' '));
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
              {
                label: 'Enrichment items',
                target: current.composition?.enrichment.toString() ?? 'Unavailable',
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

const ANIMAL_ACTIVITIES = {
  [AnimalPoseState.Idle]: 'Idle',
  [AnimalPoseState.Walking]: 'Walking',
  [AnimalPoseState.Eating]: 'Eating or drinking',
  [AnimalPoseState.Sleeping]: 'Resting',
  [AnimalPoseState.Stalking]: 'Stalking',
  [AnimalPoseState.Playing]: 'Playing',
} as const;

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
    kind: 'zoo',
    width: 320,
  });
  const pane = win.pane();
  const name = element('h3', 'zoo-heading');
  const info = element('div');
  const viewport = entityViewport(ctx, 'Live animal view', { kind: 'animal', id: animalId });
  const meters = ANIMAL_METERS.map(([label, column]) => ({ ...gauge(label), column }));
  const sell = actionButton('Sell animal', () => submit(ctx, { type: 'adoptOutAnimal', animalId }));
  const actions = element('div', 'zoo-actions');
  actions.append(sell);
  pane.append(name, viewport.root, actions, info, ...meters.map(({ row }) => row));
  const recovery = element('p', 'purchase-note purchase-warning');
  recovery.hidden = true;
  const recapture = actionButton('Recapture', () =>
    submit(ctx, { type: 'captureAnimal', animalId }),
  );
  recapture.hidden = true;
  pane.append(recovery, recapture);
  const fallback = element('details');
  const fallbackLabel = element('summary', undefined, 'Choose another exhibit');
  fallback.append(fallbackLabel);
  fallback.hidden = true;
  const destination = picker(fallback, 'Capture destination');
  const capture = actionButton('Capture animal', () => {
    const exhibitId = choiceId(destination);
    if (exhibitId !== null) submit(ctx, { type: 'captureAnimal', animalId, exhibitId });
  });
  capture.disabled = true;
  fallback.append(capture);
  pane.append(fallback);
  let showingHome = false;
  return {
    viewport,
    update(snapshot) {
      const slot = snapshot ? animalSlot(snapshot, animalId) : -1;
      if (!snapshot || slot < 0) {
        setText(name, 'Animal unavailable');
        actions.hidden = info.hidden = fallback.hidden = recovery.hidden = recapture.hidden = true;
        for (const { row } of meters) row.hidden = true;
        return;
      }
      const label = animalName(snapshot, slot);
      const badges = animalBadges(snapshot, slot);
      if (name.textContent !== [label, ...badges].join(' ')) {
        name.replaceChildren(label, ...renderAnimalBadges(badges));
      }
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
      const activity = animalState(snapshot.animals.data[slot * SNAPSHOT_STRIDE + 3]);
      renderRequirements(info, [
        {
          label: 'Activity',
          target: ANIMAL_ACTIVITIES[activity as keyof typeof ANIMAL_ACTIVITIES] ?? 'Unknown',
        },
        { label: 'Age', target: `${age} days` },
        { label: 'Breeding', target: breeding },
        {
          label: 'Exhibit',
          target:
            data?.exhibits.find(({ id }) => id === exhibitId)?.name ??
            (exhibitId ? `Exhibit ${exhibitId}` : 'Outside an exhibit'),
        },
      ]);
      const homeId = data?.escapeExhibits?.[animalId];
      const home = data?.exhibits.find(({ id }) => id === homeId);
      const escaped = exhibitId === 0;
      recapture.hidden = !escaped || !home;
      recapture.disabled = !home || !!home.open || !!home.quarantined;
      recovery.hidden = recapture.hidden || !recapture.disabled;
      if (!recovery.hidden) {
        setText(
          recovery,
          home?.open
            ? `Repair the enclosure at ${home.name} before recapture.`
            : 'End the exhibit quarantine before recapture.',
        );
      }
      syncChoices(
        destination,
        data?.exhibits.filter(({ open, quarantined }) => !open && !quarantined) ?? [],
      );
      fallback.hidden = !escaped;
      fallbackLabel.hidden = !home;
      if (!home || !showingHome) fallback.open = !home;
      showingHome = !!home;
      capture.disabled = choiceId(destination) === null;
    },
  };
}
