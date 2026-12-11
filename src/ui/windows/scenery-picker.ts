import { canBrushScenery, SCENERY_BRUSH_SIZES } from '../../sim/map/scenery-brush';
import { habitatResearchId } from '../../sim/research/zoo-research';
import { Biome } from '../../sim/zoo/biomes';
import { element } from '../dom';
import { formatMoney } from '../format';
import { icon } from '../icons';
import type { UiContext } from '../ui-types';
import {
  SCENERY_CATALOG,
  SCENERY_BY_ID,
  SCENERY_GROUPS,
  SceneryCategory,
  SceneryItem,
  isWallScenery,
} from '../../sim/map/scenery';
import type { SceneryDefinition } from '../../sim/map/scenery';
import { SCENERY_COLOURS } from '../../sim/map/scenery-colours';
import { spritePages } from '../../render/sprite-pages';
import { placedSceneryKey } from '../../render/world-art';
import { WORLD_THEMES } from '../../sim/map/scenery/themes/world';
import { sceneryThemeResearchId } from '../../sim/research/scenery-research';
import type { Snapshot } from '../../worker/snapshot';

/** CSS pixels of the square thumbnail canvas. */
const THUMBNAIL_SIZE = 56;
/** Max cached offscreen scenery thumbnails (tiny 56x56 canvases). */
const MAX_SCENERY_THUMB_CACHE = 256;
const sceneryThumbCache = new Map<string, HTMLCanvasElement>();

export function buildSceneryBrushSize(ctx: UiContext, tool: 'scenery' | 'flowerbed') {
  const row = element('label', 'stat-row');
  const select = element('select', 'ride-mode-select');
  for (const size of SCENERY_BRUSH_SIZES) {
    const option = element('option', undefined, `${size} × ${size}`);
    option.value = String(size);
    select.append(option);
  }
  select.value = String(ctx.actions.sceneryBrushSize(tool));
  select.addEventListener('change', () => {
    const size = SCENERY_BRUSH_SIZES.find((value) => String(value) === select.value);
    if (size === undefined) return;
    ctx.actions.setSceneryBrushSize(tool, size);
    ctx.chooseTool(tool);
  });
  row.append(element('span', 'stat-label', 'Scenery brush size'), select);
  return { row, select };
}

export interface SceneryEntry {
  index: SceneryItem;
  definition: SceneryDefinition;
}

export interface BiomeFilterOption {
  readonly id: string;
  readonly label: string;
  readonly biome: number;
}

/** Biome filter pills shown when browsing Habitat items. */
export const HABITAT_BIOME_FILTERS: readonly BiomeFilterOption[] = [
  { id: 'all', label: 'All', biome: 0 },
  { id: 'rainforest', label: 'Rainforest', biome: Biome.Rainforest },
  { id: 'arctic', label: 'Arctic', biome: Biome.Tundra },
  { id: 'desert', label: 'Desert', biome: Biome.Desert },
  { id: 'savanna', label: 'Savanna', biome: Biome.Savanna },
  { id: 'wetland', label: 'Wetland', biome: Biome.Wetland },
];

/** Catalog items of one browse group, in catalog order. */
/** Donation Boxes and Info Signs are path additions now; their scenery IDs stay for old content. */
function isLegacyZooAmenity(item: number): boolean {
  return item === SceneryItem.DonationBox || item === SceneryItem.ExhibitInfoSign;
}

export function sceneryInGroup(category: SceneryCategory): SceneryEntry[] {
  return SCENERY_CATALOG.flatMap((definition) =>
    definition.category === category &&
    !definition.theme &&
    !definition.rideOnly &&
    !isLegacyZooAmenity(definition.id)
      ? [{ index: definition.id, definition }]
      : [],
  );
}

/** Filters scenery entries to those matching a biome bitmask (0 returns all entries). */
export function filterSceneryByBiome(
  entries: readonly SceneryEntry[],
  biome: number,
): SceneryEntry[] {
  if (!biome) return [...entries];
  return entries.filter(({ definition }) => ((definition.biome ?? 0) & biome) !== 0);
}

