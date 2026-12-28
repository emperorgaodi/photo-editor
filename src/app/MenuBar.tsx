import { useEffect, useRef, useState } from 'react';
import { pasteSettingsToSelection } from '@/app/editPersistence';
import styles from '@/app/MenuBar.module.css';
import { useUiStore } from '@/store/uiStore';
import { useEditStore } from '@/store/editStore';
import { useViewStore } from '@/store/viewStore';
import { usePhotoStore } from '@/store/photoStore';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type MenuItemDef =
  | { kind: 'action'; label: string; shortcut?: string; action: () => void; disabled?: boolean }
  | { kind: 'separator' }
  | { kind: 'submenu'; label: string; items: MenuItemDef[] };

interface MenuDef {
  label: string;
  items: MenuItemDef[];
}

// ---------------------------------------------------------------------------
// Primitive components
// ---------------------------------------------------------------------------

function MenuItem({ item, onClose }: { item: MenuItemDef; onClose: () => void }) {
  if (item.kind === 'separator') {
    return <hr className={styles.separator} />;
  }
  if (item.kind === 'submenu') {
    return (
      <div className={styles.submenuItem}>
        <span className={styles.menuItemLabel}>{item.label}</span>
        <span className={styles.submenuArrow}>›</span>
        <div className={styles.submenuPanel}>
          {item.items.map((sub, i) => (
            <MenuItem key={i} item={sub} onClose={onClose} />
          ))}
        </div>
      </div>
    );
  }
  return (
    <button
      type="button"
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
  );
}

