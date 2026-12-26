import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let message = 'აპლიკაციაში დაფიქსირდა მოულოდნელი შეცდომა.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed?.error) {
        if (parsed.error.includes('Missing or insufficient permissions')) {
          message = 'წვდომა შეზღუდულია: გთხოვთ, შეამოწმოთ ანგარიშის უფლებები ან შეხვიდეთ ხელახლა.';
        } else if (parsed.error.includes('Quota exceeded')) {
          message = 'მონაცემთა ბაზის დღიური ლიმიტი ამოიწურა. ლიმიტი განახლდება მომდევნო დღეს.';
        } else {
          message = parsed.error;
        }
      }
    } catch {
      if (error.message) {
        message = error.message;
      }
    }
    return { hasError: true, message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background p-6">
          <div className="w-full max-w-md bg-card border border-border p-8 rounded-xl">
            <div className="flex items-center gap-3 mb-4" style={{ color: 'var(--status-danger)' }}>
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="text-lg font-semibold text-foreground">შეცდომა</h1>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed mb-6">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-primary-foreground bg-primary hover:opacity-90 rounded-md transition-opacity whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              გვერდის განახლება
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
