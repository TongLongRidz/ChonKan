import React from 'react';
import { RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Catches unexpected runtime or lazy-chunk load errors so the player sees a clean
 * dark recovery screen instead of a blank page.
 */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(err: unknown): ErrorBoundaryState {
    const message =
      err instanceof Error ? err.message : 'เกิดข้อผิดพลาดที่ไม่คาดคิด';
    return { hasError: true, message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="countdown-screen">
          <div className="summary-modal" style={{ maxWidth: 440 }}>
            <h2>เกิดข้อผิดพลาดในการโหลด</h2>
            <p className="summary-sub" style={{ marginBottom: 18 }}>
              {this.state.message}
            </p>
            <div className="summary-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={() => window.location.reload()}
              >
                <RotateCcw size={16} />
                <span>โหลดหน้าใหม่</span>
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
