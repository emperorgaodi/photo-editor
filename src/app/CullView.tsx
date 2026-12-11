// File System Access API types not yet in lib.dom.d.ts for this TS version.
declare global {
  interface Window {
    showDirectoryPicker(options?: {
      mode?: 'read' | 'readwrite';
    }): Promise<FileSystemDirectoryHandle>;
  }
  interface FileSystemDirectoryHandle {
    entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
    removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  }
}

/**
 * CullView — port of the standalone photo-cull Electron app into Lumina.
 *
 * Workflow: pick a source folder + a keepers (target) folder; step through
 * every JPEG with arrow keys; press A/Space to copy the current photo to the
 * keepers folder, S/Backspace to skip. Ctrl+Z undoes the last keep.
 *
 * Uses the File System Access API (showDirectoryPicker + FileSystemFileHandle).
 * No server, no Tauri IPC — runs in any modern Chromium browser.
 */
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { useContextMenu, type ContextMenuItem } from '@/app/ContextMenu';
import styles from '@/app/CullView.module.css';

// ── Types ────────────────────────────────────────────────────────────────────

interface CullPhoto {
  name: string;
  handle: FileSystemFileHandle;
  takenMs: number;
  size: number;
  lastModified: number;
  orient: number;
}

type SortKey = 'name' | 'taken' | 'size';
type SortDir = 1 | -1;

interface CullState {
  src: CullPhoto[];
  tgt: CullPhoto[];
  idx: number;
  kept: Set<string>;
  sort: { key: SortKey; dir: SortDir };
  active: 'src' | 'tgt';
}

type Action =
  | { type: 'LOAD_SRC'; photos: CullPhoto[] }
  | { type: 'LOAD_TGT'; photos: CullPhoto[] }
  | { type: 'NAV'; idx: number }
  | { type: 'KEEP'; name: string }
  | { type: 'UNDO_KEEP'; name: string }
  | { type: 'SORT'; key: SortKey }
  | { type: 'SORT_DIR' }
  | { type: 'ACTIVE'; side: 'src' | 'tgt' };

function sorted(photos: CullPhoto[], key: SortKey, dir: SortDir): CullPhoto[] {
  return [...photos].sort((a, b) => {
    let c = 0;
    if (key === 'name') c = a.name.localeCompare(b.name, undefined, { numeric: true });
    else if (key === 'taken') c = a.takenMs - b.takenMs;
    else c = a.size - b.size;
    return c * dir;
  });
}

function reducer(s: CullState, a: Action): CullState {
  switch (a.type) {
    case 'LOAD_SRC':
      return { ...s, src: sorted(a.photos, s.sort.key, s.sort.dir), idx: 0 };
    case 'LOAD_TGT':
      return {
        ...s,
        tgt: sorted(a.photos, s.sort.key, s.sort.dir),
        kept: new Set(a.photos.map((p) => p.name)),
      };
    case 'NAV':
      return { ...s, idx: Math.max(0, Math.min(a.idx, s.src.length - 1)) };
    case 'KEEP':
      return { ...s, kept: new Set([...s.kept, a.name]) };
    case 'UNDO_KEEP': {
      const k = new Set(s.kept);
      k.delete(a.name);
      return { ...s, kept: k };
    }
    case 'SORT':
      return { ...s, src: sorted(s.src, a.key, s.sort.dir), sort: { ...s.sort, key: a.key } };
    case 'SORT_DIR': {
      const d = (s.sort.dir * -1) as SortDir;
      return { ...s, src: sorted(s.src, s.sort.key, d), sort: { ...s.sort, dir: d } };
    }
    case 'ACTIVE':
      return { ...s, active: a.side };
    default:
      return s;
  }
}

const INIT: CullState = {
  src: [],
  tgt: [],
  idx: 0,
  kept: new Set(),
  sort: { key: 'taken', dir: 1 },
  active: 'src',
};

type CullMode = 'transfer' | 'mark';

// ── EXIF helpers ──────────────────────────────────────────────────────────────

