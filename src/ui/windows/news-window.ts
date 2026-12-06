import { element, setText } from '../dom';
import { formatDate } from '../format';
import { icon } from '../icons';
import type { NewsItem } from '../news';
import type { UiContext, WindowController } from '../ui-types';

export interface NewsWindowActions {
  history: () => readonly NewsItem[];
  /** Jumps to the message's subject. */
  follow: (item: NewsItem) => void;
  dismiss: (id: number) => void;
  clearAll: () => void;
}

/** Message history, newest first. Tapping a message with a location jumps there. */
export function openNewsWindow(ctx: UiContext, actions: NewsWindowActions): WindowController {
  const { window: win } = ctx.windows.open({
    id: 'news',
    title: 'Recent messages',
    kind: 'park',
    width: 356,
  });
  const count = element('span', 'ui-help news-count', '0 messages');
  const clear = element('button', 'ui-button news-clear', 'Clear all');
  clear.type = 'button';
  clear.addEventListener('click', actions.clearAll);
  const headerBar = element('div', 'news-header-bar');
  headerBar.append(count, clear);
  const list = element('ul', 'ride-list news-list');
  list.setAttribute('aria-label', 'Recent messages');
  win.pane().append(headerBar, list);
  let shown = '';
  return {
    update() {
      const items = actions.history();
      const key = items.map((item) => item.id).join(',');
      if (key === shown && list.children.length > 0) return;
      shown = key;
      setText(count, `${items.length} ${items.length === 1 ? 'message' : 'messages'}`);
      clear.disabled = items.length === 0;
      if (items.length === 0) {
        list.replaceChildren(element('li', 'ui-help', 'No messages yet.'));
        return;
      }
      list.replaceChildren(
        ...items.map((item) => {
          const row = element('li', 'message-row');
          row.dataset.category = item.category;
          const b = element('button', 'list-row news-item-btn');
          b.type = 'button';
          const main = element('span', 'news-item-body');
          main.append(
            element('span', 'list-name', item.text),
            element('span', 'list-meta', formatDate(item.tick)),
          );
          b.append(main);
          if (item.target) {
            const pin = element('span', 'news-item-pin');
            pin.setAttribute('aria-hidden', 'true');
            pin.append(icon('locate', 16));
            b.append(pin);
            b.title = 'Jump to location';
          } else {
            b.disabled = true;
            b.dataset.infoOnly = 'true';
          }
          b.addEventListener('click', () => actions.follow(item));
          const dismiss = element('button', 'message-dismiss');
          dismiss.type = 'button';
          dismiss.setAttribute('aria-label', `Dismiss: ${item.text}`);
          dismiss.title = 'Dismiss';
          dismiss.append(icon('close', 16));
          dismiss.addEventListener('click', () => actions.dismiss(item.id));
          row.append(b, dismiss);
          return row;
        }),
      );
    },
  };
}
