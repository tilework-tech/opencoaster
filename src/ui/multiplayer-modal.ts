import type { MultiplayerRoom } from '../multiplayer/room';
import { normalizeRoomCode } from '../multiplayer/signaling';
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

function statusTone(status: string): 'ok' | 'warn' | 'bad' {
  if (status === 'Connected') return 'ok';
  if (status === 'Disconnected') return 'bad';
  return 'warn';
}

export class MultiplayerModal {
  private readonly dialog = element('dialog', 'multiplayer-dialog');
  private readonly headerBadge = element('span', 'mp-header-badge', 'Offline');
  private readonly menu = element('div', 'mp-section mp-menu');
  private readonly host = element('div', 'mp-section mp-host');
  private readonly guest = element('div', 'mp-section mp-guest');
  private readonly hostCode = element('div', 'mp-section');
  private readonly hostManual = element('details', 'mp-manual');
  private readonly guestManual = element('details', 'mp-manual');
  private readonly roomCodeDisplay = element('code', 'mp-room-code', '------');
  private readonly relayStatus = element('span', 'mp-relay-status', '');
  private readonly telemetry = element('div', 'mp-telemetry');
  private readonly pingMetric = element('span', 'mp-metric-val', '--');
  private readonly syncMetric = element('span', 'mp-metric-val', '--');
  private readonly fpsMetric = element('span', 'mp-metric-val', '--');
  private readonly players = element('ul', 'mp-players');
  private readonly status = element('p', 'mp-status');
  private readonly joinCodeInput = element('input', 'mp-room-input');
  private readonly joinButton: HTMLButtonElement;
  private readonly copyCodeButton: HTMLButtonElement;
  private readonly copyLinkButton: HTMLButtonElement;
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
  private autoCloseOnConnect = false;
  private lastFps = 0;

