/**
 * Command palette (#70). Ctrl/⌘+K to open; arrows + Enter to select; Esc closes.
 * Lists all shortcuts plus photos by filename; fuzzy-scores with a simple scorer.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import styles from '@/app/CommandPalette.module.css';
import { getShortcuts } from '@/app/shortcuts';
import { useLibraryStore } from '@/store/libraryStore';
import { useUiStore } from '@/store/uiStore';

interface Item {
  id: string;
  label: string;
  detail: string;
  action: () => void;
}

interface Props {
  onClose: () => void;
  onOpenCheatSheet: () => void;
}

/** Simple bigram/prefix fuzzy scorer — returns 0 (no match) … 1 (exact). */
function score(query: string, text: string): number {
  if (query === '') return 1;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (t.includes(q)) return 0.9 + (1 - q.length / t.length) * 0.1;
  let hits = 0;
  for (let i = 0; i < q.length - 1; i++) {
    if (t.includes(q.slice(i, i + 2))) hits++;
  }
  const bigrams = Math.max(1, q.length - 1);
  return (hits / bigrams) * 0.7;
}

export function CommandPalette({ onClose, onOpenCheatSheet }: Props) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const photos = useLibraryStore((s) => s.photos);
  const setModule = useUiStore((s) => s.setModule);

  const items = useMemo<Item[]>(() => {
    const shortcuts = getShortcuts();
    const result: Item[] = shortcuts.map((s) => ({
      id: `shortcut:${s.label}`,
      label: s.label,
      detail: s.keys,
      action: () => {
        onClose();
      },
    }));
    for (const p of photos) {
      result.push({
        id: `photo:${p.id}`,
        label: p.name,
        detail: 'Open in Library',
        action: () => {
          setModule('library');
          onClose();
        },
      });
    }
    result.push({
      id: 'shortcut:cheatsheet',
      label: 'Show keyboard shortcuts',
      detail: '?',
      action: () => {
        onClose();
        onOpenCheatSheet();
      },
    });
    return result;
  }, [photos, setModule, onClose, onOpenCheatSheet]);

  const filtered = useMemo(() => {
    if (!query) return items.slice(0, 12);
    return items
      .map((item) => ({ item, s: score(query, item.label) }))
      .filter(({ s }) => s > 0.1)
      .sort((a, b) => b.s - a.s)
      .slice(0, 12)
      .map(({ item }) => item);
  }, [query, items]);

  useEffect(() => {
    setActiveIndex(0);
  }, [filtered]);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      filtered[activeIndex]?.action();
    }
  }

  useEffect(() => {
    const li = listRef.current?.children[activeIndex] as HTMLElement | undefined;
    li?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  return (
    <div
      className={styles.backdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.palette} role="combobox" aria-expanded="true" aria-haspopup="listbox">
        <input
          ref={inputRef}
          type="text"
          className={styles.input}
          placeholder="Type a command or search photos…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          aria-autocomplete="list"
          aria-controls="palette-list"
          aria-activedescendant={filtered[activeIndex] ? `palette-item-${activeIndex}` : undefined}
        />
        <ul
          id="palette-list"
          ref={listRef}
          className={styles.list}
          role="listbox"
          aria-label="Commands"
        >
          {filtered.length === 0 && <li className={styles.empty}>No results</li>}
          {filtered.map((item, i) => (
            <li
              key={item.id}
              id={`palette-item-${i}`}
              role="option"
              aria-selected={i === activeIndex}
              className={`${styles.item} ${i === activeIndex ? styles.active : ''}`}
              onMouseEnter={() => setActiveIndex(i)}
              onClick={() => item.action()}
            >
              <span className={styles.itemLabel}>{item.label}</span>
              <span className={styles.itemDetail}>{item.detail}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
