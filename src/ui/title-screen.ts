import { createScenarioEditor } from '../editor/scenario-editor';
import type {
  CustomScenarioMeta,
  CustomScenarioRecord,
  CustomScenarioStore,
} from '../editor/custom-scenarios-store';
import type { ScenarioProgress } from '../save/scenario-progress';
import { restrictionLines } from '../sim/scenario/restrictions';
import type { SaveSlotMeta, SlotStore } from '../save/slot-store';
import { LedgerCategory } from '../sim/economy/ledger';
import { ObjectiveKind } from '../sim/scenario/scenario';
import type { ScenarioCategory, ScenarioDef } from '../sim/scenario/scenario';
import { scenarioDisplayName } from '../sim/scenario/catalog';
import { button, element, fileChooser } from './dom';
import { deadlineLabel } from './objective';
import { formatMoney } from './format';
import { slotRow } from './slot-list';
import { TitleBgSlideshow } from './title-bg';

export const SOURCE_REPOSITORY_URL = 'https://github.com/tilework-tech/opencoaster';
export const NORI_URL = 'https://noriagentic.com/';
export const BUILD_STORY_URL = 'https://12gramsofcarbon.com/p/agentics-its-never-been-easier-to';
export const TRAILER_URL = 'https://youtu.be/sdc8Wgl4uwQ';

const SCENARIO_CATEGORIES: ReadonlyArray<{ id: ScenarioCategory; label: string }> = [
  { id: 'beginner', label: 'Beginner Parks' },
  { id: 'challenging', label: 'Challenging Parks' },
  { id: 'expert', label: 'Expert Parks' },
  { id: 'other', label: 'Other Parks' },
];

export interface TitleActions {
  newGame(def: ScenarioDef): void;
  sandbox(): void;
  multiplayer(): void;
  /** Opens the live in-game Isometric Scenario Editor. */
  openScenarioEditor?(): void;
  /** Starts a saved Custom Scenario in live Day-1 play. */
  playCustomScenario?(record: CustomScenarioRecord): void;
  /** Starts a saved Custom Scenario and opens Multiplayer hosting immediately. */
  hostCustomScenario?(record: CustomScenarioRecord): void;
  /** Reopens a saved Custom Scenario inside the Isometric Scenario Editor. */
  editCustomScenario?(record: CustomScenarioRecord): void;
  /** Starts the chosen scenario and opens Multiplayer hosting immediately with a room code. */
  hostScenario?(def: ScenarioDef): void;
  /** Loads the chosen save slot and opens Multiplayer hosting immediately with a room code. */
  hostSlot?(slot: SaveSlotMeta): void;
  loadSlot(slot: SaveSlotMeta): void;
  importFile(file: File): void;
}

/** Title screen: start a scenario, continue the newest save, load or import a save. */
export class TitleScreen {
  private readonly root = element('div', 'title-screen title-screen-has-bg');
  private readonly background = new TitleBgSlideshow();
  private readonly panel = element('div', 'title-panel');
  private readonly trailerBadge = trailerBadgeLink();
  private readonly message = element('p', 'title-message');
  private readonly chooser: HTMLInputElement;
  private editor: HTMLElement | undefined;
  private selectedCategory: ScenarioCategory | 'custom' = 'beginner';
  private selectedScenarioId = '';
  private customList: CustomScenarioMeta[] = [];

