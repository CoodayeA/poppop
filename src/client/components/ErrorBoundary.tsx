import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** `overlay` sits over the clearing; `page` fills the viewport. */
  variant?: 'overlay' | 'page';
  label?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
  resetKey: number;
}

/** Catches render/lazy-chunk failures so a broken view never leaves a blank screen. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, resetKey: 0 };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[poppop] view crashed', error, info);
  }

  private retry = (): void => {
    this.setState((prev) => ({ error: null, resetKey: prev.resetKey + 1 }));
  };

  private reload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    const { error, resetKey } = this.state;
    if (error) {
      const variant = this.props.variant ?? 'page';
      return (
        <div className={`error-boundary error-boundary-${variant}`} role="alert">
          <div className="error-boundary-card">
            <p className="kicker">{this.props.label ?? 'Something went wrong'}</p>
            <h2>This part of the clearing stumbled.</h2>
            <p className="error-boundary-detail">{error.message || 'An unexpected error occurred.'}</p>
            <div className="error-boundary-actions">
              <button type="button" className="btn btn-primary" onClick={this.retry}>
                Try again
              </button>
              <button type="button" className="btn btn-paper" onClick={this.reload}>
                Reload page
              </button>
            </div>
          </div>
        </div>
      );
    }
    return <Fragment key={resetKey}>{this.props.children}</Fragment>;
  }
}
