/**
 * Right-click menu shared by the grid, filmstrip, canvas and collections.
 * Reuses the MenuBar look; keyboard: ↑/↓/Home/End move, Enter activates,
 * Escape / outside click / scroll / blur close. The Menu key and Shift+F10
 * open it too, because the browser fires `contextmenu` for them.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import styles from '@/app/MenuBar.module.css';

export type ContextMenuItem =
  | { kind: 'separator' }
  | {
      kind?: 'action';
      label: string;
      shortcut?: string;
      disabled?: boolean;
      action: () => void;
    };

interface MenuState {
  x: number;
  y: number;
  items: ContextMenuItem[];
}

interface OpenEvent {
  clientX: number;
  clientY: number;
  preventDefault: () => void;
  currentTarget: EventTarget;
}

const EDGE = 4;

function ContextMenu({ x, y, items, onClose }: MenuState & { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });

  // Keep the menu on screen: flip left / up when it would overflow.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      x: x + width > window.innerWidth - EDGE ? Math.max(EDGE, x - width) : x,
      y: y + height > window.innerHeight - EDGE ? Math.max(EDGE, y - height) : y,
    });
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [x, y]);

  useEffect(() => {
    const onDown = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onClose);
    window.addEventListener('resize', onClose);
    document.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('resize', onClose);
      document.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Stop the grid/filmstrip/app shortcuts on window from also firing.
    e.nativeEvent.stopImmediatePropagation();
    const buttons = Array.from(
      ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
    );
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const go = (n: number) => buttons[(n + buttons.length) % buttons.length]?.focus();
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(buttons.length - 1);
    else if (e.key === 'Tab') onClose();
    else return;
    e.preventDefault();
  };

  return createPortal(
    <div
      ref={ref}
      role="menu"
      className={styles.menuPanel}
      style={{ position: 'fixed', left: pos.x, top: pos.y }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, i) =>
        item.kind === 'separator' ? (
          <hr key={i} className={styles.separator} />
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            className={styles.menuItem}
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.action();
            }}
          >
            <span className={styles.menuItemLabel}>{item.label}</span>
            {item.shortcut && <span className={styles.shortcut}>{item.shortcut}</span>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}

/**
 * `const [menu, openMenu] = useContextMenu();` → render `{menu}` and call
 * `openMenu(event, items)` from an `onContextMenu` handler.
 */
export function useContextMenu(): [
  ReactNode,
  (event: OpenEvent, items: ContextMenuItem[]) => void,
] {
  const [state, setState] = useState<MenuState | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const close = useCallback(() => {
    setState(null);
    returnFocus.current?.focus?.();
    returnFocus.current = null;
  }, []);
  const open = useCallback((event: OpenEvent, items: ContextMenuItem[]) => {
    event.preventDefault();
    const target = event.currentTarget as HTMLElement;
    returnFocus.current = target;
    // Keyboard-opened (Menu key / Shift+F10) events report 0,0: anchor to the element.
    let { clientX: x, clientY: y } = event;
    if (x === 0 && y === 0 && target.getBoundingClientRect) {
      const r = target.getBoundingClientRect();
      x = r.left + r.width / 2;
      y = r.top + r.height / 2;
    }
    setState({ x, y, items });
  }, []);
  return [state ? <ContextMenu {...state} onClose={close} /> : null, open];
}