  constructor(
    parent: HTMLElement,
    private readonly scenarios: readonly ScenarioDef[],
    private readonly slots: SlotStore,
    private readonly actions: TitleActions,
    private readonly progress: () => ScenarioProgress = () => ({}),
    private readonly customScenarios?: CustomScenarioStore,
  ) {
    this.root.setAttribute('aria-label', 'Title screen');
    this.chooser = fileChooser((file) => actions.importFile(file));
    this.root.append(this.background.element, this.panel, this.trailerBadge, this.chooser);
    parent.append(this.root);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  show(): void {
    this.root.hidden = false;
    this.background.start();
    this.message.textContent = '';
    void this.showMenu();
  }

  hide(): void {
    this.background.stop();
    this.root.hidden = true;
  }

  showError(text: string): void {
    this.message.textContent = text;
  }

  private async showMenu(restoreEditorFocus = false): Promise<void> {
    this.panel.classList.remove('scenario-panel');
    this.trailerBadge.hidden = false;
    const saves = await this.listSaves();
    const continueButton = button('Continue', () => {
      if (saves[0]) this.actions.loadSlot(saves[0]);
    });
    continueButton.disabled = saves.length === 0;
    const editorButton = button('Scenario Editor', () => {
      if (this.actions.openScenarioEditor) this.actions.openScenarioEditor();
      else this.showEditor();
    });
    this.panel.replaceChildren(
      element('h1', 'title-heading', 'OpenCoaster'),
      element('p', 'title-tagline', 'Build the park, keep the guests happy, balance the books.'),
      button('New game', () => this.showScenarios()),
      button('Sandbox', () => this.actions.sandbox(), 'menu-button secondary'),
      continueButton,
      button('Multiplayer', () => this.actions.multiplayer()),
      editorButton,
      button('Load game', () => this.showSaves(saves.slice())),
      button('Import save file', () => this.chooser.click()),
      this.message,
      sourceFooter(),
    );
    if (restoreEditorFocus) editorButton.focus();
  }

  private showEditor(): void {
    this.editor ??= createScenarioEditor({
      back: () => void this.showMenu(true),
      play: (def) => this.actions.newGame(def),
    });
    this.trailerBadge.hidden = true;
    this.panel.classList.add('scenario-panel');
    this.panel.replaceChildren(this.editor);
    this.editor.querySelector('h1')?.focus();
  }

  private showScenarios(): void {
    this.trailerBadge.hidden = true;
    this.selectedCategory =
      SCENARIO_CATEGORIES.find((category) =>
        this.scenarios.some((scenario) => (scenario.category ?? 'beginner') === category.id),
      )?.id ?? 'beginner';
    this.selectedScenarioId =
      this.scenarios.find((scenario) => (scenario.category ?? 'beginner') === this.selectedCategory)
        ?.id ?? '';
    this.panel.classList.add('scenario-panel');
    void this.refreshCustomScenarios().then(() => this.renderScenarioSelection());
    this.renderScenarioSelection();
  }

  private async refreshCustomScenarios(): Promise<void> {
    if (!this.customScenarios) {
      this.customList = [];
      return;
    }
    try {
      this.customList = await this.customScenarios.list();
    } catch {
      this.customList = [];
    }
  }

  private async withCustomRecord(
    id: string,
    handler: (record: CustomScenarioRecord) => void,
  ): Promise<void> {
    if (!this.customScenarios) return;
    try {
      const record = await this.customScenarios.get(id);
      if (!record) {
        this.showError('That custom scenario no longer exists.');
        return;
      }
      handler(record);
    } catch (err) {
      this.showError(`Could not open custom scenario: ${(err as Error).message}`);
    }
  }

  private renderScenarioSelection(): void {
    const categoryTabs = element('div', 'scenario-category-tabs');
    categoryTabs.setAttribute('role', 'tablist');
    categoryTabs.setAttribute('aria-label', 'Scenario difficulty');
    const completed = this.progress();
    for (const category of SCENARIO_CATEGORIES) {
      const inCategory = this.scenarios.filter(
        (scenario) => (scenario.category ?? 'beginner') === category.id,
      );
      const won = inCategory.filter((scenario) => completed[scenario.id]).length;
      const tab = button(
        inCategory.length > 0 ? `${category.label} (${won}/${inCategory.length})` : category.label,
        () => {
          this.selectedCategory = category.id;
          this.selectedScenarioId =
            this.scenarios.find((scenario) => (scenario.category ?? 'beginner') === category.id)
              ?.id ?? '';
          this.renderScenarioSelection();
        },
        'scenario-category-tab',
      );
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(this.selectedCategory === category.id));
      categoryTabs.append(tab);
    }

    if (this.customScenarios) {
      const customTab = button(
        this.customList.length > 0
          ? `Custom Scenarios (${this.customList.length})`
          : 'Custom Scenarios',
        () => {
          this.selectedCategory = 'custom';
          this.selectedScenarioId = this.customList[0]?.id ?? '';
          this.renderScenarioSelection();
          void this.refreshCustomScenarios().then(() => {
            if (this.selectedCategory === 'custom') {
              if (!this.customList.some((m) => m.id === this.selectedScenarioId)) {
                this.selectedScenarioId = this.customList[0]?.id ?? '';
              }
              this.renderScenarioSelection();
            }
          });
        },
        'scenario-category-tab',
      );
      customTab.setAttribute('role', 'tab');
      customTab.setAttribute('aria-selected', String(this.selectedCategory === 'custom'));
      categoryTabs.append(customTab);
    }

    if (this.selectedCategory === 'custom') {
      this.renderCustomScenarioSelection(categoryTabs);
      return;
    }

    const scenarios = this.scenarios.filter(
      (scenario) => (scenario.category ?? 'beginner') === this.selectedCategory,
    );
    const list = element('div', 'scenario-list');
    list.setAttribute('role', 'list');
    for (const def of scenarios) {
      const card = element('article', 'scenario-card');
      card.setAttribute('role', 'listitem');
      card.classList.toggle('selected', def.id === this.selectedScenarioId);
      card.classList.toggle('completed', Boolean(completed[def.id]));
      const choose = button(
        def.name,
        () => {
          this.selectedScenarioId = def.id;
          this.renderScenarioSelection();
        },
        'scenario-choice',
      );
      choose.setAttribute('aria-pressed', String(def.id === this.selectedScenarioId));
      const details = element('div', 'scenario-card-details');
      details.append(
        choose,
        element('p', 'scenario-objective', objectiveText(def)),
        element('p', 'scenario-rank', scenarioRankText(def)),
        element('p', 'scenario-map-size', `Map size: ${def.mapWidth} × ${def.mapHeight} tiles`),
        element('p', 'scenario-description', def.description ?? ''),
        ...scenarioTerrainLines(def)
          .slice(0, 1)
          .map((line) => element('p', 'scenario-terrain', line)),
      );
      card.append(
        scenarioPreview(def, 'scenario-card-preview'),
        details,
        ...(completed[def.id] ? [element('p', 'scenario-status', 'Completed')] : []),
        button('Start', () => this.actions.newGame(def), 'menu-button scenario-card-start'),
      );
      list.append(card);
    }

    const selected = scenarios.find((scenario) => scenario.id === this.selectedScenarioId);
    const preview = element('section', 'scenario-preview-panel');
    if (selected) {
      preview.append(
        scenarioPreview(selected, 'scenario-map-preview'),
        element('h2', 'scenario-preview-name', selected.name),
        element('p', 'scenario-description', selected.description ?? ''),
        ...scenarioTerrainLines(selected).map((line) => element('p', 'scenario-terrain', line)),
        element('p', 'scenario-objective', objectiveText(selected)),
        element('p', 'scenario-rules', scenarioRulesText(selected)),
        element('p', 'scenario-rank', scenarioRankText(selected)),
        element(
          'p',
          'scenario-status',
          completed[selected.id]
            ? `Completed ${new Date(completed[selected.id].completedAt).toLocaleDateString()}`
            : 'Not completed',
        ),
        element(
          'p',
          'scenario-map-size',
          `Map size: ${selected.mapWidth} × ${selected.mapHeight} tiles`,
        ),
        element('p', 'scenario-meta', `Starting cash ${formatMoney(selected.startingCash)}`),
        (() => {
          const actionsRow = element('div', 'scenario-preview-actions');
          if (this.actions.hostScenario) {
            actionsRow.append(
              button(
                'Host Co-op',
                () => this.actions.hostScenario?.(selected),
                'menu-button secondary scenario-host-coop',
              ),
            );
          }
          actionsRow.append(
            button('Start', () => this.actions.newGame(selected), 'menu-button scenario-start'),
          );
          return actionsRow;
        })(),
      );
    } else {
      preview.append(element('p', 'scenario-empty', 'No parks in this category yet.'));
    }

    const browser = element('div', 'scenario-browser');
    browser.append(list, preview);

    this.panel.replaceChildren(
      element('h1', 'title-heading', 'New game'),
      categoryTabs,
      browser,
      button('Back', () => void this.showMenu(), 'menu-button secondary'),
      this.message,
    );
  }