async function readExif(blob: Blob): Promise<{ orient: number; takenMs: number }> {
  const buf = await blob.slice(0, 65536).arrayBuffer();
  const view = new DataView(buf);
  if (view.getUint16(0) !== 0xffd8) return { orient: 1, takenMs: 0 };
  let off = 2;
  while (off + 4 < view.byteLength) {
    const marker = view.getUint16(off);
    const len = view.getUint16(off + 2);
    if (marker === 0xffe1) {
      const base = off + 4;
      if (view.getUint32(base) === 0x45786966 && view.getUint16(base + 4) === 0) {
        const t = base + 6;
        const le = view.getUint16(t) === 0x4949;
        const r16 = (o: number) => (le ? view.getUint16(t + o, true) : view.getUint16(t + o));
        const r32 = (o: number) => (le ? view.getUint32(t + o, true) : view.getUint32(t + o));
        const ifd = r32(4);
        const cnt = r16(ifd);
        let orient = 1,
          takenMs = 0;
        for (let i = 0; i < cnt; i++) {
          const e = ifd + 2 + i * 12;
          const tag = r16(e);
          if (tag === 0x0112) orient = r16(e + 8);
          if (tag === 0x9003) {
            try {
              const so = r32(e + 8);
              let s = '';
              for (let c = 0; c < 19; c++) s += String.fromCharCode(view.getUint8(t + so + c));
              takenMs = new Date(s.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3')).getTime() || 0;
            } catch {
              /**/
            }
          }
        }
        return { orient, takenMs };
      }
    }
    off += 2 + len;
    if (off >= view.byteLength) break;
  }
  return { orient: 1, takenMs: 0 };
}

async function listJpegs(dir: FileSystemDirectoryHandle): Promise<CullPhoto[]> {
  const photos: CullPhoto[] = [];
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind !== 'file' || !/\.(jpe?g)$/i.test(name)) continue;
    const file = await (handle as FileSystemFileHandle).getFile();
    const { orient, takenMs } = await readExif(file);
    photos.push({
      name,
      handle: handle as FileSystemFileHandle,
      takenMs: takenMs || file.lastModified,
      size: file.size,
      lastModified: file.lastModified,
      orient,
    });
  }
  return photos;
}

async function copyToDir(handle: FileSystemFileHandle, targetDir: FileSystemDirectoryHandle) {
  const file = await handle.getFile();
  const dest = await targetDir.getFileHandle(file.name, { create: true });
  const w = await dest.createWritable();
  await w.write(file);
  await w.close();
}

// ── Thumbnail cache ───────────────────────────────────────────────────────────

const thumbCache = new Map<string, string>();
async function thumbUrl(photo: CullPhoto): Promise<string> {
  const key = `${photo.name}:${photo.lastModified}`;
  if (!thumbCache.has(key)) thumbCache.set(key, URL.createObjectURL(await photo.handle.getFile()));
  return thumbCache.get(key)!;
}

const ORIENT_CSS: Record<number, string> = {
  1: '',
  2: 'scaleX(-1)',
  3: 'rotate(180deg)',
  4: 'scaleX(-1) rotate(180deg)',
  5: 'scaleX(-1) rotate(90deg)',
  6: 'rotate(90deg)',
  7: 'scaleX(-1) rotate(-90deg)',
  8: 'rotate(-90deg)',
};

// ── Thumb helpers ─────────────────────────────────────────────────────────────

function ThumbImg({ photo }: { photo: CullPhoto }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    void thumbUrl(photo).then(setUrl);
  }, [photo]);
  return url ? (
    <img
      src={url}
      alt=""
      style={{ transform: `translate(-50%,-50%) ${ORIENT_CSS[photo.orient] ?? ''}` }}
      draggable={false}
    />
  ) : null;
}

function Thumb({
  photo,
  isCurrent,
  isKept,
  onClick,
}: {
  photo: CullPhoto;
  isCurrent: boolean;
  isKept: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`${styles.thumb} ${isCurrent ? styles.thumbCur : ''} ${isKept ? styles.thumbKept : ''}`}
      onClick={onClick}
      title={photo.name}
    >
      <ThumbImg photo={photo} />
    </button>
  );
}

// ── Main view ─────────────────────────────────────────────────────────────────

