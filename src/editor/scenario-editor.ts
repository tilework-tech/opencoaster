import './editor.css';
import { TERRAIN_MATERIALS } from '../sim/map/styles';
import { MAX_HEIGHT } from '../sim/map/tile-map';
import type { EntranceSide, ScenarioDef, TerrainSurface } from '../sim/scenario/scenario';
import { button, downloadBytes, element, fileChooser } from '../ui/dom';
import { choice, field, group, numberField, select } from './editor-fields';
import type { Choice } from './editor-fields';
import { editorMap } from './editor-map';
import {
  objectiveSettings,
  parkSettings,
  rideSettings,
  scenerySettings,
} from './scenario-settings';
import {
  createDraft,
  MAX_EDITOR_MAP_SIZE,
  MIN_EDITOR_MAP_SIZE,
  paintDraft,
  readDraft,
  scenarioDocument,
  scenarioFromDraft,
} from './scenario-draft';
import type { Brush, ScenarioDraft, TileArea } from './scenario-draft';

const TOOLS: readonly Choice[] = [
  ['raise', 'Raise terrain'],
  ['lower', 'Lower terrain'],
  ['owned', 'Paint park land'],
  ['land', 'Paint land for sale'],
  ['rights', 'Paint rights for sale'],
  ['none', 'Paint land outside the park'],
];
const SIDES: readonly Choice[] = [
  ['north', 'North'],
  ['east', 'East'],
  ['south', 'South'],
  ['west', 'West'],
];
const SURFACES = TERRAIN_MATERIALS.map(({ key, label }) => [key, label] as const);
const MAX_FILE_BYTES = 1024 * 1024;
const newDraft = () => createDraft(`custom-${crypto.randomUUID()}`);

interface EditorActions {
  back(): void;
  play(scenario: ScenarioDef): void;
}

