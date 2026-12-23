import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

interface State {
  hasError: boolean;
  errorMessage: string;
  isPermissionError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '', isPermissionError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    let message = error.message || 'უცნობი შეცდომა';
    let isPerm = false;
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed.error === 'string') {
        message = parsed.error;
        if (
          parsed.error.toLowerCase().includes('permission') ||
          parsed.error.toLowerCase().includes('insufficient')
        ) {
          isPerm = true;
        }
      }
    } catch {
      if (message.toLowerCase().includes('permission')) {
        isPerm = true;
      }
    }
    return { hasError: true, errorMessage: message, isPermissionError: isPerm };
  }

  componentDidCatch(error: Error) {
    console.error('App ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-4 bg-background">
          <Card className="max-w-md w-full p-6 text-center space-y-4 border border-border">
            <div
              className="w-12 h-12 rounded-xl border flex items-center justify-center mx-auto"
              style={{
                backgroundColor: 'var(--status-danger-bg)',
                borderColor: 'var(--status-danger-border)',
                color: 'var(--status-danger)',
              }}
            >
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-foreground">
                {this.state.isPermissionError
                  ? 'წვდომა შეზღუდულია'
                  : 'დაფიქსირდა სისტემური შეცდომა'}
              </h2>
              <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
                {this.state.isPermissionError
                  ? 'თქვენს ანგარიშს არ აქვს ამ მოქმედების უფლება. შეამოწმეთ როლი ან დაუკავშირდით ადმინისტრატორს.'
                  : this.state.errorMessage}
              </p>
            </div>
            <Button
              type="button"
              onClick={() => window.location.reload()}
              className="h-11 px-5 text-sm font-bold gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>გვერდის განახლება</span>
            </Button>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}