function Menu({
  def,
  isOpen,
  onOpen,
  onClose,
}: {
  def: MenuDef;
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      if (
        btnRef.current &&
        !btnRef.current.contains(e.target as Node) &&
        panelRef.current &&
        !panelRef.current.contains(e.target as Node)
      ) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [isOpen, onClose]);

  return (
    <div className={styles.menuRoot}>
      <button
        ref={btnRef}
        type="button"
        className={`${styles.menuTrigger}${isOpen ? ` ${styles.menuTriggerOpen}` : ''}`}
        onClick={() => (isOpen ? onClose() : onOpen())}
        onMouseEnter={onOpen}
      >
        {def.label}
      </button>
      {isOpen && (
        <div ref={panelRef} className={styles.menuPanel}>
          {def.items.map((item, i) => (
            <MenuItem key={i} item={item} onClose={onClose} />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// MenuBar
// ---------------------------------------------------------------------------

export function MenuBar() {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const {
    setModule,
    theme,
    toggleTheme,
    isLeftPanelOpen,
    toggleLeftPanel,
    isRightPanelOpen,
    toggleRightPanel,
    isFilmstripOpen,
    toggleFilmstrip,
    softProofing,
    toggleSoftProofing,
  } = useUiStore();

  const { undo, redo, copySettings, resetAll, clipboard, rotateBy, toggleFlipH, commit } =
    useEditStore();
  const { fit, zoomAt, isShowingBefore, toggleBefore, isSplitting, toggleSplit } = useViewStore();
  const fileName = usePhotoStore((s) => s.fileName);

  const hasImage = fileName !== null;
  const hasPaste = clipboard !== null;

  const menus: MenuDef[] = [
    {
      label: 'File',
      items: [
        {
          kind: 'action',
          label: 'Import Photos…',
          shortcut: '⌘I',
          action: () => document.dispatchEvent(new CustomEvent('lumina:import')),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Export…',
          shortcut: '⌘⇧E',
          disabled: !hasImage,
          action: () => document.dispatchEvent(new CustomEvent('lumina:exportDialog')),
        },
        {
          kind: 'action',
          label: 'Export with Previous',
          disabled: !hasImage,
          action: () => document.dispatchEvent(new CustomEvent('lumina:exportPrevious')),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Close Photo',
          disabled: !hasImage,
          action: () => setModule('library'),
        },
      ],
    },
    {
      label: 'Edit',
      items: [
        {
          kind: 'action',
          label: 'Undo',
          shortcut: '⌘Z',
          action: () => undo(),
        },
        {
          kind: 'action',
          label: 'Redo',
          shortcut: '⌘⇧Z',
          action: () => redo(),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Copy Settings',
          shortcut: '⌘C',
          disabled: !hasImage,
          action: () => copySettings(),
        },
        {
          kind: 'action',
          label: 'Paste Settings',
          shortcut: '⌘V',
          disabled: !hasImage || !hasPaste,
          action: () => void pasteSettingsToSelection(),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Select All',
          shortcut: '⌘A',
          action: () => document.dispatchEvent(new CustomEvent('lumina:selectAll')),
        },
        {
          kind: 'action',
          label: 'Deselect All',
          shortcut: 'Esc',
          action: () => document.dispatchEvent(new CustomEvent('lumina:deselectAll')),
        },
      ],
    },
    {
      label: 'Develop',
      items: [
        {
          kind: 'action',
          label: 'Auto Settings',
          disabled: !hasImage,
          action: () => document.dispatchEvent(new CustomEvent('lumina:autoSettings')),
        },
        {
          kind: 'action',
          label: 'Reset to Defaults',
          disabled: !hasImage,
          action: () => resetAll(),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Increase Exposure +0.1',
          shortcut: '.',
          disabled: !hasImage,
          action: () => {
            const s = useEditStore.getState();
            const cur = s.params.exposure ?? 0;
            useEditStore.setState((st) => ({
              params: { ...st.params, exposure: Math.min(5, cur + 0.1) },
            }));
            s.commit('exposure up');
          },
        },
        {
          kind: 'action',
          label: 'Decrease Exposure −0.1',
          shortcut: ',',
          disabled: !hasImage,
          action: () => {
            const s = useEditStore.getState();
            const cur = s.params.exposure ?? 0;
            useEditStore.setState((st) => ({
              params: { ...st.params, exposure: Math.max(-5, cur - 0.1) },
            }));
            s.commit('exposure down');
          },
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: softProofing ? 'Soft Proofing ✓' : 'Soft Proofing',
          shortcut: 'S',
          disabled: !hasImage,
          action: () => toggleSoftProofing(),
        },
      ],
    },
    {
      label: 'Photo',
      items: [
        {
          kind: 'action',
          label: 'Previous Photo',
          shortcut: '←',
          disabled: !hasImage,
          action: () =>
            document.dispatchEvent(new CustomEvent('lumina:navigatePhoto', { detail: -1 })),
        },
        {
          kind: 'action',
          label: 'Next Photo',
          shortcut: '→',
          disabled: !hasImage,
          action: () =>
            document.dispatchEvent(new CustomEvent('lumina:navigatePhoto', { detail: 1 })),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Flag as Pick',
          shortcut: 'P',
          disabled: !hasImage,
          action: () => document.dispatchEvent(new CustomEvent('lumina:flag', { detail: 'pick' })),
        },
        {
          kind: 'action',
          label: 'Flag as Reject',
          shortcut: 'X',
          disabled: !hasImage,
          action: () =>
            document.dispatchEvent(new CustomEvent('lumina:flag', { detail: 'reject' })),
        },
        {
          kind: 'submenu',
          label: 'Set Rating',
          items: [1, 2, 3, 4, 5].map((n) => ({
            kind: 'action' as const,
            label: `${'★'.repeat(n)}${'☆'.repeat(5 - n)}`,
            shortcut: String(n),
            disabled: !hasImage,
            action: () => document.dispatchEvent(new CustomEvent('lumina:rating', { detail: n })),
          })),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Rotate Left',
          shortcut: '[',
          disabled: !hasImage,
          action: () => {
            rotateBy(-1);
            commit('Rotate left');
          },
        },
        {
          kind: 'action',
          label: 'Rotate Right',
          shortcut: ']',
          disabled: !hasImage,
          action: () => {
            rotateBy(1);
            commit('Rotate right');
          },
        },
        {
          kind: 'action',
          label: 'Flip Horizontal',
          disabled: !hasImage,
          action: () => {
            toggleFlipH();
            commit('Flip horizontal');
          },
        },
      ],
    },
    {
      label: 'Settings',
      items: [
        {
          kind: 'action',
          label: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
          action: () => toggleTheme(),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: isLeftPanelOpen ? 'Hide Left Panel' : 'Show Left Panel',
          shortcut: 'Tab',
          action: () => toggleLeftPanel(),
        },
        {
          kind: 'action',
          label: isRightPanelOpen ? 'Hide Right Panel' : 'Show Right Panel',
          action: () => toggleRightPanel(),
        },
        {
          kind: 'action',
          label: isFilmstripOpen ? 'Hide Filmstrip' : 'Show Filmstrip',
          action: () => toggleFilmstrip(),
        },
      ],
    },
    {
      label: 'Tools',
      items: [
        {
          kind: 'action',
          label: 'Crop',
          shortcut: 'C',
          disabled: !hasImage,
          action: () => document.dispatchEvent(new CustomEvent('lumina:tool', { detail: 'crop' })),
        },
        {
          kind: 'action',
          label: 'Red Eye Correction',
          shortcut: 'R',
          disabled: !hasImage,
          action: () =>
            document.dispatchEvent(new CustomEvent('lumina:tool', { detail: 'redEye' })),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Local Adjustments',
          disabled: !hasImage,
          action: () => document.dispatchEvent(new CustomEvent('lumina:tool', { detail: 'brush' })),
        },
        {
          kind: 'action',
          label: 'Content-Aware Fill',
          disabled: !hasImage,
          action: () => document.dispatchEvent(new CustomEvent('lumina:tool', { detail: 'fill' })),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'White Balance Picker',
          shortcut: 'W',
          disabled: !hasImage,
          action: () => document.dispatchEvent(new CustomEvent('lumina:tool', { detail: 'wb' })),
        },
      ],
    },
    {
      label: 'View',
      items: [
        {
          kind: 'action',
          label: 'Library',
          shortcut: 'G',
          action: () => setModule('library'),
        },
        {
          kind: 'action',
          label: 'Develop',
          shortcut: 'D',
          action: () => setModule('develop'),
        },
        {
          kind: 'action',
          label: 'Cull',
          shortcut: 'N',
          action: () => setModule('cull'),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Zoom In',
          shortcut: '⌘=',
          disabled: !hasImage,
          action: () => zoomAt(1.25, { x: 0.5, y: 0.5 }),
        },
        {
          kind: 'action',
          label: 'Zoom Out',
          shortcut: '⌘-',
          disabled: !hasImage,
          action: () => zoomAt(0.8, { x: 0.5, y: 0.5 }),
        },
        {
          kind: 'action',
          label: 'Fit to Screen',
          shortcut: '⌘0',
          disabled: !hasImage,
          action: () => fit(),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: isShowingBefore ? 'Before / After ✓' : 'Before / After',
          shortcut: '\\',
          disabled: !hasImage,
          action: () => toggleBefore(),
        },
        {
          kind: 'action',
          label: isSplitting ? 'Split View ✓' : 'Split View',
          shortcut: 'Y',
          disabled: !hasImage,
          action: () => toggleSplit(),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: isFilmstripOpen ? 'Hide Filmstrip' : 'Show Filmstrip',
          action: () => toggleFilmstrip(),
        },
      ],
    },
    {
      label: 'Window',
      items: [
        {
          kind: 'action',
          label: 'Toggle Full Screen',
          shortcut: 'F11',
          action: () => {
            if (!document.fullscreenElement) {
              document.documentElement.requestFullscreen().catch(() => {});
            } else {
              document.exitFullscreen().catch(() => {});
            }
          },
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Show Command Palette',
          shortcut: '⌘K',
          action: () => document.dispatchEvent(new CustomEvent('lumina:commandPalette')),
        },
      ],
    },
    {
      label: 'Help',
      items: [
        {
          kind: 'action',
          label: 'Keyboard Shortcuts',
          shortcut: '?',
          action: () => document.dispatchEvent(new CustomEvent('lumina:cheatSheet')),
        },
        {
          kind: 'action',
          label: 'Tutorial',
          action: () => document.dispatchEvent(new CustomEvent('lumina:tutorial')),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'About Lumina',
          action: () =>
            alert('Lumina — non-destructive photo editor\nBuilt with Tauri · React · WebGL'),
        },
      ],
    },
  ];

  function close() {
    setOpenIndex(null);
  }

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  return (
    <nav className={styles.bar} aria-label="Application menu">
      {menus.map((menu, i) => (
        <Menu
          key={menu.label}
          def={menu}
          isOpen={openIndex === i}
          onOpen={() => setOpenIndex(i)}
          onClose={close}
        />
      ))}
    </nav>
  );
}