export function createScenarioEditor(actions: EditorActions): HTMLElement {
  let draft = newDraft();
  let lastSaved = serializeDraft();
  let tool = 'raise';
  let raiseLevel = 12;
  let lowerLevel = 0;
  let run = 2;
  let currentSection = 'map';
  let importSequence = 0;
  const undo: Array<(current: ScenarioDraft) => ScenarioDraft> = [];

  const root = element('section', 'scenario-editor');
  const title = element('h1', 'title-heading', 'Scenario Editor');
  title.tabIndex = -1;
  const status = element('p', 'editor-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-label', 'Editor status');

  const section = element('div', 'editor-settings');
  const nav = element('nav', 'editor-sections');
  nav.setAttribute('aria-label', 'Scenario settings');
  const buttons = new Map<string, HTMLButtonElement>();
  const map = editorMap(applyStroke);
  const chooser = fileChooser((file) => void openFile(file));
  chooser.accept = '.json,application/json';
  chooser.setAttribute('aria-label', 'Open scenario file');

  const undoButton = button('Undo map edit', revertStroke, 'ui-button');
  const saveButton = button('Save scenario file', saveFile, 'ui-button');
  const playButton = button('Play scenario', play, 'ui-button editor-play');
  const footer = element('div', 'editor-footer');
  footer.append(
    button('Back to title', actions.back, 'ui-button'),
    button('New scenario', reset, 'ui-button'),
    button('Open file…', () => chooser.click(), 'ui-button'),
    saveButton,
    playButton,
  );

  for (const [id, label] of [
    ['map', 'Landscape'],
    ['park', 'Park setup'],
    ['objective', 'Objectives and rules'],
    ['rides', 'Rides'],
    ['scenery', 'Scenery'],
  ]) {
    const tab = button(
      label,
      () => {
        currentSection = id;
        renderSection();
      },
      'ui-button',
    );
    nav.append(tab);
    buttons.set(id, tab);
  }

  const content = element('div', 'editor-content');
  content.append(map.panel, section);
  root.append(title, nav, content, status, footer, chooser);
  renderSection();
  refresh();
  return root;

  function report(message: string, invalid = false): void {
    status.textContent = message;
    status.classList.toggle('editor-error', invalid);
  }

  function refresh(redraw = false): void {
    if (redraw) renderSection();
    undoButton.disabled = undo.length === 0;
    try {
      map.render(scenarioFromDraft(draft));
      saveButton.disabled = false;
      playButton.disabled = false;
      report('');
    } catch (error) {
      saveButton.disabled = true;
      playButton.disabled = true;
      report((error as Error).message, true);
    }
  }

  function renderSection(): void {
    const active = document.activeElement;
    const focusedField =
      active instanceof HTMLElement && section.contains(active)
        ? active.dataset.editorField
        : undefined;
    for (const [id, tab] of buttons)
      tab.setAttribute('aria-pressed', String(id === currentSection));
    switch (currentSection) {
      case 'map':
        section.replaceChildren(...mapSettings());
        break;
      case 'park':
        section.replaceChildren(...parkSettings(draft, refresh));
        break;
      case 'objective':
        section.replaceChildren(...objectiveSettings(draft, refresh));
        break;
      case 'rides':
        section.replaceChildren(rideSettings(draft, refresh));
        break;
      case 'scenery':
        section.replaceChildren(scenerySettings(draft, refresh));
        break;
    }
    if (focusedField) {
      Array.from(section.querySelectorAll<HTMLElement>('[data-editor-field]'))
        .find((field) => field.dataset.editorField === focusedField)
        ?.focus();
    }
  }

  function mapSettings(): HTMLElement[] {
    const { map, entrance, terrain } = draft;
    const tools = select(TOOLS, tool);
    tools.addEventListener('change', () => {
      tool = tools.value;
      renderSection();
      section.querySelector('select')?.focus();
    });
    const sculpt = tool === 'raise' || tool === 'lower';
    return [
      group(
        'Paint the map',
        field('Map tool', tools),
        ...(sculpt
          ? [
              numberField(
                'Brush height',
                tool === 'raise' ? raiseLevel : lowerLevel,
                (level) => {
                  if (tool === 'raise') raiseLevel = level;
                  else lowerLevel = level;
                },
                0,
                MAX_HEIGHT,
              ),
              numberField(
                'Slope run (tiles per level)',
                run,
                (value) => {
                  run = value;
                },
                1,
                8,
              ),
            ]
          : []),
        undoButton,
      ),
      group(
        'Map size and terrain',
        numberField(
          'Map width',
          map.width,
          (value) => {
            map.width = value;
            refresh();
          },
          MIN_EDITOR_MAP_SIZE,
          MAX_EDITOR_MAP_SIZE,
        ),
        numberField(
          'Map height',
          map.height,
          (value) => {
            map.height = value;
            refresh();
          },
          MIN_EDITOR_MAP_SIZE,
          MAX_EDITOR_MAP_SIZE,
        ),
        numberField(
          'Terrain seed',
          draft.seed,
          (value) => {
            draft.seed = value;
            refresh();
          },
          0,
          0xffffffff,
        ),
        choice('Ground surface', SURFACES, terrain.surface, (value) => {
          terrain.surface = value as TerrainSurface;
          refresh();
        }),
        numberField(
          'Base height',
          terrain.baseLevel,
          (value) => {
            terrain.baseLevel = value;
            refresh();
          },
          1,
          MAX_HEIGHT - 4,
        ),
        numberField(
          'Terrain relief',
          terrain.relief,
          (value) => {
            terrain.relief = value;
            refresh();
          },
          0,
          12,
        ),
        numberField(
          'Water level',
          terrain.seaLevel,
          (value) => {
            terrain.seaLevel = value;
            refresh();
          },
          1,
          10,
        ),
      ),
      group(
        'Park entrance',
        choice('Entrance side', SIDES, entrance.side, (value) => {
          entrance.side = value as EntranceSide;
          refresh();
        }),
        numberField(
          'Entrance offset from centre',
          terrain.apronOffset ?? 0,
          (value) => {
            terrain.apronOffset = value;
            refresh();
          },
          -256,
          256,
        ),
        numberField(
          'Entrance path length',
          entrance.length,
          (value) => {
            entrance.length = value;
            refresh();
          },
          1,
          16,
        ),
        numberField(
          'Build apron height',
          terrain.buildLevel,
          (value) => {
            terrain.buildLevel = value;
            refresh();
          },
          terrain.seaLevel + 2,
          MAX_HEIGHT - 6,
        ),
        numberField(
          'Build apron width',
          terrain.buildWidth,
          (value) => {
            terrain.buildWidth = value;
            refresh();
          },
          5,
          MAX_EDITOR_MAP_SIZE,
        ),
        numberField(
          'Build apron depth',
          terrain.buildLength,
          (value) => {
            terrain.buildLength = value;
            refresh();
          },
          8,
          MAX_EDITOR_MAP_SIZE,
        ),
      ),
    ];
  }

  function applyStroke(area: TileArea): void {
    if (currentSection !== 'map') return;
    const brush: Brush =
      tool === 'raise' || tool === 'lower'
        ? { mode: tool, level: tool === 'raise' ? raiseLevel : lowerLevel, run }
        : { mode: 'land', kind: tool as 'owned' | 'land' | 'rights' | 'none' };
    try {
      const { terrain, land } = draft;
      const next = paintDraft(draft, brush, area);
      undo.push((current) => ({
        ...current,
        terrain: { ...current.terrain, shapes: terrain.shapes },
        land: { ...current.land, parcels: land.parcels },
      }));
      draft = next;
      // Rebuild bound controls because painting replaces the terrain or land object.
      renderSection();
      refresh();
    } catch (error) {
      report((error as Error).message, true);
    }
  }

  function revertStroke(): void {
    const revert = undo.at(-1);
    if (!revert) return;
    const previous = revert(draft);
    try {
      scenarioFromDraft(previous);
      undo.pop();
      draft = previous;
      refresh(true);
    } catch (error) {
      report((error as Error).message, true);
    }
  }

  async function openFile(file: File): Promise<void> {
    if (!canReplaceDraft()) return;
    const sequence = ++importSequence;
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error('Choose a scenario JSON file under 1 MB.');
      const next = readDraft(await file.text());
      if (sequence !== importSequence) return;
      map.render(scenarioFromDraft(next));
      replaceDraft(next);
      report(`Opened ${draft.name}.`);
    } catch (error) {
      if (sequence === importSequence)
        report(`Could not open scenario. ${(error as Error).message}`, true);
    }
  }

  function serializeDraft(): string {
    return JSON.stringify(scenarioDocument(draft), null, 2);
  }

  function canReplaceDraft(): boolean {
    return serializeDraft() === lastSaved || window.confirm('Discard unsaved scenario changes?');
  }

  function replaceDraft(next: ScenarioDraft): void {
    draft = next;
    lastSaved = serializeDraft();
    undo.length = 0;
    currentSection = 'map';
    refresh(true);
  }

  function reset(): void {
    if (!canReplaceDraft()) return;
    importSequence++;
    replaceDraft(newDraft());
  }

  function saveFile(): void {
    const name = draft.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    lastSaved = serializeDraft();
    const bytes = new TextEncoder().encode(lastSaved);
    downloadBytes(bytes, `${name || 'custom-park'}.json`);
    report(`Saved ${draft.name}.`);
  }

  function play(): void {
    actions.play(scenarioFromDraft(draft));
  }
}
