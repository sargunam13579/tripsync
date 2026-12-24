import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
}

const RESETTABLE_CACHE_KEYS = [
  'tripsync_cached_route',
  'tripsync_map_labels_v1',
  'tripsync_inspected_places_v1',
  'tripsync_offline_regions'
];

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    errorStack: ''
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error',
      errorStack: error?.stack || ''
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[TripSync ErrorBoundary]', error, info?.componentStack);
    try {
      localStorage.setItem(
        'tripsync_last_crash',
        JSON.stringify({
          message: error?.message || String(error),
          stack: (info?.componentStack || error?.stack || '').slice(0, 1200),
          ts: Date.now()
        })
      );
    } catch {}
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetCacheAndReload = () => {
    try {
      RESETTABLE_CACHE_KEYS.forEach((k) => localStorage.removeItem(k));
    } catch {}
    try {
      if ('indexedDB' in window) {
        window.indexedDB.deleteDatabase('tripsync-tile-db');
      }
    } catch {}
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: '#0f172a',
          color: '#f8fafc',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          zIndex: 99999
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '400px',
            backgroundColor: '#1e293b',
            border: '1px solid rgba(248,113,113,0.45)',
            borderRadius: '20px',
            padding: '24px',
            boxShadow: '0 20px 50px rgba(0,0,0,0.5)',
            textAlign: 'center'
          }}
        >
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '999px',
              backgroundColor: 'rgba(239,68,68,0.18)',
              color: '#f87171',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 14px',
              fontSize: '24px',
              fontWeight: 900
            }}
          >
            !
          </div>
          <h2 style={{ margin: '0 0 8px', fontSize: '18px', fontWeight: 800 }}>
            TripSync hit an unexpected error
          </h2>
          <p
            style={{
              margin: '0 0 14px',
              fontSize: '12.5px',
              lineHeight: 1.5,
              color: '#cbd5e1',
              wordBreak: 'break-word'
            }}
          >
            {this.state.errorMessage}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <button
              type="button"
              onClick={this.handleReload}
              style={{
                width: '100%',
                padding: '12px 16px',
                borderRadius: '12px',
                border: 'none',
                backgroundColor: '#4f46e5',
                color: '#ffffff',
                fontSize: '13.5px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              Reload App
            </button>
            <button
              type="button"
              onClick={this.handleResetCacheAndReload}
              style={{
                width: '100%',
                padding: '11px 16px',
                borderRadius: '12px',
                border: '1px solid #475569',
                backgroundColor: '#0f172a',
                color: '#e2e8f0',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Clear Map Cache &amp; Reload
            </button>
          </div>

          {this.state.errorStack && (
            <details style={{ marginTop: '14px', textAlign: 'left' }}>
              <summary style={{ fontSize: '11px', color: '#94a3b8', cursor: 'pointer' }}>
                Technical details
              </summary>
              <pre
                style={{
                  marginTop: '8px',
                  padding: '8px',
                  borderRadius: '8px',
                  backgroundColor: '#020617',
                  color: '#94a3b8',
                  fontSize: '10px',
                  maxHeight: '140px',
                  overflow: 'auto',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word'
                }}
              >
                {this.state.errorStack.slice(0, 800)}
              </pre>
            </details>
          )}
        </div>
      </div>
    );
  }
}