/** Habitat browse group filtered by biome bitmask (0 returns every Habitat item). */
export function sceneryInHabitat(biome = 0): SceneryEntry[] {
  return filterSceneryByBiome(sceneryInGroup(SceneryCategory.Habitat), biome);
}

/** Items offered by the Zoo Habitat picker, optionally filtered by biome bitmask. */
export function sceneryInHabitatPicker(biome = 0): SceneryEntry[] {
  const entries = SCENERY_CATALOG.filter(
    ({ category, habitat, rideOnly }) =>
      !rideOnly &&
      (category === SceneryCategory.Habitat ||
        habitat === 'foliage' ||
        habitat === 'rock' ||
        habitat === 'shelter' ||
        habitat === 'enrichment' ||
        habitat === 'feeder'),
  ).map((definition) => ({ index: definition.id, definition }));
  return filterSceneryByBiome(entries, biome);
}

const FEATURED_THEMES = ['dune-archive', 'moonseed-station', 'copper-garden'] as const;
const COMPANION_THEME_AFTER: Readonly<Record<string, string>> = {
  atlantis: 'tideglass-reef',
};

/** Ordered list of world scenery themes shown in the picker, keeping companion themes adjacent. */
export function sceneryBrowseThemes(): (typeof WORLD_THEMES)[number][] {
  const featuredSet = new Set<string>(FEATURED_THEMES);
  const sortedRest = WORLD_THEMES.filter(
    ({ id }) => !featuredSet.has(id) && !(id in COMPANION_THEME_AFTER),
  ).sort((a, b) => a.label.localeCompare(b.label));
  return [
    ...FEATURED_THEMES.map((id) => WORLD_THEMES.find((theme) => theme.id === id)!),
    ...sortedRest.flatMap((theme) => [
      theme,
      ...WORLD_THEMES.filter(({ id }) => COMPANION_THEME_AFTER[id] === theme.id),
    ]),
  ];
}

/** Every piece in a named theme, in catalog order. */
export function sceneryInTheme(theme: string): SceneryEntry[] {
  return SCENERY_CATALOG.flatMap((definition) =>
    definition.theme === theme ? [{ index: definition.id, definition }] : [],
  );
}

/** Atlas key of the picture a menu card shows for an item at a camera rotation. */
export function sceneryThumbnailKey(definition: SceneryDefinition, rotation: number): string {
  return placedSceneryKey(definition, 0, 0, 0, 0, rotation);
}

/** Whether the Rotate control changes how a piece is placed or looks. */
export function sceneryRotates(item: SceneryItem): boolean {
  const definition = SCENERY_BY_ID[item];
  return (
    !!definition &&
    (isWallScenery(item) || definition.directional === true || !!definition.footprint)
  );
}

export function sceneryTooltip(definition: SceneryDefinition): string {
  const passThrough = definition.passThrough ? ' Pass-through over paths and tracks.' : '';
  return `${definition.name}, ${formatMoney(definition.priceCents)}. ${definition.blurb}${passThrough}`;
}

