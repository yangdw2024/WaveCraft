import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || '未知前端渲染异常',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[WaveCraft ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-[#06090f] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-2xl border border-rose-500/40 bg-slate-950/90 p-6 space-y-4 shadow-2xl">
            <h1 className="text-base font-bold text-rose-300">
              界面渲染遇到异常（已被安全隔离）
            </h1>
            <p className="text-xs text-slate-300 font-mono break-all bg-slate-900/80 border border-slate-800 rounded-xl p-3">
              {this.state.message}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-3.5 py-1.5 rounded-xl bg-sky-500/20 border border-sky-400/50 text-sky-200 text-xs font-semibold cursor-pointer"
              >
                重试渲染
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-3.5 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                刷新页面
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
