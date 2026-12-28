import { useState } from 'react';
import { Download, Share, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallMenuItem() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!isInstallable && !isIOS)) {
    return null;
  }

  return (
    <>
      <DropdownMenuItem
        onClick={() => {
          if (isInstallable) {
            void install();
          } else {
            setShowIOSGuide(true);
          }
        }}
        className="h-8 px-2 text-xs font-medium gap-2 cursor-pointer"
      >
        <Download className="size-3.5 text-muted-foreground" />
        <span>{isIOS && !isInstallable ? 'დაყენება iPhone/iPad-ზე' : 'აპის დაყენება'}</span>
      </DropdownMenuItem>

      <Dialog open={showIOSGuide} onOpenChange={setShowIOSGuide}>
        <DialogContent className="sm:max-w-xs p-0 gap-0">
          <DialogHeader className="px-5 pt-5 pb-3.5 border-b border-border">
            <DialogTitle className="text-base font-semibold">დაყენება iPhone / iPad-ზე</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              საიტის მთავარ ეკრანზე აპლიკაციად დასამატებლად:
            </DialogDescription>
          </DialogHeader>
          <div className="px-5 py-4 space-y-2.5 text-xs text-foreground leading-relaxed">
            <div className="flex items-start gap-2.5">
              <span className="size-5 rounded-full brand-logo-box flex items-center justify-center shrink-0 text-[11px] font-bold">
                1
              </span>
              <span className="flex items-center gap-1 flex-wrap pt-0.5">
                დააჭირეთ Safari-ს ქვედა პანელში <Share className="size-3.5 inline" />{' '}
                <strong>Share</strong> ღილაკს.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="size-5 rounded-full brand-logo-box flex items-center justify-center shrink-0 text-[11px] font-bold">
                2
              </span>
              <span className="pt-0.5">
                ჩამოწიეთ და აირჩიეთ <strong>Add to Home Screen</strong>.
              </span>
            </div>
          </div>
          <DialogFooter className="mx-0 mb-0 px-5 py-3 border-t border-border bg-muted">
            <Button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="h-8 px-4 text-xs font-medium"
            >
              გასაგებია
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function OfflineBanner() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium shadow-lg print:hidden"
      style={{
        backgroundColor: 'var(--status-warn-bg)',
        borderColor: 'var(--status-warn-border)',
        color: 'var(--status-warn)',
      }}
    >
      <WifiOff className="size-3.5 shrink-0" />
      <span>ინტერნეტი გათიშულია — ცვლილებები შეინახება კავშირის აღდგენისას</span>
    </div>
  );
}