function drawThumbnail(canvas: HTMLCanvasElement, key: string): boolean {
  const ratio = window.devicePixelRatio || 1;
  const pixels = Math.round(THUMBNAIL_SIZE * ratio);
  const cacheKey = `${key}|${pixels}`;
  const cached = sceneryThumbCache.get(cacheKey);
  if (cached) {
    sceneryThumbCache.delete(cacheKey);
    sceneryThumbCache.set(cacheKey, cached);
    if (canvas.width !== pixels) canvas.width = pixels;
    if (canvas.height !== pixels) canvas.height = pixels;
    const context = canvas.getContext('2d');
    if (!context) return false;
    context.clearRect(0, 0, pixels, pixels);
    context.drawImage(cached, 0, 0);
    return true;
  }
  const entry = spritePages.resolve(key);
  const frame = entry?.frames[0];
  const image = frame && spritePages.pageImage(frame.page);
  if (!frame || !image) return false;
  if (canvas.width !== pixels) canvas.width = pixels;
  if (canvas.height !== pixels) canvas.height = pixels;
  const context = canvas.getContext('2d');
  if (!context) return false;
  const offscreen = document.createElement('canvas');
  offscreen.width = pixels;
  offscreen.height = pixels;
  const offCtx = offscreen.getContext('2d');
  const target = offCtx ?? context;
  target.clearRect(0, 0, pixels, pixels);
  target.imageSmoothingEnabled = false;
  const scale = Math.min(pixels / frame.width, pixels / frame.height, 2 * ratio);
  const width = Math.round(frame.width * scale);
  const height = Math.round(frame.height * scale);
  target.drawImage(
    image,
    frame.x,
    frame.y,
    frame.width,
    frame.height,
    Math.round((pixels - width) / 2),
    Math.round((pixels - height) / 2),
    width,
    height,
  );
  if (offCtx) {
    if (sceneryThumbCache.size >= MAX_SCENERY_THUMB_CACHE) {
      const oldest = sceneryThumbCache.keys().next().value;
      if (oldest !== undefined) sceneryThumbCache.delete(oldest);
    }
    sceneryThumbCache.set(cacheKey, offscreen);
    context.clearRect(0, 0, pixels, pixels);
    context.drawImage(offscreen, 0, 0);
  }
  return true;
}

export interface SceneryPickerHandle {
  update(snapshot?: Snapshot | null): void;
  selectSampled(item: SceneryItem, primaryColor: number, secondaryColor: number): void;
}

/**
 * Place-scenery pane: group buttons, a grid of picture cards for the chosen group, and a line
 * describing the selected piece. Picking a card arms that item for the Scenery tool.
 */
