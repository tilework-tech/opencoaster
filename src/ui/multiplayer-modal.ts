import type { MultiplayerRoom } from '../multiplayer/room';
import { button, element, setText } from './dom';
import './multiplayer-modal.css';

function codeField(name: string, readOnly = false) {
  const label = element('label', 'mp-code-field', name);
  const input = element('textarea');
  input.rows = 3;
  input.spellcheck = false;
  input.autocapitalize = 'off';
  input.autocomplete = 'off';
  input.maxLength = 65_536;
  input.readOnly = readOnly;
  label.append(input);
  return { label, input };
}

export class MultiplayerModal {
  private readonly dialog = element('dialog', 'multiplayer-dialog');
  private readonly menu = element('div', 'mp-section');
  private readonly host = element('div', 'mp-section');
  private readonly guest = element('div', 'mp-section');
  private readonly hostCode = element('div', 'mp-section');
  private readonly players = element('ul', 'mp-players');
  private readonly status = element('p', 'mp-status');
  private readonly invite = codeField('Invite code', true);
  private readonly answer = codeField('Answer code');
  private readonly guestInvite = codeField('Invite code');
  private readonly guestAnswer = codeField('Answer code', true);
  private readonly guestReply = element('div', 'mp-section');
  private readonly generate: HTMLButtonElement;
  private readonly generateAnswer: HTMLButtonElement;
  private readonly connect: HTMLButtonElement;
  private readonly leave: HTMLButtonElement;
  private joining = false;
  private busy = false;

  constructor(
    root: HTMLElement,
    private readonly room: MultiplayerRoom,
    startHostPark: () => void,
  ) {
    const title = element('h2', '', 'Multiplayer');
    title.id = 'multiplayer-title';
    this.dialog.setAttribute('aria-labelledby', title.id);
    this.status.setAttribute('role', 'status');
    this.players.setAttribute('aria-label', 'Players');
    this.menu.append(
      element('p', '', 'Build a park together with up to four players.'),
      button(
        'Host game',
        () =>
          this.run(async () => {
            startHostPark();
            room.host();
          }),
        'ui-button',
      ),
      button(
        'Join game',
        () => {
          this.joining = true;
          this.notify('');
          this.refresh();
          this.guestInvite.input.focus();
        },
        'ui-button',
      ),
    );
    this.generate = button(
      'Generate invite',
      () =>
        this.run(async () => {
          this.invite.input.value = await room.invite();
          this.notify('Send the invite code to one player.');
        }),
      'ui-button',
    );
    this.connect = button(
      'Connect player',
      () =>
        this.run(async () => {
          await room.accept(this.answer.input.value);
          this.clearHostFields();
          this.notify('');
        }),
      'ui-button',
    );
    this.hostCode.append(
      this.invite.label,
      button('Copy invite', () => void this.copy(this.invite.input), 'ui-button'),
      this.answer.label,
      this.connect,
      button(
        'Cancel invite',
        () => {
          room.cancelInvite();
          this.clearHostFields();
          this.notify('');
        },
        'ui-button',
      ),
    );
    this.host.append(this.generate, this.hostCode);
    this.generateAnswer = button(
      'Generate answer',
      () =>
        this.run(async () => {
          this.guestAnswer.input.value = '';
          this.guestAnswer.input.value = await room.join(this.guestInvite.input.value);
          this.notify('Send the answer code to the host.');
        }),
      'ui-button',
    );
    this.guestReply.append(
      this.guestAnswer.label,
      button('Copy answer', () => void this.copy(this.guestAnswer.input), 'ui-button'),
    );
    this.guest.append(this.guestInvite.label, this.generateAnswer, this.guestReply);
    this.leave = button(
      'Leave room',
      () => {
        this.joining = false;
        this.guestInvite.input.value = '';
        this.guestAnswer.input.value = '';
        this.clearHostFields();
        this.notify('');
        room.leave();
      },
      'ui-button',
    );
    const body = element('div', 'mp-body');
    body.append(this.menu, this.players, this.host, this.guest, this.status, this.leave);
    const footer = element('footer');
    footer.append(button('Close', () => this.close(), 'ui-button'));
    this.dialog.append(title, body, footer);
    root.append(this.dialog);
    this.refresh();
  }

  get visible(): boolean {
    return this.dialog.open;
  }

  open(): void {
    if (this.room.role === 'idle') this.joining = false;
    this.refresh();
    if (!this.visible) this.dialog.showModal();
  }

  close(): void {
    if (this.visible) this.dialog.close();
  }

  notify(message: string): void {
    setText(this.status, message);
  }

  refresh(): void {
    const { role, guestStatus, players, mySlot } = this.room;
    this.menu.hidden = role !== 'idle' || this.joining;
    this.host.hidden = role !== 'host';
    this.guest.hidden = !(this.joining || role === 'guest') || guestStatus === 'Connected';
    this.players.hidden = players.length === 0;
    this.leave.hidden = role === 'idle';
    this.generate.disabled = this.busy || !this.room.canInvite || !!this.invite.input.value;
    this.connect.disabled = this.busy;
    this.hostCode.hidden = !this.invite.input.value;
    this.guestInvite.input.disabled =
      this.busy || (role === 'guest' && guestStatus !== 'Disconnected');
    this.generateAnswer.hidden = role === 'guest' && guestStatus !== 'Disconnected';
    this.generateAnswer.disabled = this.busy;
    this.guestReply.hidden = !this.guestAnswer.input.value || guestStatus === 'Disconnected';
    if (role !== 'host' && this.invite.input.value) this.clearHostFields();
    if (
      role === 'host' &&
      this.invite.input.value &&
      !players.some(({ status }) => status === 'Invited' || status === 'Connecting')
    ) {
      this.clearHostFields();
      this.notify('Generate a fresh invite for the next player.');
    }
    const labels = players.map(({ slot, status }) => {
      const name = slot === 1 ? 'Host' : `Player ${slot}`;
      return `${name}${slot === mySlot ? ' (you)' : ''} · ${status}`;
    });
    if (
      labels.join('\n') !==
      Array.from(this.players.children, (player) => player.textContent).join('\n')
    ) {
      this.players.replaceChildren(...labels.map((label) => element('li', '', label)));
    }
    if (guestStatus === 'Connected' && !this.guestReply.hidden) this.notify('');
  }

  private clearHostFields(): void {
    this.invite.input.value = '';
    this.answer.input.value = '';
    this.refresh();
  }

  private run(action: () => Promise<void>): void {
    if (this.busy) return;
    this.busy = true;
    this.notify('');
    this.refresh();
    void action()
      .catch((error: unknown) => {
        this.notify(error instanceof Error ? error.message : 'Multiplayer connection failed.');
      })
      .finally(() => {
        this.busy = false;
        this.refresh();
      });
  }

  private async copy(input: HTMLTextAreaElement): Promise<void> {
    try {
      await navigator.clipboard.writeText(input.value);
      this.notify('Code copied.');
    } catch {
      input.focus();
      input.select();
      this.notify('The code is selected. Copy it with your keyboard or touch menu.');
    }
  }
}
