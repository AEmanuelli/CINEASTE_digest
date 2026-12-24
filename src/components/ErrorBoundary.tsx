import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Une erreur inattendue est survenue.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('ErrorBoundary caught:', error, info);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#fbf3f4] text-[#1a0d10]">
          <div className="max-w-md w-full bg-white rounded-2xl border border-[#e8d6da] p-8 shadow-sm text-center space-y-4">
            <h1 className="font-display text-3xl text-[#b3122e]">Oups, un accroc</h1>
            <p className="text-sm text-[#5d4a4e]">
              L&apos;application a rencontré un problème momentané. Recharge la page pour reprendre ton espace privé.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-6 py-3 rounded-full bg-[#b3122e] text-white font-semibold hover:brightness-110 transition cursor-pointer"
            >
              Recharger
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
