import { AlertCircle, RefreshCw } from 'lucide-react';
import { Component } from 'react';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    console.error('REPTRIBE ErrorBoundary caught:', error);
  }

  handleReload = () => {
    this.setState({ hasError: false });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#050706] text-[#F4F7F2] px-5 flex items-center justify-center">
          <div className="w-full max-w-[380px] rep-card p-6 text-center space-y-4">
            <AlertCircle className="w-8 h-8 text-red-300 mx-auto" aria-hidden="true" />
            <div className="space-y-1.5">
              <h1 className="text-[20px] font-extrabold tracking-[-0.02em]">Something went wrong</h1>
              <p className="text-[13px] text-[#A4AEA5] leading-relaxed">
                REPTRIBE hit an unexpected issue. Your saved data is safe—reload to continue.
              </p>
            </div>
            <button
              type="button"
              onClick={this.handleReload}
              className="rep-btn-primary w-full flex items-center justify-center gap-2 text-[14.5px] cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Reload App</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
