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
import { SceneryItem } from '../../sim/map/scenery/definitions';
import { BARRIER_CATALOG, barrierIssue, FULL_BARRIER_CONDITION } from '../../sim/zoo/barriers';
import type { BarrierDef, BarrierIssue } from '../../sim/zoo/barriers';
import {
  checkReleaseToWildEligibility,
  conservationGrantCents,
  rehomeRefundCents,
} from '../../sim/zoo/conservation';
import { TalkPhase, type TalkIntervalMonths } from '../../sim/zoo/keeper-talks';
import { ShowPhase, type ShowIntervalMonths } from '../../sim/zoo/marine-shows';
import { SPECIES_CATALOG, speciesPairing } from '../../sim/zoo/species';
import type { SpeciesDef } from '../../sim/zoo/species';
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
import type {
  ExhibitBarrierSummary,
  MarineShowView,
  ZooExhibitView,
  ZooSpecies,
} from '../zoo-data';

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

function qualifyingBarriers(req: SpeciesDef['barrier']): BarrierDef[] {
  return BARRIER_CATALOG.filter(
    (b) =>
      !b.guestOnly && barrierIssue({ ...b, condition: FULL_BARRIER_CONDITION }, req) === undefined,
  );
}

function joinList(names: readonly string[], conjunction: 'and' | 'or' | null = null): string {
  if (names.length === 0) return 'None';
  if (!conjunction || names.length === 1) return names.join(', ');
  if (names.length === 2) return `${names[0]} ${conjunction} ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, ${conjunction} ${names[names.length - 1]}`;
}

const SHORT_BARRIER_NAMES: Readonly<Partial<Record<number, string>>> = {
  0: 'Wooden fence',
  1: 'Chain-link',
  2: 'Glass',
  3: 'Concrete',
  4: 'Electric',
  6: 'Walk-Through Gate',
  7: 'Aquarium glass',
};

function shortBarrierName(def: Pick<BarrierDef, 'id' | 'name'>): string {
  return SHORT_BARRIER_NAMES[def.id] ?? def.name;
}

function formatQualifyingBarriers(
  req: SpeciesDef['barrier'],
  conjunction: 'and' | 'or' | null = null,
): string {
  const allowed = qualifyingBarriers(req);
  const containmentCount = BARRIER_CATALOG.filter((b) => !b.guestOnly).length;
  if (allowed.length === containmentCount) return 'Any animal barrier (keep repaired)';
  return joinList(
    allowed.map((b) => shortBarrierName(b)),
    conjunction,
  );
}

function barrierEdgeLabel(summary: ExhibitBarrierSummary): string {
  return summary.isGate ? 'Keeper gate (Steel)' : summary.name;
}

function barrierHeldTiers(def: BarrierDef): string {
  if (def.guestOnly) return 'Decorative rails do not contain animals.';
  const held = SPECIES_CATALOG.filter(
    (s) => barrierIssue({ ...def, condition: FULL_BARRIER_CONDITION }, s.barrier) === undefined,
  );
  if (held.length === SPECIES_CATALOG.length) {
    return 'Holds all species (including Elephants, Brown bears, Lions, and Snow leopards).';
  }
  if (held.length === 0) return 'Does not safely hold any species on its own.';
  return `Safely holds: ${held.map(({ name }) => name).join(', ')}.`;
}

function formatBarrierSpecs(summary: ExhibitBarrierSummary, includeCondition = true): string {
  const condPct = Math.round((summary.condition / FULL_BARRIER_CONDITION) * 100);
  const strengthText =
    summary.condition < FULL_BARRIER_CONDITION
      ? `Str ${summary.effectiveStrength}/${summary.strength}`
      : `Str ${summary.strength}`;
  const climb = summary.climbProof ? 'Climb-proof' : 'Climbable';
  const cond = includeCondition ? ` · ${condPct}%` : '';
  return `${barrierEdgeLabel(summary)} (${strengthText} · H${summary.height} · ${climb}${cond})`;
}

function exhibitBarrierIssueForSpecies(
  exhibit: ZooExhibitView,
  req: SpeciesDef['barrier'],
): { issue: BarrierIssue; barrier: ExhibitBarrierSummary } | null {
  const candidates = exhibit.perimeterBarriers?.length
    ? exhibit.perimeterBarriers
    : exhibit.weakestBarrier
      ? [exhibit.weakestBarrier]
      : [];
  let worst: { issue: BarrierIssue; barrier: ExhibitBarrierSummary; rank: number } | null = null;
  const issueRank: Record<BarrierIssue, number> = {
    unroofed: 5,
    short: 4,
    climbable: 3,
    weak: 2,
    worn: 1,
  };
  for (const barrier of candidates) {
    const issue = barrierIssue(barrier, req);
    if (!issue) continue;
    const rank = issueRank[issue];
    if (
      !worst ||
      rank > worst.rank ||
      (rank === worst.rank && barrier.effectiveStrength < worst.barrier.effectiveStrength)
    ) {
      worst = { issue, barrier, rank };
    }
  }
  return worst ? { issue: worst.issue, barrier: worst.barrier } : null;
}

function issueAdjective(issue: BarrierIssue): string {
  switch (issue) {
    case 'short':
      return 'too low';
    case 'climbable':
      return 'climbable';
    case 'weak':
      return 'too weak';
    case 'worn':
      return 'too worn';
    case 'unroofed':
      return 'unroofed';
  }
}

