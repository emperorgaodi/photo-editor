/** Segmented control that switches between the Library and Develop modules. */
import styles from '@/app/AppShell.module.css';
import { useUiStore, type AppModule } from '@/store/uiStore';

const MODULES: ReadonlyArray<{ id: AppModule; label: string }> = [
  { id: 'library', label: 'Library' },
  { id: 'cull', label: 'Cull' },
  { id: 'develop', label: 'Develop' },
  { id: 'print', label: 'Print' },
];

export function ModuleSwitch() {
  const module = useUiStore((state) => state.module);
  const setModule = useUiStore((state) => state.setModule);

  return (
    <div className={styles.moduleSwitch} role="group" aria-label="Module">
      {MODULES.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          className={styles.moduleButton}
          aria-pressed={module === id}
          onClick={() => setModule(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