  constructor(
    root: HTMLElement,
    private readonly room: MultiplayerRoom,
    startHostPark: () => void,
  ) {
    const header = element('div', 'mp-header');
    const title = element('h2', '', 'Multiplayer');
    title.id = 'multiplayer-title';
    this.dialog.setAttribute('aria-labelledby', title.id);
    this.status.setAttribute('role', 'status');
    this.players.setAttribute('aria-label', 'Players');
    header.append(title, this.headerBadge);

    this.menu.append(
      element('p', 'mp-lead', 'Build a park together with up to four players.'),
      element('div', 'mp-action-row'),
    );
    const menuActions = this.menu.querySelector('.mp-action-row') as HTMLElement;
    menuActions.append(
      button(
        'Host game',
        () =>
          this.run(async () => {
            startHostPark();
            room.host();
          }),
        'ui-button mp-primary',
      ),
      button(
        'Join game',
        () => {
          this.joining = true;
          this.notify('');
          this.refresh();
          this.joinCodeInput.focus();
        },
        'ui-button',
      ),
    );

    // Host automatic room-code panel
    const codeCard = element('div', 'mp-room-card');
    const codeTop = element('div', 'mp-room-card-top');
    codeTop.append(element('span', 'mp-field-label', 'Room code'), this.relayStatus);
    this.roomCodeDisplay.setAttribute('aria-label', 'Hosted room code');
    this.copyCodeButton = button(
      'Copy Code',
      () => {
        const code = this.room.roomCode;
        if (code) void this.copyText(code, 'Room code copied.');
      },
      'ui-button mp-primary',
    );
    this.copyLinkButton = button(
      'Copy Join Link',
      () => {
        const link = this.room.joinLink;
        if (link) void this.copyText(link, 'Join link copied.');
      },
      'ui-button',
    );
    const copyRow = element('div', 'mp-button-row');
    copyRow.append(this.copyCodeButton, this.copyLinkButton);
    codeCard.append(
      codeTop,
      this.roomCodeDisplay,
      copyRow,
      element('p', 'mp-hint', 'Share the code or 1-click link. Up to 3 friends can join at once.'),
    );

    // Manual / offline SDP handshake (Host)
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
      button('Copy invite', () => void this.copyTextarea(this.invite.input), 'ui-button'),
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
    const hostManualSummary = element('summary', '', 'Manual / offline handshake');
    const hostManualBody = element('div', 'mp-manual-body');
    hostManualBody.append(this.generate, this.hostCode);
    this.hostManual.append(hostManualSummary, hostManualBody);
    this.host.append(codeCard, this.hostManual);

    // Guest automatic room-code join panel
    const joinCard = element('div', 'mp-room-card');
    const joinLabel = element('label', 'mp-join-label', 'Room code or join link');
    this.joinCodeInput.type = 'text';
    this.joinCodeInput.placeholder = 'XK7P2M';
    this.joinCodeInput.spellcheck = false;
    this.joinCodeInput.autocapitalize = 'characters';
    this.joinCodeInput.autocomplete = 'off';
    this.joinCodeInput.maxLength = 256;
    this.joinCodeInput.setAttribute('aria-label', 'Room code');
    this.joinCodeInput.addEventListener('input', () => {
      const normalized = normalizeRoomCode(this.joinCodeInput.value);
      if (normalized && this.joinCodeInput.value.includes('join=')) {
        this.joinCodeInput.value = normalized;
      }
    });
    this.joinCodeInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !this.joinButton.disabled) {
        event.preventDefault();
        this.joinByCode();
      }
    });
    joinLabel.append(this.joinCodeInput);
    this.joinButton = button('Join Park', () => this.joinByCode(), 'ui-button mp-primary');
    const joinRow = element('div', 'mp-join-row');
    joinRow.append(joinLabel, this.joinButton);
    joinCard.append(
      joinRow,
      element('p', 'mp-hint', 'Enter the 6-character code or paste a ?join= link.'),
    );

    // Manual / offline SDP handshake (Guest)
    this.generateAnswer = button(
      'Generate answer',
      () =>
        this.run(async () => {
          this.autoCloseOnConnect = false;
          this.guestAnswer.input.value = '';
          this.guestAnswer.input.value = await room.join(this.guestInvite.input.value);
          this.notify('Send the answer code to the host.');
        }),
      'ui-button',
    );
    this.guestReply.append(
      this.guestAnswer.label,
      button('Copy answer', () => void this.copyTextarea(this.guestAnswer.input), 'ui-button'),
    );
    const guestManualSummary = element('summary', '', 'Manual / offline handshake');
    const guestManualBody = element('div', 'mp-manual-body');
    guestManualBody.append(this.guestInvite.label, this.generateAnswer, this.guestReply);
    this.guestManual.append(guestManualSummary, guestManualBody);
    this.guest.append(joinCard, this.guestManual);

    // Telemetry strip (Ping / Sync Hz / FPS)
    const makeChip = (label: string, val: HTMLElement) => {
      const chip = element('div', 'mp-metric');
      chip.append(element('span', 'mp-metric-label', label), val);
      return chip;
    };
    this.telemetry.append(
      makeChip('Ping', this.pingMetric),
      makeChip('Sync', this.syncMetric),
      makeChip('FPS', this.fpsMetric),
    );

    this.leave = button(
      'Leave room',
      () => {
        this.joining = false;
        this.autoCloseOnConnect = false;
        this.joinCodeInput.value = '';
        this.guestInvite.input.value = '';
        this.guestAnswer.input.value = '';
        this.clearHostFields();
        this.notify('');
        room.leave();
      },
      'ui-button mp-danger',
    );

    const body = element('div', 'mp-body');
    body.append(
      this.menu,
      this.telemetry,
      this.players,
      this.host,
      this.guest,
      this.status,
      this.leave,
    );
    const footer = element('footer');
    footer.append(button('Close', () => this.close(), 'ui-button'));
    this.dialog.append(header, body, footer);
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

  /** Opens directly into Join mode with a pre-filled 6-char room code (e.g. from `?join=XK7P2M`). */
  openJoinCode(code: string, autoConnect = true): void {
    const normalized = normalizeRoomCode(code);
    if (!normalized) return;
    this.joining = true;
    this.joinCodeInput.value = normalized;
    this.notify('');
    this.refresh();
    if (!this.visible) this.dialog.showModal();
    if (autoConnect && this.room.role === 'idle') {
      this.joinByCode();
    }
  }

  close(): void {
    if (this.visible) this.dialog.close();
  }

  notify(message: string): void {
    setText(this.status, message);
  }

  updateMetrics(fps: number): void {
    this.lastFps = Math.round(fps);
    if (!this.visible && this.room.role === 'idle') return;
    this.refreshTelemetry();
  }

  refresh(): void {
    const { role, guestStatus, players, mySlot, roomCode, signalingStatus } = this.room;
    this.menu.hidden = role !== 'idle' || this.joining;
    this.host.hidden = role !== 'host';
    this.guest.hidden = !(this.joining || role === 'guest') || guestStatus === 'Connected';
    this.players.hidden = players.length === 0;
    this.telemetry.hidden = role === 'idle';
    this.leave.hidden = role === 'idle';

    // Header badge
    const badge =
      role === 'host'
        ? `Hosting · ${players.filter((p) => p.status === 'Connected').length}/4`
        : role === 'guest'
          ? (guestStatus ?? 'Joining')
          : this.joining
            ? 'Join park'
            : 'Offline';
    setText(this.headerBadge, badge);
    this.headerBadge.dataset.state =
      role === 'host' || guestStatus === 'Connected'
        ? 'ok'
        : role === 'guest' && guestStatus === 'Disconnected'
          ? 'bad'
          : role === 'guest'
            ? 'warn'
            : 'idle';

    // Host room code & relay readiness
    if (role === 'host' && roomCode) {
      setText(this.roomCodeDisplay, roomCode);
      this.roomCodeDisplay.dataset.roomCode = roomCode;
      this.copyCodeButton.disabled = false;
      this.copyLinkButton.disabled = false;
      const relays = signalingStatus;
      if (!relays) {
        setText(this.relayStatus, 'Connecting...');
        this.relayStatus.dataset.state = 'warn';
      } else if (relays.onlineRelays > 0) {
        setText(
          this.relayStatus,
          `Live · ${relays.onlineRelays}/${relays.totalRelays} relay${relays.onlineRelays === 1 ? '' : 's'}`,
        );
        this.relayStatus.dataset.state = 'ok';
      } else if (relays.localReady) {
        setText(this.relayStatus, 'Local ready · connecting relays…');
        this.relayStatus.dataset.state = 'warn';
      } else {
        setText(this.relayStatus, 'Connecting relays…');
        this.relayStatus.dataset.state = 'warn';
      }
    }

    // Manual host controls
    this.generate.disabled = this.busy || !this.room.canInvite || !!this.invite.input.value;
    this.connect.disabled = this.busy;
    this.hostCode.hidden = !this.invite.input.value;

    // Guest controls
    const guestActive = role === 'guest' && guestStatus !== 'Disconnected';
    this.joinCodeInput.disabled = this.busy || guestActive;
    this.joinButton.disabled = this.busy || guestActive;
    this.guestInvite.input.disabled = this.busy || guestActive;
    this.generateAnswer.hidden = guestActive;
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

    const labels = players.map(({ slot, status, rttMs }) => {
      const name = slot === 1 ? 'Host' : `Player ${slot}`;
      const ping = status === 'Connected' && rttMs !== undefined ? ` · ${rttMs} ms` : '';
      return { text: `${name}${slot === mySlot ? ' (you)' : ''} · ${status}${ping}`, status };
    });
    const nextKey = labels.map((item) => item.text).join('\n');
    const prevKey = Array.from(this.players.children, (node) => node.textContent).join('\n');
    if (nextKey !== prevKey) {
      this.players.replaceChildren(
        ...labels.map(({ text, status }) => {
          const item = element('li', 'mp-player-row');
          const dot = element('span', `mp-led mp-led-${statusTone(status)}`);
          dot.setAttribute('aria-hidden', 'true');
          item.append(dot, element('span', '', text));
          return item;
        }),
      );
    }

    this.refreshTelemetry();

    if (guestStatus === 'Connected') {
      if (!this.guestReply.hidden) this.notify('');
      if (this.autoCloseOnConnect) {
        this.autoCloseOnConnect = false;
        this.notify('');
        this.close();
      }
    }
  }

  private refreshTelemetry(): void {
    const ping = this.room.pingMs;
    const hz = this.room.syncHz;
    setText(this.pingMetric, ping !== null ? `${ping} ms` : '--');
    setText(this.syncMetric, hz >= 0.5 ? `${hz.toFixed(1)} Hz` : '--');
    setText(this.fpsMetric, this.lastFps > 0 ? `${this.lastFps}` : '--');
  }

  private joinByCode(): void {
    const raw = this.joinCodeInput.value;
    const normalized = normalizeRoomCode(raw);
    if (!normalized) {
      this.notify('Enter a valid 6-character room code (e.g. XK7P2M).');
      this.joinCodeInput.focus();
      return;
    }
    this.joinCodeInput.value = normalized;
    this.autoCloseOnConnect = true;
    this.run(async () => {
      this.notify(`Connecting to room ${normalized}…`);
      await this.room.joinRoom(normalized);
      if (this.room.guestStatus !== 'Connected') {
        this.notify('Handshake complete. Syncing park…');
      }
    });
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
        this.autoCloseOnConnect = false;
        this.notify(error instanceof Error ? error.message : 'Multiplayer connection failed.');
      })
      .finally(() => {
        this.busy = false;
        this.refresh();
      });
  }

  private async copyText(text: string, successMessage: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.notify(successMessage);
    } catch {
      this.notify(`Copy manually: ${text}`);
    }
  }

  private async copyTextarea(input: HTMLTextAreaElement): Promise<void> {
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
