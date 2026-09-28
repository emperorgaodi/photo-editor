/**
 * Top-level crash barrier.
 *
 * A render error anywhere in the tree would otherwise unmount the whole app and
 * leave a blank page, which is indistinguishable from a hang. This shows what
 * happened and offers a recovery path instead of failing silently.
 */
import { Component } from 'react';
import type { CSSProperties, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Kept as console.error until M9 wires real error reporting.
    console.error('Unhandled render error', error, info.componentStack);
  }

  private readonly handleReload = (): void => {
    window.location.reload();
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div role="alert" style={FALLBACK_STYLE}>
        <h1 style={{ fontSize: 16, margin: 0 }}>Something went wrong</h1>
        <p style={{ color: 'var(--c-text-muted)', maxWidth: '50ch' }}>
          The editor hit an unexpected error. Your photos and edits are stored locally and are not
          affected.
        </p>
        <pre style={PRE_STYLE}>{error.message}</pre>
        <button type="button" onClick={this.handleReload} style={BUTTON_STYLE}>
          Reload the editor
        </button>
      </div>
    );
  }
}

const FALLBACK_STYLE: CSSProperties = {
  height: '100%',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 12,
  padding: 24,
  textAlign: 'center',
};

const PRE_STYLE: CSSProperties = {
  fontFamily: 'var(--font-mono)',
  fontSize: 11,
  color: 'var(--c-danger)',
  background: 'var(--c-surface)',
  border: '1px solid var(--c-border)',
  borderRadius: 4,
  padding: 12,
  maxWidth: '60ch',
  overflowX: 'auto',
};

const BUTTON_STYLE: CSSProperties = {
  background: 'var(--c-surface-raised)',
  border: '1px solid var(--c-border-strong)',
  borderRadius: 4,
  padding: '6px 14px',
};