export function CullView() {
  const [mode, setMode] = useState<CullMode | null>(null);
  const [state, dispatch] = useReducer(reducer, INIT);
  const [srcDir, setSrcDir] = useState<FileSystemDirectoryHandle | null>(null);
  const [tgtDir, setTgtDir] = useState<FileSystemDirectoryHandle | null>(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ msg: string; kind: '' | 'ok' | 'err' } | null>(null);
  const [fullUrl, setFullUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [starred, setStarred] = useState<Set<string>>(new Set());
  const undoRef = useRef<Array<{ name: string }>>([]);
  const panStart = useRef<{ cx: number; cy: number; px: number; py: number } | null>(null);

  const current = state.src[state.idx] ?? null;

  const showToast = useCallback((msg: string, kind: '' | 'ok' | 'err' = '') => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 2200);
  }, []);

  // Load full-res preview when current changes
  useEffect(() => {
    if (!current) {
      setFullUrl(null);
      return;
    }
    let cancelled = false;
    setFullUrl(null);
    void thumbUrl(current).then((u) => {
      if (!cancelled) setFullUrl(u);
    });
    void current.handle.getFile().then((f) => {
      if (!cancelled) setFullUrl(URL.createObjectURL(f));
    });
    return () => {
      cancelled = true;
    };
  }, [current]);

  // Reset zoom/pan when photo changes
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [state.idx]);

  const pickSrc = async () => {
    try {
      const dir = await window.showDirectoryPicker({ mode: 'read' });
      setLoading(true);
      setSrcDir(dir);
      dispatch({ type: 'LOAD_SRC', photos: await listJpegs(dir) });
      setLoading(false);
    } catch {
      setLoading(false);
    }
  };

  const pickTgt = async () => {
    try {
      const dir = await window.showDirectoryPicker({ mode: 'readwrite' });
      setLoading(true);
      setTgtDir(dir);
      dispatch({ type: 'LOAD_TGT', photos: await listJpegs(dir) });
      setLoading(false);
    } catch {
      setLoading(false);
    }
  };

  // Optional target so the filmstrip menu can keep a photo other than the one shown.
  const keep = useCallback(
    async (target?: typeof current) => {
      const photo = target ?? current;
      if (!photo) return;
      if (mode === 'mark') {
        if (starred.has(photo.name)) {
          showToast('Already starred', '');
          return;
        }
        setStarred((s) => new Set([...s, photo.name]));
        undoRef.current.push({ name: photo.name });
        showToast(`★ ${photo.name}`, 'ok');
        return;
      }
      if (!tgtDir) {
        showToast('Choose a keepers folder first', 'err');
        return;
      }
      if (state.kept.has(photo.name)) {
        showToast('Already kept', '');
        return;
      }
      try {
        await copyToDir(photo.handle, tgtDir);
        dispatch({ type: 'KEEP', name: photo.name });
        undoRef.current.push({ name: photo.name });
        showToast(`Kept  ${photo.name}`, 'ok');
      } catch {
        showToast('Copy failed', 'err');
      }
    },
    [current, mode, starred, tgtDir, state.kept, showToast],
  );

  const undo = useCallback(async () => {
    const last = undoRef.current.pop();
    if (!last) return;
    if (mode === 'mark') {
      setStarred((s) => {
        const n = new Set(s);
        n.delete(last.name);
        return n;
      });
      showToast(`Unstarred: ${last.name}`, '');
      return;
    }
    if (!tgtDir) return;
    try {
      await tgtDir.removeEntry(last.name);
    } catch {
      /**/
    }
    dispatch({ type: 'UNDO_KEEP', name: last.name });
    showToast(`Undid: ${last.name}`, '');
  }, [mode, tgtDir, showToast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.ctrlKey && e.key === 'z') {
        e.preventDefault();
        void undo();
        return;
      }
      switch (e.key) {
        case 'ArrowRight':
          e.preventDefault();
          dispatch({ type: 'NAV', idx: state.idx + 1 });
          break;
        case 'ArrowLeft':
          e.preventDefault();
          dispatch({ type: 'NAV', idx: state.idx - 1 });
          break;
        case 'a':
        case 'A':
        case ' ':
          e.preventDefault();
          void keep();
          break;
        case 's':
        case 'S':
        case 'Backspace':
          e.preventDefault();
          dispatch({ type: 'NAV', idx: state.idx + 1 });
          break;
        case 'Tab':
          e.preventDefault();
          dispatch({ type: 'ACTIVE', side: state.active === 'src' ? 'tgt' : 'src' });
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.idx, state.active, keep, undo]);

  const [contextMenu, openContextMenu] = useContextMenu();
  const stageMenu = (): ContextMenuItem[] => [
    {
      label: mode === 'mark' ? 'Star' : 'Keep',
      shortcut: 'A',
      disabled: !current,
      action: () => void keep(),
    },
    {
      label: 'Skip',
      shortcut: 'S',
      disabled: !current,
      action: () => dispatch({ type: 'NAV', idx: state.idx + 1 }),
    },
    { label: 'Undo', shortcut: 'Ctrl+Z', action: () => void undo() },
    { kind: 'separator' },
    {
      label: 'Previous',
      shortcut: '←',
      disabled: state.idx <= 0,
      action: () => dispatch({ type: 'NAV', idx: state.idx - 1 }),
    },
    {
      label: 'Next',
      shortcut: '→',
      disabled: state.idx >= state.src.length - 1,
      action: () => dispatch({ type: 'NAV', idx: state.idx + 1 }),
    },
    { kind: 'separator' },
    {
      label: 'Reset zoom',
      disabled: zoom === 1,
      action: () => {
        setZoom(1);
        setPan({ x: 0, y: 0 });
      },
    },
    { label: 'Change workflow…', action: () => setMode(null) },
  ];

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    setZoom((z) => Math.max(1, Math.min(12, z * (e.deltaY < 0 ? 1.12 : 0.9))));
  };

  const isKept =
    mode === 'mark'
      ? current
        ? starred.has(current.name)
        : false
      : current
        ? state.kept.has(current.name)
        : false;
  const orient = ORIENT_CSS[current?.orient ?? 1] ?? '';
  const imgTransform = `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) scale(${zoom}) ${orient}`;
  const keptCount = mode === 'mark' ? starred.size : state.kept.size;
  const totalCount = state.src.length;

  if (!mode) {
    return (
      <div className={styles.cull} style={{ position: 'relative' }}>
        <div className={styles.modePicker}>
          <div className={styles.modePickerTitle}>How do you want to cull?</div>
          <div className={styles.modePickerSub}>
            Pick a source folder from your device — photos are read locally, nothing is uploaded.
          </div>
          <div className={styles.modePickerRow}>
            <button type="button" className={styles.modeCard} onClick={() => setMode('mark')}>
              <span className={styles.modeCardIcon}>★</span>
              <span className={styles.modeCardLabel}>Star &amp; Flag</span>
              <span className={styles.modeCardDesc}>
                Mark photos in place. No files moved — export your starred picks later.
              </span>
            </button>
            <button type="button" className={styles.modeCard} onClick={() => setMode('transfer')}>
              <span className={styles.modeCardIcon}>📁</span>
              <span className={styles.modeCardLabel}>Transfer Keepers</span>
              <span className={styles.modeCardDesc}>
                Copy selected photos into a separate keepers folder as you go.
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.cull}>
      {/* Header */}
      <header className={styles.header}>
        <button
          type="button"
          className={`${styles.folderBtn} ${srcDir ? styles.folderOn : ''}`}
          onClick={() => void pickSrc()}
          disabled={loading}
        >
          <span>{srcDir?.name ?? 'Source folder'}</span>
          {state.src.length > 0 && <span className={styles.n}>{state.src.length}</span>}
        </button>
        {mode === 'transfer' && (
          <>
            <span className={styles.arrow}>→</span>
            <button
              type="button"
              className={`${styles.folderBtn} ${tgtDir ? styles.folderOn : ''}`}
              onClick={() => void pickTgt()}
              disabled={loading}
            >
              <span>{tgtDir?.name ?? 'Keepers folder'}</span>
              {state.tgt.length > 0 && <span className={styles.n}>{state.tgt.length}</span>}
            </button>
          </>
        )}
        <div className={styles.sortbox}>
          <select
            value={state.sort.key}
            onChange={(e) => dispatch({ type: 'SORT', key: e.target.value as SortKey })}
          >
            <option value="name">Name</option>
            <option value="taken">Date taken</option>
            <option value="size">File size</option>
          </select>
        </div>
        <button
          type="button"
          className={styles.dirBtn}
          onClick={() => dispatch({ type: 'SORT_DIR' })}
        >
          {state.sort.dir === 1 ? '↑' : '↓'}
        </button>
        <button
          type="button"
          className={styles.dirBtn}
          onClick={() => setMode(null)}
          title="Change workflow"
        >
          ⇄
        </button>
        <span style={{ flex: 1 }} />
        {current && (
          <span className={styles.meta}>
            <span className={styles.metaFile}>{current.name}</span>
            <span className={styles.metaPos}>
              {state.idx + 1} / {state.src.length}
            </span>
          </span>
        )}
      </header>

      {/* Stage */}
      <div
        className={`${styles.stage} ${isKept ? (mode === 'mark' ? styles.stageStarred : styles.stageKept) : ''}`}
        onWheel={onWheel}
        onContextMenu={(e) => openContextMenu(e, stageMenu())}
        onMouseDown={(e) => {
          // Left button only, so a right-click doesn't start a pan that never ends.
          if (e.button === 0 && zoom > 1)
            panStart.current = { cx: e.clientX, cy: e.clientY, px: pan.x, py: pan.y };
        }}
        onMouseMove={(e) => {
          if (panStart.current)
            setPan({
              x: panStart.current.px + e.clientX - panStart.current.cx,
              y: panStart.current.py + e.clientY - panStart.current.cy,
            });
        }}
        onMouseUp={() => {
          panStart.current = null;
        }}
        onDoubleClick={() => {
          setZoom(1);
          setPan({ x: 0, y: 0 });
        }}
      >
        {!current && (
          <div className={styles.empty}>
            <b>Nothing loaded</b>Choose a source folder to begin.
          </div>
        )}
        {fullUrl && (
          <img
            className={styles.shot}
            src={fullUrl}
            alt={current?.name ?? ''}
            style={{ transform: imgTransform, cursor: zoom > 1 ? 'grab' : 'default' }}
            draggable={false}
          />
        )}
        {toast && (
          <div
            className={`${styles.toast} ${toast.kind === 'ok' ? styles.toastOk : toast.kind === 'err' ? styles.toastErr : ''}`}
          >
            <span className={styles.toastDot} />
            {toast.msg}
          </div>
        )}
      </div>

      {/* Filmstrip — source */}
      {state.src.length > 0 && (
        <div className={`${styles.rail} ${styles.railActive}`}>
          <div className={styles.railHd}>
            Photos{' '}
            <span className={styles.railN}>
              {state.idx + 1} / {state.src.length}
            </span>
          </div>
          <div className={styles.strip}>
            {state.src.map((p, i) => {
              const markedHere = mode === 'mark' ? starred.has(p.name) : state.kept.has(p.name);
              return (
                <button
                  key={p.name}
                  type="button"
                  className={`${styles.thumb} ${i === state.idx ? styles.thumbCur : ''} ${markedHere ? (mode === 'mark' ? styles.thumbStarred : styles.thumbKept) : ''}`}
                  onClick={() => dispatch({ type: 'NAV', idx: i })}
                  onContextMenu={(e) =>
                    openContextMenu(e, [
                      {
                        label: 'Show',
                        disabled: i === state.idx,
                        action: () => dispatch({ type: 'NAV', idx: i }),
                      },
                      markedHere && mode === 'mark'
                        ? {
                            label: 'Unstar',
                            action: () =>
                              setStarred((s) => {
                                const n = new Set(s);
                                n.delete(p.name);
                                return n;
                              }),
                          }
                        : {
                            label: mode === 'mark' ? 'Star' : 'Keep',
                            disabled: markedHere,
                            action: () => void keep(p),
                          },
                    ])
                  }
                  title={p.name}
                >
                  <ThumbImg photo={p} />
                </button>
              );
            })}
          </div>
        </div>
      )}
      {mode === 'transfer' && state.tgt.length > 0 && (
        <div
          className={`${styles.rail} ${state.active === 'tgt' ? styles.railActive : ''}`}
          onClick={() => dispatch({ type: 'ACTIVE', side: 'tgt' })}
        >
          <div className={styles.railHd}>
            Keepers <span className={styles.railN}>{state.tgt.length}</span>
          </div>
          <div className={styles.strip}>
            {state.tgt.map((p, i) => (
              <Thumb
                key={p.name}
                photo={p}
                isCurrent={i === state.idx && state.active === 'tgt'}
                isKept={true}
                onClick={() => dispatch({ type: 'ACTIVE', side: 'tgt' })}
              />
            ))}
          </div>
        </div>
      )}

      {contextMenu}
      {/* Footer */}
      <footer className={styles.footer}>
        <span className={styles.hint}>
          <kbd>←</kbd>
          <kbd>→</kbd> browse
        </span>
        <span className={`${styles.hint} ${mode === 'mark' ? styles.starHint : ''}`}>
          <kbd>A</kbd> / <kbd>Space</kbd> {mode === 'mark' ? 'star' : 'keep'}
        </span>
        <span className={styles.hint}>
          <kbd>S</kbd> skip
        </span>
        <span className={styles.hint}>
          <kbd>Ctrl Z</kbd> undo
        </span>
        <span className={styles.hint}>scroll=zoom · drag=pan · dbl=reset</span>
        <span className={styles.progress}>
          {keptCount} {mode === 'mark' ? 'starred' : 'kept'}
          <span className={styles.bar}>
            <span
              className={styles.barFill}
              style={{
                width: totalCount ? `${(keptCount / totalCount) * 100}%` : '0%',
                background: mode === 'mark' ? '#f4c542' : undefined,
              }}
            />
          </span>
        </span>
      </footer>
    </div>
  );
}
