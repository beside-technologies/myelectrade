import React from 'react';
import { StateBlock } from './StateBlock.tsx';
import { Button } from './Button.tsx';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Unexpected application error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-xl px-4 py-20">
          <StateBlock
            mode="error"
            title="Something interrupted this screen"
            description={this.state.message}
            action={
              <Button onClick={() => window.location.reload()}>Reload Page</Button>
            }
          />
        </div>
      );
    }
    return this.props.children;
  }
}