  private renderCustomScenarioSelection(categoryTabs: HTMLElement): void {
    const list = element('div', 'scenario-list');
    list.setAttribute('role', 'list');

    if (this.customList.length === 0) {
      list.append(
        element(
          'p',
          'scenario-empty',
          'No custom scenarios saved yet. Build one in the Isometric Scenario Editor!',
        ),
      );
    } else {
      for (const meta of this.customList) {
        const card = element('article', 'scenario-card');
        card.setAttribute('role', 'listitem');
        card.classList.toggle('selected', meta.id === this.selectedScenarioId);
        const choose = button(
          meta.name,
          () => {
            this.selectedScenarioId = meta.id;
            this.renderScenarioSelection();
          },
          'scenario-choice',
        );
        choose.setAttribute('aria-pressed', String(meta.id === this.selectedScenarioId));
        const details = element('div', 'scenario-card-details');
        details.append(
          choose,
          element('p', 'scenario-objective', meta.objectiveText),
          element('p', 'scenario-map-size', `Map size: ${meta.mapWidth} × ${meta.mapHeight} tiles`),
          element('p', 'scenario-description', meta.description ?? ''),
        );
        if (meta.thumbnailDataUrl) {
          const img = element('img', 'custom-scenario-thumb-small') as HTMLImageElement;
          img.src = meta.thumbnailDataUrl;
          img.alt = `${meta.name} preview`;
          card.append(img);
        }
        card.append(
          details,
          button(
            'Play',
            () =>
              void this.withCustomRecord(meta.id, (rec) => this.actions.playCustomScenario?.(rec)),
            'menu-button scenario-card-start',
          ),
        );
        list.append(card);
      }
    }

    const selected =
      this.customList.find((m) => m.id === this.selectedScenarioId) ?? this.customList[0];
    if (selected) this.selectedScenarioId = selected.id;
    const preview = element('section', 'scenario-preview-panel');
    if (selected) {
      if (selected.thumbnailDataUrl) {
        const img = element('img', 'custom-scenario-thumb') as HTMLImageElement;
        img.src = selected.thumbnailDataUrl;
        img.alt = `${selected.name} preview`;
        preview.append(img);
      }
      const actionsRow = element('div', 'custom-scenario-actions');
      actionsRow.append(
        button(
          'Play',
          () =>
            void this.withCustomRecord(selected.id, (rec) =>
              this.actions.playCustomScenario?.(rec),
            ),
          'menu-button scenario-start',
        ),
      );
      if (this.actions.hostCustomScenario) {
        actionsRow.append(
          button(
            'Host Co-op',
            () =>
              void this.withCustomRecord(selected.id, (rec) =>
                this.actions.hostCustomScenario?.(rec),
              ),
            'menu-button secondary',
          ),
        );
      }
      if (this.actions.editCustomScenario) {
        actionsRow.append(
          button(
            'Edit',
            () =>
              void this.withCustomRecord(selected.id, (rec) =>
                this.actions.editCustomScenario?.(rec),
              ),
            'menu-button secondary',
          ),
        );
      }
      actionsRow.append(
        button(
          'Delete',
          () => {
            if (!this.customScenarios) return;
            void this.customScenarios
              .remove(selected.id)
              .then(() => this.refreshCustomScenarios())
              .then(() => {
                this.selectedScenarioId = this.customList[0]?.id ?? '';
                this.renderScenarioSelection();
              })
              .catch((err: Error) =>
                this.showError(`Could not delete custom scenario: ${err.message}`),
              );
          },
          'menu-button secondary',
        ),
      );
      preview.append(
        element('h2', 'scenario-preview-name', selected.name),
        element('p', 'scenario-description', selected.description ?? ''),
        element('p', 'scenario-objective', selected.objectiveText),
        element(
          'p',
          'scenario-map-size',
          `Map size: ${selected.mapWidth} × ${selected.mapHeight} tiles`,
        ),
        element('p', 'scenario-meta', `Starting cash ${formatMoney(selected.startingCash)}`),
        actionsRow,
      );
    } else {
      preview.append(
        element(
          'p',
          'scenario-empty',
          'Save a park in Step 5 of the Scenario Editor to see it here.',
        ),
        ...(this.actions.openScenarioEditor
          ? [
              button(
                'Open Scenario Editor',
                () => this.actions.openScenarioEditor?.(),
                'menu-button',
              ),
            ]
          : []),
      );
    }

    const browser = element('div', 'scenario-browser');
    browser.append(list, preview);
    this.panel.replaceChildren(
      element('h1', 'title-heading', 'New game'),
      categoryTabs,
      browser,
      button('Back', () => void this.showMenu(), 'menu-button secondary'),
      this.message,
    );
  }