export function buildSceneryPicker(
  ctx: UiContext,
  pane: HTMLElement,
  mode: 'all' | 'habitat' | 'zoo-viewing' | boolean = 'all',
): SceneryPickerHandle {
  const pickerMode: 'all' | 'habitat' | 'zoo-viewing' =
    typeof mode === 'boolean' ? (mode ? 'habitat' : 'all') : mode;
  const habitatOnly = pickerMode === 'habitat';
  const zooRestricted = pickerMode !== 'all';
  pane.classList.add('scenery-pane');
  const brush = buildSceneryBrushSize(ctx, 'scenery');
  const groups = element('div', 'scenery-groups');
  groups.setAttribute('role', 'group');
  groups.setAttribute('aria-label', 'Scenery category');
  const biomes = element('div', 'scenery-biomes');
  biomes.setAttribute('role', 'group');
  biomes.setAttribute('aria-label', 'Habitat biome');
  const biomeButtons = new Map<number, HTMLButtonElement>();
  const grid = element('div', 'card-grid scenery-grid');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Scenery item');
  const detail = element('p', 'ui-help scenery-detail');
  detail.setAttribute('role', 'status');
  const rotate = element('button', 'ui-button build-action');
  rotate.type = 'button';
  rotate.append(icon('rotateRight', 16), document.createTextNode('Rotate (R)'));
  rotate.setAttribute('aria-label', 'Rotate scenery piece');
  rotate.setAttribute('aria-keyshortcuts', 'R');
  rotate.addEventListener('click', () => ctx.actions.rotatePiece());

  const eyedropper = element('button', 'ui-button build-action scenery-eyedropper-btn');
  eyedropper.type = 'button';
  eyedropper.append(icon('eyedropper', 16), document.createTextNode('Eyedropper (I)'));
  eyedropper.setAttribute('aria-label', 'Scenery eyedropper');
  eyedropper.setAttribute('aria-keyshortcuts', 'I');
  eyedropper.setAttribute('aria-pressed', String(Boolean(ctx.actions.sceneryEyedropper?.())));
  eyedropper.title = 'Sample any placed scenery, wall, roof, or prop (hotkey I).';
  eyedropper.addEventListener('click', () => {
    const next = !ctx.actions.sceneryEyedropper?.();
    if (next) ctx.actions.setAlternate(false);
    ctx.actions.setSceneryEyedropper?.(next);
    if (next) ctx.chooseTool('scenery');
    eyedropper.setAttribute('aria-pressed', String(next));
  });

  const actionRow = element('div', 'scenery-action-row');
  actionRow.append(rotate);
  if (!zooRestricted) actionRow.append(eyedropper);
  if (!zooRestricted && ctx.actions.openAreaBlueprints) {
    const bpBtn = element('button', 'ui-button build-action blueprint-open-btn');
    bpBtn.type = 'button';
    bpBtn.append(icon('scenery', 16), document.createTextNode('Blueprints'));
    bpBtn.setAttribute('aria-label', 'Area Blueprints');
    bpBtn.title =
      'Area Blueprints: copy, rotate, save & stamp multi-tile scenery, walls, roofs and paths.';
    bpBtn.addEventListener('click', () => ctx.actions.openAreaBlueprints?.());
    actionRow.append(bpBtn);
  }

  // Height-lock pill shown when Ctrl-to-copy-height or Tile Inspector Copy Height is active.
  const heightLockPill = element('div', 'scenery-height-lock-pill');
  heightLockPill.setAttribute('role', 'status');
  heightLockPill.hidden = true;
  const heightLockText = element('span', 'scenery-height-lock-text');
  const heightLockClear = element('button', 'scenery-height-lock-clear', '×');
  heightLockClear.type = 'button';
  heightLockClear.setAttribute('aria-label', 'Clear locked height');
  heightLockClear.title = 'Clear height lock';
  heightLockClear.addEventListener('click', () => {
    ctx.actions.clearSceneryHeightLock?.();
    syncProControls();
  });
  heightLockPill.append(heightLockText, heightLockClear);

  // Compact primary / secondary colour pickers (persisted in Save v59 tile element style byte).
  const colourRow = element('div', 'scenery-colour-row');
  const makeColourSelect = (ariaLabel: string) => {
    const select = element('select', 'ride-mode-select scenery-colour-select');
    select.setAttribute('aria-label', ariaLabel);
    SCENERY_COLOURS.forEach((c, idx) => {
      const opt = element('option', undefined, c.name);
      opt.value = String(idx);
      select.append(opt);
    });
    return select;
  };
  const primarySelect = makeColourSelect('Primary scenery colour');
  const secondarySelect = makeColourSelect('Secondary scenery colour');
  const [initPrimary, initSecondary] = ctx.actions.sceneryColours?.() ?? [0, 0];
  primarySelect.value = String(initPrimary);
  secondarySelect.value = String(initSecondary);
  const onColourChange = () => {
    ctx.actions.setSceneryColours?.(
      Number(primarySelect.value) || 0,
      Number(secondarySelect.value) || 0,
    );
  };
  primarySelect.addEventListener('change', onColourChange);
  secondarySelect.addEventListener('change', onColourChange);
  const primaryWrap = element('label', 'scenery-colour-field');
  primaryWrap.append(element('span', 'stat-label', 'Primary'), primarySelect);
  const secondaryWrap = element('label', 'scenery-colour-field');
  secondaryWrap.append(element('span', 'stat-label', 'Secondary'), secondarySelect);
  colourRow.append(primaryWrap, secondaryWrap);

  const themes = element('div', 'scenery-themes');
  themes.setAttribute('role', 'group');
  themes.setAttribute('aria-label', 'Scenery theme');
  const themeButtons = new Map<string, HTMLButtonElement>();
  const height = element('input', 'count-input');
  height.type = 'number';
  height.min = '0';
  height.max = '30';
  height.value = '0';
  const heightRow = element('label', 'stat-row scenery-piece-option');
  heightRow.append(element('span', 'stat-label', 'Height above ground'), height);
  height.addEventListener('change', () => {
    height.value = String(Math.max(0, Math.min(30, Math.floor(Number(height.value) || 0))));
    ctx.actions.clearSceneryHeightLock?.();
    ctx.actions.setSceneryHeight(Number(height.value));
    syncProControls();
  });
  const text = element('input', 'ride-mode-select');
  text.type = 'text';
  text.maxLength = 48;
  const textRow = element('label', 'stat-row scenery-piece-option');
  textRow.append(element('span', 'stat-label', 'Sign text'), text);
  text.addEventListener('input', () => ctx.actions.setSceneryText(text.value));

  let lockedThemes = new Set<number>();
  let lockedZoo = new Set<number>();
  let themeId = '';
  let category = SCENERY_GROUPS[0]!.category;
  let biomeFilter = 0;
  let selected: SceneryItem = SceneryItem.OakTree;
  const cards: Array<{
    button: HTMLButtonElement;
    canvas: HTMLCanvasElement;
    entry: SceneryEntry;
  }> = [];
  const groupButtons = new Map<SceneryCategory, HTMLButtonElement>();
  let stamp = '';

  const parentWindow = () =>
    ctx.windows.get(
      pickerMode === 'habitat'
        ? 'habitat-features'
        : pickerMode === 'zoo-viewing'
          ? 'zoo-viewing'
          : 'scenery',
    );
  const choose = (entry: SceneryEntry): void => {
    if (ctx.actions.sceneryEyedropper?.()) {
      ctx.actions.setSceneryEyedropper?.(false);
      eyedropper.setAttribute('aria-pressed', 'false');
    }
    if (entry.index !== selected) {
      height.value = '0';
      ctx.actions.setSceneryHeight(0);
    }
    selected = entry.index;
    ctx.actions.setSceneryItem(entry.index);
    refreshSelection();
  };

  function syncProControls(): void {
    if (!zooRestricted) {
      const eyeOn = Boolean(ctx.actions.sceneryEyedropper?.());
      eyedropper.setAttribute('aria-pressed', String(eyeOn));
      const [p, s] = ctx.actions.sceneryColours?.() ?? [0, 0];
      if (primarySelect.value !== String(p)) primarySelect.value = String(p);
      if (secondarySelect.value !== String(s)) secondarySelect.value = String(s);
    }
    const lock = ctx.actions.sceneryHeightLock?.() ?? null;
    if (lock) {
      heightLockPill.hidden = false;
      heightLockPill.dataset.transient = String(lock.transient);
      heightLockText.textContent = lock.transient
        ? `Ctrl height lock · Z ${lock.z} (${lock.sourceLabel})`
        : `Height locked · Z ${lock.z} (${lock.sourceLabel})`;
      heightLockClear.hidden = lock.transient;
    } else {
      heightLockPill.hidden = true;
    }
  }

  function refreshSelection(): void {
    for (const card of cards)
      card.button.setAttribute('aria-pressed', String(card.entry.index === selected));
    const definition = SCENERY_BY_ID[selected]!;
    const passThrough = definition.passThrough ? ' · Pass-through (fits over paths & tracks)' : '';
    const modularCue =
      definition.edgeWall || definition.roof
        ? ' · Shift+move stacks height · Ctrl copies height'
        : ' · Shift+move stacks · Ctrl copies Z';
    detail.textContent = `${definition.name} · ${formatMoney(definition.priceCents)} · ${definition.blurb}${passThrough}${modularCue}`;
    heightRow.hidden = zooRestricted && !definition.edgeWall && !definition.roof;
    textRow.hidden = !definition.sign;
    brush.select.disabled = !canBrushScenery(selected);
    brush.select.title = brush.select.disabled ? 'Choose a plant that supports the brush.' : '';
    brush.select.value = brush.select.disabled
      ? '1'
      : String(ctx.actions.sceneryBrushSize('scenery'));
    const turns = sceneryRotates(selected);
    rotate.disabled = !turns;
    rotate.title = turns ? 'Turn the piece before placing it.' : 'Looks the same from every side.';
    syncProControls();
    const win = parentWindow();
    if (win) {
      const prefix =
        pickerMode === 'habitat' ? 'Habitat' : pickerMode === 'zoo-viewing' ? 'Viewing' : 'Scenery';
      win.setCollapsedSummary(`${prefix} · ${definition.name}`);
      win.setMobileQuickActions(
        turns
          ? [
              {
                id: 'rotate-scenery',
                label: 'Rotate scenery piece',
                icon: 'rotateRight',
                onClick: () => ctx.actions.rotatePiece(),
              },
            ]
          : [],
      );
    }
  }

  function showUnavailable(message: string): void {
    detail.textContent = message;
    heightRow.hidden = true;
    textRow.hidden = true;
    rotate.disabled = true;
    rotate.title = message;
    brush.select.disabled = true;
    brush.select.title = message;
    brush.select.value = '1';
    ctx.actions.setSceneryItem(-1);
  }

  function showPieces(): void {
    for (const [id, button] of themeButtons)
      button.setAttribute('aria-pressed', String(id === themeId));
    for (const [value, groupButton] of groupButtons)
      groupButton.setAttribute('aria-pressed', String(value === category));
    for (const [value, biomeButton] of biomeButtons)
      biomeButton.setAttribute('aria-pressed', String(value === biomeFilter));
    cards.length = 0;
    grid.replaceChildren();
    grid.scrollTop = 0;
    groups.hidden = themeId !== '';
    const showBiomeBar = habitatOnly || (themeId === '' && category === SceneryCategory.Habitat);
    biomes.hidden = !showBiomeBar;
    const theme = WORLD_THEMES.find(({ id }) => id === themeId);
    if (theme && lockedThemes.has(sceneryThemeResearchId(theme))) {
      showUnavailable(`Research ${theme.label} to build these pieces.`);
      return;
    }
    const entries =
      pickerMode === 'habitat'
        ? sceneryInHabitatPicker(biomeFilter)
        : pickerMode === 'zoo-viewing'
          ? [
              SceneryItem.ViewingGalleryShelter,
              SceneryItem.KeeperTalkPodium,
              SceneryItem.WaterFilter,
              SceneryItem.CoralReefCluster,
              SceneryItem.KelpForest,
              SceneryItem.SunkenShipwreck,
              SceneryItem.DolphinJumpRing,
              SceneryItem.AviaryMeshCanopy,
              SceneryItem.AviaryPerchTree,
              SceneryItem.AquariumBleachers,
              SceneryItem.MarineShowPodium,
            ]
              .map((id) => SCENERY_BY_ID[id])
              .filter((definition): definition is SceneryDefinition => !!definition)
              .map((definition) => ({ index: definition.id, definition }))
          : theme
            ? sceneryInTheme(theme.id)
            : category === SceneryCategory.Habitat
              ? sceneryInHabitat(biomeFilter)
              : sceneryInGroup(category);
    for (const entry of entries) {
      const card = element('button', 'ride-card scenery-card');
      card.type = 'button';
      card.dataset.sceneryItem = String(entry.index);
      card.disabled = lockedZoo.has(habitatResearchId(entry.index));
      card.title = card.disabled
        ? 'Research this item before placing it.'
        : sceneryTooltip(entry.definition);
      card.setAttribute(
        'aria-label',
        `${entry.definition.name}, ${formatMoney(entry.definition.priceCents)}`,
      );
      const canvas = element('canvas', 'scenery-thumbnail');
      canvas.setAttribute('aria-hidden', 'true');
      card.append(
        canvas,
        element('span', 'ride-card-name', entry.definition.name),
        element('span', 'ride-card-cost', formatMoney(entry.definition.priceCents)),
      );
      card.addEventListener('click', () => {
        if (zooRestricted) ctx.chooseTool('scenery');
        choose(entry);
        if (ctx.windows.mobile) parentWindow()?.setCollapsed(true);
      });
      grid.append(card);
      cards.push({ button: card, canvas, entry });
    }
    stamp = '';
    const available = cards.filter(({ button }) => !button.disabled);
    const first = available.find((card) => card.entry.index === selected) ?? available[0];
    if (first) choose(first.entry);
    else showUnavailable('Research is required for these pieces.');
  }

  const browseThemes = sceneryBrowseThemes();
  if (!zooRestricted) {
    for (const { id, label } of [{ id: '', label: 'General' }, ...browseThemes]) {
      const button = element('button', 'ui-button scenery-theme', label);
      button.type = 'button';
      button.addEventListener('click', () => {
        if (themeId === id) return;
        themeId = id;
        showPieces();
      });
      themeButtons.set(id, button);
      themes.append(button);
    }
  }

  for (const group of SCENERY_GROUPS) {
    const groupButton = element('button', 'ui-button scenery-group', group.label);
    groupButton.type = 'button';
    groupButton.setAttribute('aria-pressed', 'false');
    groupButton.addEventListener('click', () => {
      category = group.category;
      showPieces();
    });
    groupButtons.set(group.category, groupButton);
    groups.append(groupButton);
  }
  for (const option of HABITAT_BIOME_FILTERS) {
    const biomeButton = element('button', 'ui-button scenery-biome', option.label);
    biomeButton.type = 'button';
    biomeButton.dataset.biome = option.id;
    biomeButton.setAttribute('aria-pressed', String(option.biome === biomeFilter));
    biomeButton.addEventListener('click', () => {
      if (biomeFilter === option.biome) return;
      biomeFilter = option.biome;
      showPieces();
    });
    biomeButtons.set(option.biome, biomeButton);
    biomes.append(biomeButton);
  }
  const footer = element('div', 'scenery-footer');
  footer.append(detail, actionRow);
  if (!zooRestricted) pane.prepend(themes);
  if (!zooRestricted) pane.append(groups);
  pane.append(
    biomes,
    grid,
    footer,
    heightLockPill,
    brush.row,
    ...(!zooRestricted ? [colourRow] : []),
    heightRow,
    textRow,
  );
  showPieces();

  return {
    selectSampled(item: SceneryItem, primaryColor: number, secondaryColor: number) {
      const def = SCENERY_BY_ID[item];
      if (!def || def.rideOnly) return;
      if (!zooRestricted) {
        if (def.theme) {
          themeId = def.theme;
        } else {
          themeId = '';
          category = def.category;
          if (def.category === SceneryCategory.Habitat) biomeFilter = 0;
        }
      }
      selected = item;
      ctx.actions.setSceneryColours?.(primaryColor, secondaryColor);
      primarySelect.value = String(primaryColor);
      secondarySelect.value = String(secondaryColor);
      showPieces();
      const matched = cards.find((c) => c.entry.index === item);
      if (matched) {
        choose(matched.entry);
        matched.button.scrollIntoView({ block: 'nearest' });
      }
      syncProControls();
    },
    /** Draws card pictures once their atlas pages are loaded, and again when the view turns. */
    update(snapshot) {
      syncProControls();
      const zooIds = snapshot?.zoo?.lockedResearchIds ?? [];
      const themeIds = snapshot?.research.lockedSceneryThemes ?? [];
      const zooChanged =
        zooIds.length !== lockedZoo.size || zooIds.some((id) => !lockedZoo.has(id));
      const themesChanged =
        themeIds.length !== lockedThemes.size || themeIds.some((id) => !lockedThemes.has(id));
      if (zooChanged) lockedZoo = new Set(zooIds);
      if (themesChanged) {
        lockedThemes = new Set(themeIds);
        for (const theme of WORLD_THEMES) {
          const button = themeButtons.get(theme.id);
          if (!button) continue;
          const locked = lockedThemes.has(sceneryThemeResearchId(theme));
          button.toggleAttribute('data-locked', locked);
          if (locked) button.setAttribute('aria-description', 'Research required');
          else button.removeAttribute('aria-description');
        }
      }
      if (zooChanged || themesChanged) showPieces();

      const rotation = ctx.actions.camera().rotation;
      const doneStamp = `done:${rotation}`;
      if (stamp === doneStamp) return;
      const pendingStamp = `pending:${rotation}:${spritePages.version}`;
      if (stamp === pendingStamp) return;
      let complete = true;
      for (const card of cards) {
        if (card.canvas.dataset.preview === doneStamp) continue;
        const drawn = drawThumbnail(
          card.canvas,
          sceneryThumbnailKey(card.entry.definition, rotation),
        );
        if (drawn) card.canvas.dataset.preview = doneStamp;
        else complete = false;
      }
      stamp = complete ? doneStamp : pendingStamp;
    },
  };
}
