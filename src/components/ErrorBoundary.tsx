import React from 'react';

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error): void {
    // Keep failure visible in console without crashing the root tree
    console.error('[Red Queen] Uncaught UI error:', error);
  }

  render(): React.ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen w-screen flex items-center justify-center bg-[#0F1416] text-[#DEE3E5] p-6">
        <div className="max-w-md w-full rounded-2xl border border-[#252B2D] bg-[#1B2022] p-6 space-y-4 text-center">
          <img
            src="/red-queen-icon.png"
            alt="Red Queen Agent"
            className="w-16 h-16 rounded-2xl mx-auto object-cover border border-[#303638]"
          />
          <div className="space-y-1.5">
            <h1 className="font-display text-lg font-semibold text-[#FFB4AB]">
              Red Queen Recovery
            </h1>
            <p className="text-xs text-[#BEC8CA] break-words">
              {this.state.error.message || 'An unexpected interface error occurred.'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.removeItem('rq_gateway_url');
                } catch {
                  // ignore storage errors
                }
                window.location.reload();
              }}
              className="px-4 py-2 rounded-xl border border-[#303638] bg-[#252B2D] text-xs font-medium text-[#DEE3E5]"
            >
              Reset Gateway URL
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-[#990000] text-xs font-medium text-[#F5FAFC]"
            >
              Reload App
            </button>
          </div>
        </div>
      </div>
    );
  }
}