  private showSaves(saves: SaveSlotMeta[]): void {
    this.trailerBadge.hidden = true;
    const list = element('div', 'slot-list');
    const render = () => {
      list.replaceChildren(
        ...(saves.length === 0
          ? [element('p', 'slot-empty', 'No saved games yet.')]
          : saves.map((slot) =>
              slotRow(slot, this.scenarioName(slot.scenarioId), {
                load: (s) => this.actions.loadSlot(s),
                host: this.actions.hostSlot ? (s) => this.actions.hostSlot?.(s) : undefined,
                remove: (s) => {
                  this.slots
                    .remove(s.id)
                    .then(() => {
                      saves.splice(saves.indexOf(s), 1);
                      render();
                    })
                    .catch((err: Error) =>
                      this.showError(`Could not delete that save: ${err.message}`),
                    );
                },
              }),
            )),
      );
    };
    render();
    this.panel.replaceChildren(
      element('h1', 'title-heading', 'Load game'),
      list,
      button('Back', () => void this.showMenu(), 'menu-button secondary'),
      this.message,
    );
  }

  private scenarioName(id: string): string {
    return scenarioDisplayName(id);
  }

  /** Saves storage can fail (private browsing, quota); the title screen shows that instead of breaking. */
  private async listSaves(): Promise<SaveSlotMeta[]> {
    try {
      return await this.slots.list();
    } catch (err) {
      this.message.textContent = `Saved games are unavailable: ${(err as Error).message}`;
      return [];
    }
  }
}