export function openZooTools(
  ctx: UiContext,
  settings: ZooToolSettings,
  overlay: { enabled: boolean },
): WindowController {
  const { window: win, created } = ctx.windows.open({
    id: 'zoo',
    title: 'Zoo tools',
    kind: 'zoo',
    width: 304,
    onClose: () => {
      const tool = ctx.currentTool();
      if (isZooTool(tool) || tool === 'zoo-inspect') ctx.chooseTool('select');
    },
  });
  const pane = win.pane();
  if (!created) pane.replaceChildren();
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
    [
      'Enclose',
      'Two ways to contain strong animals (big cats & bears): (1) flat ground with climb-proof Glass, Concrete, or Electric barriers (including the Keeper Gate), or (2) a sunken pit using Land → Sheer cliffs lowered 2+ levels (unbreakable, zero-wear, and guests view down from the rim).',
    ],
    [
      'Add a gate',
      'Face a closed keeper gate onto a regular footpath (for a sunken pit, run a sloped footpath down to a floor-level Keeper Gate and optionally add a Decorative rail along the top rim).',
    ],
    ['Buy an animal', 'Choose a species and its exhibit.'],
    ['Care for it', 'Match its biome, add a feeder and enrichment, and assign a Zookeeper.'],
    [
      'Earn donations & awards',
      'Place a Donation Box + Info Sign on a see-through viewing path; keep all animals ≥63% happy & ≥80% habitat fit with no escapes to earn the Best Wildlife Reserve award.',
    ],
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
  const donationsViewing = toolTile(
    'cash',
    'Donations and viewing',
    'Viewing',
    'Place Donation Boxes and Info Signs on viewing paths, plus Viewing Gallery Pavilions, Keeper Talk Podiums, Aquarium Water Filters, Bleachers & Show Podiums.',
    () => {
      ctx.openWindow('zoo-viewing');
      ctx.windows.get('zoo-viewing')?.showTab('donation-box');
    },
  );
  const talkPodium = toolTile(
    'keeperTalk',
    'Keeper Talk Podium',
    'Talk Podium',
    'Place a Keeper Talk Podium on a footpath beside an exhibit to host feeding shows.',
    () => {
      ctx.actions.setSceneryHeight(0);
      ctx.actions.setSceneryItem(SceneryItem.KeeperTalkPodium);
      ctx.chooseTool('scenery');
      updateTool();
      if (ctx.windows.mobile) {
        win.setCollapsedSummary('Zoo · Talk Podium');
        win.setCollapsed(true);
      }
    },
  );
  const waterFilterTile = toolTile(
    'water',
    'Water filter',
    'Filter',
    'Place an Aquarium Water Filter beside a marine tank to keep water sparkling clear.',
    () => {
      ctx.actions.setSceneryHeight(0);
      ctx.actions.setSceneryItem(SceneryItem.WaterFilter);
      ctx.chooseTool('scenery');
      updateTool();
      if (ctx.windows.mobile) {
        win.setCollapsedSummary('Zoo · Water Filter');
        win.setCollapsed(true);
      }
    },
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
    'Toggle the 5-step guide for building a thriving exhibit.',
    () => {
      const open = steps.hidden;
      steps.hidden = !open;
      helpToggle.setAttribute('aria-expanded', String(open));
      helpToggle.setAttribute('aria-pressed', String(open));
    },
  );
  helpToggle.setAttribute('aria-expanded', 'false');
  helpToggle.setAttribute('aria-pressed', 'false');
  tools.append(
    ...toolButtons,
    habitatFeatures,
    donationsViewing,
    talkPodium,
    waterFilterTile,
    buyAnimal,
    overlayButton,
    helpToggle,
  );
  pane.append(tools, steps, controls);
  const barrier = picker(controls, 'Barrier type');
  barrier.parentElement?.classList.add('zoo-picker-stack');
  const barrierChoices = BARRIER_CATALOG.map((def) => {
    const { id, name, cost, strength, height, climbProof, seeThrough, guestOnly, walkThrough } =
      def;
    const climb = climbProof ? 'Climb-proof' : 'Climbable';
    const view = seeThrough ? 'See-through' : 'Solid';
    const solidHint =
      !seeThrough && !guestOnly
        ? ' Best for back & side walls — strong, cheap, slow decay; pair with Glass or Electric on guest viewing sides.'
        : '';
    return {
      id,
      name: guestOnly
        ? `${name} · Guests only · ${formatMoney(cost)}`
        : walkThrough
          ? `${name} · Walk-Through Airlock · ${formatMoney(cost)}`
          : `${name} · Strength ${strength} · H${height} · ${climb} · ${view} · ${formatMoney(cost)}`,
      details: guestOnly
        ? `${barrierHeldTiers(def)} Pair with a 2+ level sheer-cliff sunken pit so guests can safely view down into the exhibit. Click or drag edges; Shift removes.`
        : walkThrough
          ? 'Steel & timber airlock double-gate — lets footpaths & guests walk inside non-predator exhibits for Close Encounters while keeping animals contained. Predators (Lions, Bears, Wolves, Foxes, Snow Leopards) are blocked for safety. Click edges; Shift removes.'
          : `Strength ${strength} · Height ${height} · ${climb} · ${view}. ${barrierHeldTiers(def)}${solidHint} Click or drag edges; Shift removes.`,
    };
  });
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
  const gateDetails = element(
    'p',
    'ui-help',
    'Reinforced steel keeper gate — holds all species when closed & maintained.',
  );
  controls.append(gateDetails);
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
  const conservationStats = element('div');
  const talksHeading = element('h3', 'zoo-heading', 'Keeper Talks');
  talksHeading.hidden = true;
  const talksList = element('div', 'zoo-actions');
  talksList.hidden = true;
  const showsHeading = element('h3', 'zoo-heading', 'Marine Splash Shows');
  showsHeading.hidden = true;
  const showsList = element('div', 'zoo-actions');
  showsList.hidden = true;
  const exhibits = element('div', 'zoo-actions');
  const animals = element('div', 'zoo-actions');
  const exhibitNote = element('p', 'ui-help');
  const animalNote = element('p', 'ui-help', 'Animals you buy appear here.');
  const escapeWarning = element('p', 'purchase-note purchase-warning');
  escapeWarning.setAttribute('role', 'status');
  escapeWarning.hidden = true;
  pane.append(
    legend,
    element('h3', 'zoo-heading', 'Conservation Program'),
    conservationStats,
    talksHeading,
    talksList,
    showsHeading,
    showsList,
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
    gateDetails.hidden = tool !== 'zoo-gate';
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
      const conservation = data?.conservation;
      renderRequirements(conservationStats, [
        {
          label: 'Animals Released to Wild',
          target: String(conservation?.releasedCount ?? 0),
        },
        {
          label: 'Conservation Appeal',
          target: `+${conservation?.appealBonus ?? 0}`,
        },
        {
          label: 'Conservation Grants',
          target: formatMoney(conservation?.grantsEarnedCents ?? 0),
        },
      ]);
      const talks = data?.talks ?? [];
      talksHeading.hidden = talksList.hidden = talks.length === 0;
      syncLinks(
        talksList,
        talks.map((t) => ({
          id: t.tile,
          name: `Talk: ${t.exhibitName ?? `(${t.x},${t.y})`}${t.phase === TalkPhase.Active ? ' · LIVE' : t.phase === TalkPhase.Gathering ? ' · Gathering' : ''}`,
        })),
        (tile) => ctx.openWindow(`keeper-talk-${tile}`),
      );
      const marineShows = data?.marineShows ?? [];
      showsHeading.hidden = showsList.hidden = marineShows.length === 0;
      syncLinks(
        showsList,
        marineShows.map((s) => ({
          id: s.tile,
          name: `Splash Show: ${s.exhibitName ?? `(${s.x},${s.y})`}${s.phase === ShowPhase.Active ? ' · LIVE' : s.phase === ShowPhase.Gathering ? ' · Gathering' : ''}`,
        })),
        (tile) => ctx.openWindow(`marine-show-${tile}`),
      );
      setText(
        exhibitNote,
        data
          ? data.exhibits.length
            ? ''
            : 'Close an enclosure with barriers or lower a 2+ level sheer-cliff pit (Land → Sheer cliffs) to create an exhibit.'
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
  population = residents,
): Requirement[] {
  return scoreHabitat(
    composition ?? EMPTY_HABITAT,
    habitat,
    population,
    residents * habitat.tilesPerAnimal,
  ).factors.map((factor) => {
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
  const { window: win, created } = ctx.windows.open({
    id,
    title: 'Buy animal',
    kind: 'zoo',
    width: 384,
  });
  const pane = win.pane();
  if (!created) pane.replaceChildren();
  const species = picker(pane, 'Species');
  species.parentElement?.classList.add('zoo-picker-stack');
  species.size = 5;
  const card = element('div', 'species-card');
  const name = element('h3', 'species-name');
  const facts = element('div', 'species-facts');
  const details = element('details', 'species-details');
  const requirements = element('div');
  details.append(element('summary', undefined, 'Habitat and care requirements'), requirements);
  const containmentTip = element(
    'p',
    'ui-help',
    'Tip for strong animals (e.g. Lions): enclose with Glass, Concrete, or Electric barriers (including the Keeper Gate), OR dig a 2+ level sunken pit with Land → Sheer cliffs (unbreakable, zero-wear — guests view down from the rim; add a Decorative rail and run a sloped footpath down to a Keeper Gate).',
  );
  card.append(name, facts, details, containmentTip);
  pane.append(card);
  const exhibit = picker(pane, 'Exhibit');
  const barrierCallout = element('p', 'purchase-note');
  barrierCallout.hidden = true;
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
  pane.append(barrierCallout, note, buy);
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
    const targetExhibit = destinations.find(({ id }) => id === destination);
    const unavailable = destination === null;
    const affordable = selected && (latest?.park.cash ?? 0) >= selected.price;
    buy.disabled = unavailable || !affordable;
    const warning =
      selected && latest && destination !== null
        ? exhibitPairingWarning(latest, selected, destination)
        : '';
    const predatorBlocked =
      selected !== undefined && !selected.walkThroughSafe && targetExhibit?.walkThrough === true;
    if (predatorBlocked && selected && targetExhibit) {
      barrierCallout.hidden = false;
      barrierCallout.className = 'purchase-note purchase-warning';
      setText(
        barrierCallout,
        `⚠ Predator safety: ${selected.name} cannot enter Walk-Through Exhibit "${targetExhibit.name}". Replace its Walk-Through Gate with a solid barrier or use an elevated viewing bridge.`,
      );
      buy.disabled = true;
    } else if (selected?.avian === 'flier' && targetExhibit && !targetExhibit.aviaryRoofed) {
      barrierCallout.hidden = false;
      barrierCallout.className = 'purchase-note purchase-warning';
      const pct = targetExhibit.aviaryCoveragePct ?? 0;
      setText(
        barrierCallout,
        `⚠ Unroofed exhibit (${pct}% canopy): ${selected.name} is a flying bird — place Aviary Mesh Canopy overhead (≥75% coverage) so it cannot fly out!`,
      );
    } else if (selected && targetExhibit?.weakestBarrier) {
      const check = exhibitBarrierIssueForSpecies(targetExhibit, selected.barrier);
      barrierCallout.hidden = false;
      if (check) {
        barrierCallout.className = 'purchase-note purchase-warning';
        setText(
          barrierCallout,
          `⚠ Weak edge: ${formatBarrierSpecs(check.barrier, check.barrier.condition < FULL_BARRIER_CONDITION)} at (${check.barrier.x}, ${check.barrier.y}) — ${selected.name} needs ${formatQualifyingBarriers(selected.barrier, 'or')} (you can still buy it, but it may escape!).`,
        );
      } else {
        const wb = targetExhibit.weakestBarrier;
        barrierCallout.className = 'purchase-note purchase-ok';
        setText(
          barrierCallout,
          selected.avian === 'flier'
            ? `✓ Escape-proof Aviary: ${targetExhibit.name} has an Aviary Mesh Canopy roof and sturdy barriers for ${selected.name}.`
            : `✓ Escape-proof: ${targetExhibit.name} barriers (${formatBarrierSpecs(wb, wb.condition < FULL_BARRIER_CONDITION)}) can hold ${selected.name}.`,
        );
      }
    } else if (selected && targetExhibit?.perimeter === 'sheer-cliffs') {
      barrierCallout.hidden = false;
      barrierCallout.className = 'purchase-note purchase-ok';
      setText(
        barrierCallout,
        `✓ Escape-proof: ${targetExhibit.name} sheer cliffs (2+ levels, zero wear) can hold ${selected.name}.`,
      );
    } else {
      barrierCallout.hidden = true;
    }
    setText(
      note,
      refusal ||
        (!selected
          ? 'Research a species to make it available for purchase.'
          : unavailable
            ? destinations.length
              ? 'Choose a closed exhibit from the list.'
              : 'Close an enclosure with barriers or dig a 2+ level sheer-cliff pit (Land → Sheer cliffs) with a Keeper Gate to create an exhibit.'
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
      {
        label: selected.marine ? 'Habitat type' : 'Biome',
        target: selected.marine
          ? `Deep-water Aquarium tank (min ${selected.minDepthLevels ?? 2} levels deep)`
          : biomes.filter(Boolean).join(', ') || 'Varies',
      },
      { label: 'Space', target: `${selected.habitat.tilesPerAnimal} tiles per animal` },
      { label: 'Cost', target: formatMoney(selected.price) },
      { label: 'Guest appeal', target: `${selected.popularity} / 100` },
      {
        label: 'Recommended barrier strength',
        target: `Str ≥ ${selected.barrier.strength} · Height ≥ ${selected.barrier.height} · ${selected.barrier.climbProof ? 'Climb-proof' : 'Any'}`,
      },
      {
        label: 'Safe barriers',
        target: `Needs: ${formatQualifyingBarriers(selected.barrier, 'or')}`,
      },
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
          case AnimalResult.WalkThroughPredatorBlocked:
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
  unroofed:
    'No Aviary Mesh Canopy roof overhead. Place Aviary Mesh Canopy panels over the exhibit so flying birds cannot fly out.',
};

export function openExhibit(
  ctx: UiContext,
  exhibitId: number,
  initial: ZooExhibitView | undefined,
): WindowController {
  const isAquarium = Boolean(initial?.aquarium);
  const { window: win } = ctx.windows.open({
    id: `exhibit-${exhibitId}`,
    title: initial?.name ?? `Exhibit ${exhibitId}`,
    kind: 'zoo',
    width: 384,
    ...(isAquarium
      ? {
          tabs: [
            { id: 'overview', label: 'Overview', icon: 'zoo' },
            { id: 'show', label: 'Show', icon: 'water' },
          ],
        }
      : {}),
  });
  const pane = win.pane(isAquarium ? 'overview' : undefined);
  const showPane = isAquarium ? win.pane('show') : null;
  const showPanel = showPane
    ? createMarineShowPanel(
        ctx,
        showPane,
        (snapshot) => zooView(snapshot)?.marineShows?.find((s) => s.exhibitId === exhibitId),
        { showOpenExhibitButton: false },
      )
    : null;
  const viewport = exhibitViewport(ctx, exhibitId);
  const summary = element('div');
  const barrierWarning = element('p', 'purchase-note purchase-warning');
  barrierWarning.setAttribute('role', 'status');
  const repairFeedback = element('p', 'purchase-note purchase-warning');
  repairFeedback.setAttribute('role', 'alert');
  repairFeedback.hidden = true;
  let latest: Snapshot | null = null;
  let repairFeedbackSeq: number | undefined;
  let repairRefusal = '';
  const repairBarriers = actionButton('Repair barriers', () => {
    repairRefusal = '';
    repairFeedbackSeq = latest?.feedback.seq;
    repairFeedback.hidden = true;
    submit(ctx, { type: 'repairExhibitBarriers', exhibitId });
  });
  repairBarriers.classList.add('build-primary');
  repairBarriers.hidden = true;
  const donationTip = element(
    'p',
    'ui-help',
    'Place a Donation Box and an Info Sign on a footpath where guests view this exhibit to earn donations.',
  );
  donationTip.hidden = true;
  const locateWeakestBarrier = actionButton('Locate weakest barrier', () => {
    const wb = current?.weakestBarrier;
    if (wb) ctx.actions.locate(wb.x, wb.y);
  });
  locateWeakestBarrier.hidden = true;
  const placeDonationBox = actionButton('Place Donation Box', () => {
    ctx.openWindow('zoo-viewing');
    ctx.windows.get('zoo-viewing')?.showTab('donation-box');
    ctx.chooseTool('donation-box');
  });
  const placeWaterFilter = actionButton('Place Water Filter', () => {
    ctx.actions.setSceneryHeight(0);
    ctx.actions.setSceneryItem(SceneryItem.WaterFilter);
    ctx.chooseTool('scenery');
  });
  placeWaterFilter.hidden = true;
  const placeBleachers = actionButton('Place Bleachers', () => {
    ctx.actions.setSceneryHeight(0);
    ctx.actions.setSceneryItem(SceneryItem.AquariumBleachers);
    ctx.chooseTool('scenery');
  });
  placeBleachers.hidden = true;
  const placeShowPodium = actionButton('Place Show Podium', () => {
    ctx.actions.setSceneryHeight(0);
    ctx.actions.setSceneryItem(SceneryItem.MarineShowPodium);
    ctx.chooseTool('scenery');
  });
  placeShowPodium.hidden = true;
  const deleteExhibitBtn = actionButton('Delete exhibit', () => {
    submit(ctx, { type: 'deleteExhibit', exhibitId });
    ctx.windows.close(`exhibit-${exhibitId}`);
  });
  deleteExhibitBtn.hidden = true;
  const quickActions = element('div', 'zoo-actions');
  quickActions.append(
    repairBarriers,
    locateWeakestBarrier,
    placeDonationBox,
    placeWaterFilter,
    placeBleachers,
    placeShowPodium,
    deleteExhibitBtn,
  );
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
    repairFeedback,
    summary,
    donationTip,
    quickActions,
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
      latest = snapshot;
      const feedback = snapshot?.feedback;
      if (
        feedback &&
        repairFeedbackSeq !== undefined &&
        feedback.seq !== repairFeedbackSeq &&
        feedback.domain === FeedbackDomain.Zoo
      ) {
        repairFeedbackSeq = undefined;
        repairRefusal =
          feedback.code === ZooResult.Ok
            ? ''
            : feedback.code === ZooResult.InsufficientFunds
              ? 'Insufficient park funds to repair all damaged barriers.'
              : (feedback.detail ?? 'Could not repair exhibit barriers.');
      }
      repairFeedback.hidden = !repairRefusal;
      setText(repairFeedback, repairRefusal);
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
          const def = species.get(speciesId)?.definition;
          const name = def?.name ?? 'Animal';
          const weakEdge = current?.weakestBarrier;
          const edgeHint =
            issue !== 'unroofed' && weakEdge
              ? ` ⚠ Weak edge: ${barrierEdgeLabel(weakEdge)} at (${weakEdge.x}, ${weakEdge.y}).`
              : '';
          const upgrade =
            issue !== 'worn' && issue !== 'unroofed' && def
              ? ` Upgrade to ${formatQualifyingBarriers(def.barrier, 'or')}.`
              : '';
          return `${name} escape risk.${edgeHint} ${BARRIER_GUIDE[issue]}${upgrade}`;
        }) ?? [];
      if (current?.open)
        warnings.unshift(
          'Enclosure open. Repair broken barriers or close gaps to prevent escapes.',
        );
      barrierWarning.hidden = warnings.length === 0;
      setText(barrierWarning, warnings.join(' '));
      const damaged = current?.damagedBarrierCount ?? 0;
      const repairCost = current?.repairCost ?? 0;
      repairBarriers.hidden = !current || damaged === 0;
      if (!repairBarriers.hidden) {
        setText(repairBarriers, `Repair barriers (${formatMoney(repairCost)})`);
        repairBarriers.disabled = (snapshot?.park.cash ?? 0) < repairCost;
      }
      locateWeakestBarrier.hidden = !current?.weakestBarrier;
      donationTip.hidden = !current || (current.donations ?? 0) > 0;
      placeDonationBox.hidden = !current;
      placeWaterFilter.hidden = !current?.aquarium;
      placeBleachers.hidden = !current?.aquarium;
      placeShowPodium.hidden = !current?.aquarium;
      const aq = current?.aquarium;
      const clarityText = aq
        ? `${aq.clarity}% (${aq.clarity >= 80 ? 'Sparkling' : aq.clarity >= 50 ? 'Cloudy' : 'Murky'})`
        : undefined;
      const filtrationText = aq
        ? aq.filterCount === 0
          ? 'Unfiltered — place Water Filter'
          : aq.filtrationStatus === 'needs-service'
            ? `Needs service (${aq.filterCount} filter · ${aq.filterMaintenance}%)`
            : `Active (${aq.filterCount} filter${aq.filterCount > 1 ? 's' : ''} · ${aq.filterMaintenance}%)`
        : undefined;
      const residentsCount = snapshot ? animalChoices(snapshot, exhibitId).length : 0;
      const linkedEscapee = Object.values(data?.escapeExhibits ?? {}).includes(exhibitId);
      deleteExhibitBtn.hidden = !current || !current.open || residentsCount > 0 || linkedEscapee;
      const perimeterLabel =
        current && !current.open
          ? current.perimeter === 'sheer-cliffs'
            ? 'Sheer cliffs (escape-proof!)'
            : current.perimeter === 'sheer-cliffs-with-gate'
              ? current.barrierRisks?.length
                ? 'Sheer cliffs + weak Keeper Gate'
                : 'Sheer cliffs + Keeper Gate (escape-proof!)'
              : current.perimeter === 'mixed-cliffs'
                ? current.barrierRisks?.length
                  ? 'Sheer cliffs + weak barrier'
                  : 'Sheer cliffs + barriers (escape-proof!)'
                : undefined
          : undefined;
      renderRequirements(
        summary,
        current
          ? [
              { label: 'Area', target: `${current.area} tiles` },
              ...(current.walkThrough
                ? [
                    {
                      label: 'Exhibit type',
                      target: current.aviaryRoofed
                        ? 'Walk-Through Aviary (Roofed · Guests Welcome)'
                        : 'Walk-Through Exhibit (Guests Welcome)',
                    },
                  ]
                : current.aviaryRoofed
                  ? [{ label: 'Exhibit type', target: 'Roofed Aviary (Flight-Contained)' }]
                  : []),
              ...(current.aviaryCoveragePct !== undefined && !current.aviaryRoofed
                ? [
                    {
                      label: 'Aviary canopy',
                      target: `${current.aviaryCoveragePct}% covered (needs ≥75% for flying birds)`,
                    },
                  ]
                : []),
              ...(aq
                ? [
                    { label: 'Tank depth', target: `${aq.maxDepthLevels} levels` },
                    { label: 'Water volume', target: `${aq.waterVolume} m³` },
                    { label: 'Water clarity', target: clarityText! },
                    { label: 'Filtration', target: filtrationText! },
                  ]
                : []),
              ...(perimeterLabel ? [{ label: 'Perimeter', target: perimeterLabel }] : []),
              ...(current.open ? [{ label: 'Status', target: 'Open enclosure' }] : []),
              {
                label: 'Weakest barrier',
                target: current.weakestBarrier
                  ? formatBarrierSpecs(current.weakestBarrier)
                  : current.perimeter === 'sheer-cliffs'
                    ? 'None (sheer cliffs)'
                    : 'None',
              },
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
        ...habitatRequirements(definition.habitat, current?.composition, residents, residentsCount),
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
      showPanel?.update(snapshot);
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

const MARINE_ACTIVITIES = {
  [AnimalPoseState.Idle]: 'Gliding',
  [AnimalPoseState.Walking]: 'Swimming',
  [AnimalPoseState.Eating]: 'Feeding',
  [AnimalPoseState.Sleeping]: 'Resting',
  [AnimalPoseState.Stalking]: 'Hunting',
  [AnimalPoseState.Playing]: 'Breaching',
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
    width: 340,
  });
  const pane = win.pane();
  const name = element('h3', 'zoo-heading');
  const info = element('div');
  const viewport = entityViewport(ctx, 'Live animal view', { kind: 'animal', id: animalId });
  const meters = ANIMAL_METERS.map(([label, column]) => ({ ...gauge(label), column }));
  let latest: Snapshot | null = null;
  let feedbackSeq: number | undefined;
  let refusal = '';
  let currentHomeId: number | undefined;
  const rehome = actionButton('Rehome animal', () => {
    refusal = '';
    feedbackSeq = latest?.feedback.seq;
    submit(ctx, { type: 'rehomeAnimal', animalId });
  });
  const releaseToWild = actionButton('Release to Wild', () => {
    refusal = '';
    feedbackSeq = latest?.feedback.seq;
    submit(ctx, { type: 'releaseToWild', animalId });
  });
  releaseToWild.classList.add('build-primary');
  const actions = element('div', 'zoo-actions');
  actions.append(rehome, releaseToWild);
  const lifecycleNote = element('p', 'ui-help');
  lifecycleNote.hidden = true;
  const recovery = element('p', 'purchase-note purchase-warning');
  recovery.setAttribute('role', 'status');
  recovery.hidden = true;
  const recapture = actionButton('Recapture', () => {
    refusal = '';
    feedbackSeq = latest?.feedback.seq;
    submit(ctx, { type: 'captureAnimal', animalId });
  });
  recapture.hidden = true;
  const openHomeExhibit = actionButton('Open exhibit', () => {
    if (currentHomeId !== undefined) ctx.openWindow(`exhibit-${currentHomeId}`);
  });
  openHomeExhibit.hidden = true;
  const recaptureRow = element('div', 'zoo-actions');
  recaptureRow.append(recapture, openHomeExhibit);
  const fallback = element('details');
  const fallbackLabel = element('summary', undefined, 'Choose another exhibit');
  fallback.append(fallbackLabel);
  fallback.hidden = true;
  const destination = picker(fallback, 'Capture destination');
  const capture = actionButton('Capture animal', () => {
    const exhibitId = choiceId(destination);
    if (exhibitId === null) return;
    refusal = '';
    feedbackSeq = latest?.feedback.seq;
    submit(ctx, { type: 'captureAnimal', animalId, exhibitId });
  });
  capture.disabled = true;
  fallback.append(capture);
  pane.append(
    name,
    viewport.root,
    actions,
    lifecycleNote,
    recovery,
    recaptureRow,
    fallback,
    info,
    ...meters.map(({ row }) => row),
  );
  let showingHome = false;
  return {
    viewport,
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
        if (feedback.code === ZooResult.Ok) {
          refusal = '';
        } else {
          switch (feedback.code) {
            case AnimalResult.ExhibitUnavailable:
            case AnimalResult.ExhibitFull:
            case AnimalResult.IncompatibleSpecies:
            case AnimalResult.WalkThroughPredatorBlocked:
            case AnimalResult.ReleaseNotEligible:
              refusal = feedback.detail ?? 'That exhibit cannot accept this animal.';
              break;
            case AnimalResult.NotEscaped:
              refusal = 'This animal is already inside an exhibit.';
              break;
            default:
              refusal = feedback.detail ?? 'Could not complete animal action.';
              break;
          }
        }
      }
      const slot = snapshot ? animalSlot(snapshot, animalId) : -1;
      if (!snapshot || slot < 0) {
        setText(name, 'Animal unavailable');
        actions.hidden =
          lifecycleNote.hidden =
          info.hidden =
          fallback.hidden =
          recovery.hidden =
          recapture.hidden =
          openHomeExhibit.hidden =
            true;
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
      const health = detail(AnimalInfo.Health);
      const happiness = detail(AnimalInfo.Happiness);
      const species = data?.species.find(({ id }) => id === animalSpecies(snapshot, slot));
      const exhibitId = detail(AnimalInfo.Exhibit);
      const escaped = exhibitId === 0;
      if (species) {
        const refund = rehomeRefundCents(species, flags);
        const grant = conservationGrantCents(species, false);
        setText(rehome, `Rehome (${formatMoney(refund)})`);
        setText(releaseToWild, `Release to Wild (+${formatMoney(grant)})`);
        rehome.disabled = escaped;
        const check = escaped
          ? { eligible: false, reason: 'Recapture this animal before rehoming or releasing it.' }
          : checkReleaseToWildEligibility(flags, age, health, happiness, species);
        releaseToWild.disabled = !check.eligible;
        releaseToWild.title = check.eligible
          ? 'Release this healthy adult animal to the wild for a Conservation Grant & Park Rating boost.'
          : (check.reason ?? '');
        lifecycleNote.hidden = check.eligible && !refusal;
        setText(
          lifecycleNote,
          refusal ||
            (check.eligible
              ? 'Eligible for Conservation Release to Wild (+Grant & Zoo Conservation Appeal).'
              : (check.reason ?? '')),
        );
      } else {
        rehome.disabled = true;
        releaseToWild.disabled = true;
        lifecycleNote.hidden = true;
      }
      const pregnancy = data?.pregnancyTicks?.[animalId] ?? 0;
      const breeding =
        pregnancy > 0
          ? 'Pregnant'
          : flags & AnimalFlag.Juvenile || (species && age < species.maturityAgeDays)
            ? 'Immature'
            : data?.pregnancyTicks
              ? 'Adult'
              : 'Unavailable';
      const activity = animalState(snapshot.animals.data[slot * SNAPSHOT_STRIDE + 3]);
      const activityMap = species?.marine ? MARINE_ACTIVITIES : ANIMAL_ACTIVITIES;
      let activityLabel: string =
        activityMap[activity as keyof typeof ANIMAL_ACTIVITIES] ?? 'Unknown';
      if (species?.marine && activity === AnimalPoseState.Playing) {
        if (species.id === 24) activityLabel = 'Surfacing';
        else if (species.id === 25) activityLabel = 'Playing';
        else if (species.id === 27) activityLabel = 'Schooling';
      }
      renderRequirements(info, [
        {
          label: 'Activity',
          target: activityLabel,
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
      currentHomeId = home?.id;
      if (!escaped && refusal && !lifecycleNote.hidden) {
        // Keep lifecycle refusal shown in lifecycleNote.
      } else if (!escaped) {
        refusal = '';
      }
      recapture.hidden = !escaped || !home;
      recapture.disabled = !home || !!home.open || !!home.quarantined;
      openHomeExhibit.hidden = !escaped || !home || !home.open;
      if (!openHomeExhibit.hidden && home) {
        setText(openHomeExhibit, `Open ${home.name}`);
      }
      let advisory = '';
      if (escaped && home && !home.open && !home.quarantined && species) {
        const risk = exhibitBarrierIssueForSpecies(home, species.barrier);
        if (risk) {
          advisory = `Note: barriers at ${home.name} are ${issueAdjective(risk.issue)} for a ${species.name} (needs ${formatQualifyingBarriers(species.barrier, 'or')}) — it may escape again.`;
        }
      }
      const blockingNote =
        escaped && home && recapture.disabled
          ? home.open
            ? `Repair the enclosure at ${home.name} before recapture.`
            : 'End the exhibit quarantine before recapture.'
          : '';
      const message = refusal || blockingNote || advisory;
      recovery.hidden = !escaped || !message;
      if (!recovery.hidden) {
        setText(recovery, message);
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

export function openKeeperTalk(ctx: UiContext, tile: number): WindowController {
  const { window: win, created } = ctx.windows.open({
    id: `keeper-talk-${tile}`,
    title: 'Keeper Talk Podium',
    kind: 'zoo',
    width: 320,
  });
  const pane = win.pane();
  if (!created) pane.replaceChildren();
  const statusBanner = element('p', 'purchase-note');
  statusBanner.setAttribute('role', 'status');
  const summary = element('div');
  const schedule = picker(pane, 'Schedule interval');
  schedule.append(
    new Option('Every 2 months', '2'),
    new Option('Every 3 months', '3'),
    new Option('Manual', '0'),
  );
  let latest: Snapshot | null = null;
  let linkedExhibitId = 0;
  let feedbackSeq: number | undefined;
  let notice = '';
  schedule.addEventListener('change', () => {
    const intervalMonths = Number(schedule.value) as TalkIntervalMonths;
    notice = '';
    feedbackSeq = latest?.feedback.seq;
    submit(ctx, { type: 'setTalkSchedule', tile, intervalMonths });
  });
  const startNow = actionButton('Start Talk Now', () => {
    notice = '';
    feedbackSeq = latest?.feedback.seq;
    submit(ctx, { type: 'startKeeperTalk', tile });
  });
  startNow.classList.add('build-primary');
  const openLinked = actionButton('Open exhibit', () => {
    if (linkedExhibitId > 0) ctx.openWindow(`exhibit-${linkedExhibitId}`);
  });
  openLinked.hidden = true;
  const actions = element('div', 'zoo-actions');
  actions.append(startNow, openLinked);
  const note = element('p', 'ui-help');
  pane.prepend(statusBanner, summary, actions, note);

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
        notice = feedback.detail ?? (feedback.code === ZooResult.Ok ? 'Keeper Talk updated.' : '');
      }
      const data = zooView(snapshot);
      const talk = data?.talks?.find((t) => t.tile === tile);
      if (!talk) {
        setText(statusBanner, 'Keeper Talk Podium removed.');
        statusBanner.className = 'purchase-note purchase-warning';
        startNow.disabled = true;
        schedule.disabled = true;
        openLinked.hidden = true;
        renderRequirements(summary, []);
        setText(note, '');
        return;
      }
      linkedExhibitId = talk.exhibitId;
      openLinked.hidden = talk.exhibitId <= 0;
      schedule.disabled = false;
      if (schedule.value !== String(talk.intervalMonths)) {
        schedule.value = String(talk.intervalMonths);
      }
      const phaseLabel =
        talk.phase === TalkPhase.Active
          ? 'Live Keeper Talk & Feeding Show!'
          : talk.phase === TalkPhase.Gathering
            ? 'Gathering crowd & Zookeeper...'
            : talk.exhibitId > 0
              ? talk.hasAnimals
                ? 'Ready for Keeper Talk'
                : 'Linked exhibit has no animals yet'
              : 'Not beside a closed exhibit';
      statusBanner.className =
        talk.phase === TalkPhase.Active
          ? 'purchase-note purchase-ok'
          : talk.exhibitId <= 0 || !talk.hasAnimals
            ? 'purchase-note purchase-warning'
            : 'purchase-note';
      setText(statusBanner, phaseLabel);
      startNow.disabled = talk.phase !== TalkPhase.Idle || talk.exhibitId <= 0 || !talk.hasAnimals;
      renderRequirements(summary, [
        {
          label: 'Linked exhibit',
          target: talk.exhibitName ?? 'None (place beside an exhibit)',
        },
        {
          label: 'Zookeeper',
          target:
            talk.keeperName ??
            (talk.phase === TalkPhase.Idle ? 'Auto-assigned on start' : 'Hosting'),
        },
        ...(talk.phase !== TalkPhase.Idle
          ? [{ label: 'Watching now', target: `${talk.currentAttendance} guests` }]
          : []),
        { label: 'Talks completed', target: String(talk.talksCompleted) },
        { label: 'Total attendance', target: `${talk.totalAttendance} guests` },
        { label: 'Show donations', target: formatMoney(talk.totalDonations) },
      ]);
      setText(
        note,
        notice ||
          'Guests gather around the podium, a Zookeeper attends, animals approach for feeding, and watching guests donate generously.',
      );
    },
  };
}

function formatPerformers(show: MarineShowView): string {
  if (show.performers.length === 0) return 'None (adopt Dolphins, Orcas, or Belugas)';
  return show.performers
    .map((p) => `${p.count} ${p.count === 1 ? p.name : `${p.name}s`}`)
    .join(', ');
}

function createMarineShowPanel(
  ctx: UiContext,
  pane: HTMLElement,
  resolveShow: (snapshot: Snapshot | null) => MarineShowView | undefined,
  options: { showOpenExhibitButton: boolean },
): { update(snapshot: Snapshot | null): void } {
  const statusBanner = element('p', 'purchase-note');
  statusBanner.setAttribute('role', 'status');
  const summary = element('div');
  const schedule = picker(pane, 'Schedule interval');
  schedule.append(
    new Option('Every 2 months', '2'),
    new Option('Every 3 months', '3'),
    new Option('Manual', '0'),
  );
  let latest: Snapshot | null = null;
  let currentTile = -1;
  let linkedExhibitId = 0;
  let feedbackSeq: number | undefined;
  let notice = '';

  schedule.addEventListener('change', () => {
    if (currentTile < 0) return;
    const intervalMonths = Number(schedule.value) as ShowIntervalMonths;
    notice = '';
    feedbackSeq = latest?.feedback.seq;
    submit(ctx, { type: 'setMarineShowSchedule', tile: currentTile, intervalMonths });
  });

  const startNow = actionButton('Start Splash Show Now', () => {
    if (currentTile < 0) return;
    notice = '';
    feedbackSeq = latest?.feedback.seq;
    submit(ctx, { type: 'startMarineShow', tile: currentTile });
  });
  startNow.classList.add('build-primary');

  const openLinked = actionButton('Open tank', () => {
    if (linkedExhibitId > 0) ctx.openWindow(`exhibit-${linkedExhibitId}`);
  });
  openLinked.hidden = !options.showOpenExhibitButton;

  const placeBleachers = actionButton('Place Bleachers', () => {
    ctx.actions.setSceneryHeight(0);
    ctx.actions.setSceneryItem(SceneryItem.AquariumBleachers);
    ctx.chooseTool('scenery');
  });

  const placePodium = actionButton('Place Show Podium', () => {
    ctx.actions.setSceneryHeight(0);
    ctx.actions.setSceneryItem(SceneryItem.MarineShowPodium);
    ctx.chooseTool('scenery');
  });
  placePodium.hidden = true;

  const actions = element('div', 'zoo-actions');
  actions.append(startNow, openLinked, placeBleachers, placePodium);
  const note = element('p', 'ui-help');
  pane.prepend(statusBanner, summary, actions, note);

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
        notice =
          feedback.detail ?? (feedback.code === ZooResult.Ok ? 'Marine Splash Show updated.' : '');
      }
      const show = resolveShow(snapshot);
      if (!show) {
        currentTile = -1;
        linkedExhibitId = 0;
        setText(
          statusBanner,
          options.showOpenExhibitButton
            ? 'Marine Show Podium removed.'
            : 'No Marine Show Podium beside this tank yet.',
        );
        statusBanner.className = 'purchase-note purchase-warning';
        startNow.disabled = true;
        schedule.disabled = true;
        openLinked.hidden = true;
        placePodium.hidden = options.showOpenExhibitButton;
        renderRequirements(summary, []);
        setText(
          note,
          options.showOpenExhibitButton
            ? ''
            : 'Place a Marine Show Podium and Aquarium Bleachers along the tank edge to host live Dolphin, Orca & Beluga Splash Shows!',
        );
        return;
      }
      currentTile = show.tile;
      linkedExhibitId = show.exhibitId;
      openLinked.hidden = !options.showOpenExhibitButton || show.exhibitId <= 0;
      placePodium.hidden = true;
      schedule.disabled = false;
      if (schedule.value !== String(show.intervalMonths)) {
        schedule.value = String(show.intervalMonths);
      }
      const phaseLabel =
        show.phase === ShowPhase.Active
          ? 'LIVE Marine Splash Show!'
          : show.phase === ShowPhase.Gathering
            ? 'Gathering crowd & Aquarist...'
            : show.exhibitId <= 0
              ? 'Place beside a water-filled Aquarium tank'
              : !show.hasWater
                ? 'Linked tank needs deep water'
                : !show.hasPerformers
                  ? 'Adopt Dolphins, Orcas, or Belugas to perform'
                  : 'Ready for Marine Splash Show';
      statusBanner.className =
        show.phase === ShowPhase.Active
          ? 'purchase-note purchase-ok'
          : show.exhibitId <= 0 || !show.hasWater || !show.hasPerformers
            ? 'purchase-note purchase-warning'
            : 'purchase-note';
      setText(statusBanner, phaseLabel);
      startNow.disabled =
        show.phase !== ShowPhase.Idle ||
        show.exhibitId <= 0 ||
        !show.hasWater ||
        !show.hasPerformers;
      const bleacherText =
        show.bleacherCount > 0
          ? `${show.bleacherCount} section${show.bleacherCount === 1 ? '' : 's'} (${show.bleacherSeats} seats · ${show.splashZoneSeats} Splash Zone)`
          : 'None (add Aquarium Bleachers for Splash Zone!)';
      renderRequirements(summary, [
        {
          label: 'Linked tank',
          target: show.exhibitName ?? 'None (place beside an Aquarium tank)',
        },
        {
          label: 'Performing stars',
          target: formatPerformers(show),
        },
        {
          label: 'Bleacher seating',
          target: bleacherText,
        },
        {
          label: 'Aquarist',
          target:
            show.keeperName ??
            (show.phase === ShowPhase.Idle ? 'Auto-assigned on start' : 'Hosting'),
        },
        ...(show.phase !== ShowPhase.Idle
          ? [
              {
                label: 'Watching now',
                target: `${show.currentAttendance} guests (${show.currentSplashZoneGuests} Splash Zone)`,
              },
            ]
          : []),
        { label: 'Shows completed', target: String(show.showsCompleted) },
        { label: 'Total attendance', target: `${show.totalAttendance} guests` },
        { label: 'Splash Zone soaked', target: `${show.totalSplashZoneGuests} guests` },
        { label: 'Show donations', target: formatMoney(show.totalDonations) },
      ]);
      setText(
        note,
        notice ||
          'Guests pack the Aquarium Bleachers & Splash Zone as an Aquarist cues synchronized jumps, tail-slap wave plumes, and huge show donations!',
      );
    },
  };
}

export function openMarineShow(ctx: UiContext, tile: number): WindowController {
  const { window: win, created } = ctx.windows.open({
    id: `marine-show-${tile}`,
    title: 'Marine Show Podium',
    kind: 'zoo',
    width: 336,
  });
  const pane = win.pane();
  if (!created) pane.replaceChildren();
  const panel = createMarineShowPanel(
    ctx,
    pane,
    (snapshot) => zooView(snapshot)?.marineShows?.find((s) => s.tile === tile),
    { showOpenExhibitButton: true },
  );
  return {
    update(snapshot) {
      panel.update(snapshot);
    },
  };
}
