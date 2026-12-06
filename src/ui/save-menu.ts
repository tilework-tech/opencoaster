import type { SaveSlotMeta, SlotStore } from '../save/slot-store';
import { scenarioDisplayName } from '../sim/scenario/catalog';
import { button, element, fileChooser, iconButton } from './dom';
import { slotRow } from './slot-list';

export interface SaveMenuActions {
  /** Saves the running game under this id and name, replacing any slot with the same id. */
  save(id: string, name: string): Promise<void>;
  load(slot: SaveSlotMeta): Promise<void>;
  remove(slot: SaveSlotMeta): Promise<void>;
  exportFile(): Promise<void>;
  importFile(file: File): Promise<void>;
  openMultiplayer?(): void;
  backToTitle(): void;
}

export interface SaveMenuContext {
  scenarioName: string;
  defaultSlotName: string;
}

function newSaveSlotId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** In-game menu over the running park: save to a slot, load, export/import a file, quit to title. */
export class SaveMenu {
  private readonly root = element('div', 'save-menu');
  private readonly panel = element('div', 'save-panel');
  private readonly message = element('p', 'save-message');
  private readonly chooser = fileChooser(
    (file) => void this.run(() => this.actions.importFile(file), 'Imported save file.'),
  );
  private context: SaveMenuContext = { scenarioName: '', defaultSlotName: '' };

  constructor(
    parent: HTMLElement,
    private readonly store: SlotStore,
    private readonly actions: SaveMenuActions,
  ) {
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Game menu');
    this.root.hidden = true;
    this.root.addEventListener('click', (event) => {
      if (event.target === this.root) this.close();
    });
    window.addEventListener(
      'keydown',
      (event) => {
        if (!this.isOpen || event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        this.close();
      },
      true,
    );
    this.root.append(this.panel, this.chooser);
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(context: SaveMenuContext): void {
    this.context = context;
    this.root.hidden = false;
    this.message.textContent = '';
    void this.render();
  }

  close(): void {
    this.root.hidden = true;
  }

  private async render(): Promise<void> {
    let saves: SaveSlotMeta[] = [];
    try {
      saves = await this.store.list();
    } catch (err) {
      this.message.textContent = `Saved games are unavailable: ${(err as Error).message}`;
    }
    const nameInput = element('input', 'save-name');
    nameInput.type = 'text';
    nameInput.value = this.context.defaultSlotName;
    nameInput.setAttribute('aria-label', 'Save name');
    const triggerSaveNew = (): void => {
      void this.run(
        () =>
          this.actions.save(
            newSaveSlotId(),
            nameInput.value.trim() || this.context.defaultSlotName,
          ),
        'Game saved.',
      );
    };
    nameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        triggerSaveNew();
      }
    });
    const list = element('div', 'slot-list');
    list.append(
      ...(saves.length === 0
        ? [element('p', 'slot-empty', 'No saved games yet.')]
        : saves.map((slot) =>
            slotRow(slot, scenarioDisplayName(slot.scenarioId), {
              load: (s) => void this.run(() => this.actions.load(s), 'Game loaded.'),
              overwrite: (s) => void this.run(() => this.actions.save(s.id, s.name), 'Game saved.'),
              remove: (s) => void this.run(() => this.actions.remove(s), 'Save deleted.'),
            }),
          )),
    );
    const saveNew = element('div', 'save-new');
    saveNew.append(
      nameInput,
      button('Save to new slot', triggerSaveNew, 'menu-button save-primary'),
    );
    const files = element('div', 'save-files');
    files.append(
      ...(this.actions.openMultiplayer
        ? [
            button('Multiplayer / Invite friends', () => {
              this.close();
              this.actions.openMultiplayer?.();
            }),
          ]
        : []),
      button(
        'Export save file',
        () => void this.run(() => this.actions.exportFile(), 'Save file downloaded.'),
      ),
      button('Import save file', () => this.chooser.click()),
      button('Back to title', () => this.actions.backToTitle(), 'menu-button secondary'),
      button('Close', () => this.close(), 'menu-button secondary'),
    );
    const header = element('div', 'save-header');
    const closeHeader = iconButton(
      'close',
      'Close Game menu',
      () => this.close(),
      'ui-titlebtn save-header-close',
      undefined,
      16,
    );
    header.append(element('span', 'save-header-title', 'Game menu'), closeHeader);
    const body = element('div', 'save-body');
    body.append(
      element('h3', 'save-section', 'Save'),
      saveNew,
      list,
      element('h3', 'save-section', 'Files'),
      files,
      this.message,
    );
    this.panel.replaceChildren(header, body);
  }

  /** Runs a menu action, reports its outcome, and refreshes the listing. */
  private async run(task: () => Promise<void>, success: string): Promise<void> {
    try {
      await task();
      this.message.textContent = success;
    } catch (err) {
      this.message.textContent = `Failed: ${(err as Error).message}`;
    }
    await this.render();
  }
}