function scenarioPreview(scenario: ScenarioDef, className: string): HTMLImageElement {
  const image = element('img', className);
  const base = `${import.meta.env.BASE_URL}scenario-previews/${encodeURIComponent(scenario.id)}`;
  image.src = `${base}@1x.png`;
  image.srcset = `${base}@2x.png 2x`;
  image.alt = `${scenario.name} scenario preview`;
  image.draggable = false;
  return image;
}

/** The scenario's terrain and challenge notes, labelled for the scenario list. */
export function scenarioTerrainLines(scenario: ScenarioDef): string[] {
  return [
    ...(scenario.landscape ? [`Terrain: ${scenario.landscape}`] : []),
    ...(scenario.challenge ? [`Challenge: ${scenario.challenge}`] : []),
  ];
}

function scenarioRankText(scenario: ScenarioDef): string {
  const category = scenario.category ?? 'beginner';
  const label = `${category[0].toUpperCase()}${category.slice(1)}`;
  return `${category === 'other' ? 'Category' : 'Difficulty'}: ${label}`;
}

export function objectiveText(scenario: ScenarioDef): string {
  const objective = scenario.objective;
  if (objective.kind === ObjectiveKind.HaveFun) return 'Objective: have fun. No deadline.';
  const donations =
    objective.minimumDonations === undefined
      ? ''
      : ` Earn ${formatMoney(objective.minimumDonations)} in exhibit donations in the last completed month.`;
  const due = `${donations} Deadline: ${deadlineLabel(objective.byTick)}.`;
  switch (objective.kind) {
    case ObjectiveKind.Guests:
      return `Objective: attract ${objective.target} guests.${due}`;
    case ObjectiveKind.ParkValue:
      return `Objective: reach a park value of ${formatMoney(objective.target)}.${due}`;
    case ObjectiveKind.GuestsAndRating:
      return `Objective: attract ${objective.target} guests and reach a park rating of ${objective.rating}.${due}`;
    case ObjectiveKind.RepayLoanAndParkValue:
      return `Objective: repay the loan and reach a park value of ${formatMoney(objective.target)}.${due}`;
    case ObjectiveKind.MonthlyIncome:
      return `Objective: reach ${monthlyIncomeLabel(objective.categoryMask)} of ${formatMoney(objective.target)}.${due}`;
    case ObjectiveKind.QualifyingRides:
      return `Objective: build ${objective.target} qualifying rides.${due}`;
    case ObjectiveKind.BuildRides:
      return `Objective: build ${objective.target} rides.${due}`;
    case ObjectiveKind.QualifyingCoasters:
      return `Objective: build ${objective.target} qualifying coaster types.${due}`;
    case ObjectiveKind.CompleteCoasters:
      return `Objective: build ${objective.target} complete coasters.${due}`;
    case ObjectiveKind.BestRide:
      return `Objective: have a ride with excitement of at least ${objective.target}.${due}`;
  }
}

function monthlyIncomeLabel(categoryMask: number): string {
  const foodAndDrinkMask =
    (1 << LedgerCategory.FoodDrinkSales) | (1 << LedgerCategory.FoodDrinkStock);
  if (categoryMask === 1 << LedgerCategory.Donations) return 'monthly exhibit donations';
  if (categoryMask === 1 << LedgerCategory.RideTickets) return 'monthly ride ticket income';
  if (categoryMask === foodAndDrinkMask) return 'monthly food and drink profit';

  const categories: ReadonlyArray<[LedgerCategory, string]> = [
    [LedgerCategory.RideConstruction, 'ride construction'],
    [LedgerCategory.RideRunning, 'ride running'],
    [LedgerCategory.Land, 'land'],
    [LedgerCategory.Landscaping, 'landscaping'],
    [LedgerCategory.Admission, 'admission'],
    [LedgerCategory.RideTickets, 'ride tickets'],
    [LedgerCategory.ShopSales, 'shop sales'],
    [LedgerCategory.ShopStock, 'shop stock'],
    [LedgerCategory.FoodDrinkSales, 'food and drink sales'],
    [LedgerCategory.FoodDrinkStock, 'food and drink stock'],
    [LedgerCategory.Wages, 'wages'],
    [LedgerCategory.Marketing, 'marketing'],
    [LedgerCategory.Research, 'research'],
    [LedgerCategory.Interest, 'interest'],
  ];
  const selected = categories
    .filter(([category]) => (categoryMask & (1 << category)) !== 0)
    .map(([, label]) => label);
  return selected.length > 0 ? `monthly net from ${selected.join(', ')}` : 'monthly income';
}

/** The scenario's restrictions as the player reads them before starting. */
export function scenarioRulesText(def: ScenarioDef): string {
  const lines = restrictionLines(def.restrictions ?? {});
  return lines.length === 0 ? 'Park rules: no restrictions.' : `Park rules: ${lines.join(' ')}`;
}

function newTabLink(text: string, href: string, className: string): HTMLAnchorElement {
  const link = element('a', `title-footer-link ${className}`, text);
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.append(element('span', 'title-footer-hint', ' (opens in a new tab)'));
  return link;
}

function trailerBadgeLink(): HTMLAnchorElement {
  const link = element('a', 'title-trailer-badge');
  link.href = TRAILER_URL;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  const icon = element('span', 'title-trailer-badge-icon');
  icon.setAttribute('aria-hidden', 'true');
  link.append(
    icon,
    element('span', undefined, 'Watch trailer'),
    element('span', 'title-footer-hint', ' (opens in a new tab)'),
  );
  return link;
}

function sourceFooter(): HTMLElement {
  const promo = element('p', 'title-footer-row');
  promo.append(
    newTabLink(
      'Built with Nori. Use it to build your own coaster game.',
      NORI_URL,
      'title-nori-link',
    ),
  );
  const story = element('p', 'title-footer-row');
  story.append(newTabLink('Why and how we built OpenCoaster', BUILD_STORY_URL, 'title-story-link'));
  const separator = element('span', undefined, ' · ');
  separator.setAttribute('aria-hidden', 'true');
  const license = element('p', 'title-footer-row', 'Open source, MIT licensed');
  license.append(
    separator,
    newTabLink('Source on GitHub', SOURCE_REPOSITORY_URL, 'title-source-link'),
  );
  const footer = element('div', 'title-footer');
  footer.append(promo, story, license);
  return footer;
}
