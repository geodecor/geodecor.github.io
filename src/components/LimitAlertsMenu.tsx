import React, { useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { type LimitAlertItem, type LimitCategoryKey } from '../utils/limitAlerts';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface LimitAlertsMenuProps {
  isAdmin: boolean;
  alerts: LimitAlertItem[];
  busyKey: LimitCategoryKey | null;
  onDeleteOldestMonth: (category: LimitCategoryKey) => Promise<void>;
}

export const LimitAlertsMenu: React.FC<LimitAlertsMenuProps> = ({
  isAdmin,
  alerts,
  busyKey,
  onDeleteOldestMonth,
}) => {
  const [open, setOpen] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<LimitAlertItem | null>(null);

  if (!isAdmin || alerts.length === 0) return null;

  const hasCritical = alerts.some((a) => a.percentRemaining <= 2);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        title="ლიმიტის გაფრთხილება — დარჩენილია 10% ან ნაკლები"
        className="h-8 px-2.5 gap-1.5 text-xs font-semibold tabular-nums shrink-0"
        style={{
          borderColor: hasCritical ? 'var(--status-danger)' : 'var(--status-warn)',
          color: hasCritical ? 'var(--status-danger)' : 'var(--status-warn)',
        }}
      >
        <AlertTriangle className="size-3.5 shrink-0" />
        <span className="hidden md:inline">ლიმიტი</span>
        <span>{alerts.length}</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg p-0 gap-0">
          <DialogHeader className="px-5 pt-5 pb-3.5 border-b border-border">
            <DialogTitle className="text-base font-semibold flex items-center gap-2">
              <AlertTriangle
                className="size-4 shrink-0"
                style={{ color: hasCritical ? 'var(--status-danger)' : 'var(--status-warn)' }}
              />
              <span>ლიმიტის გაფრთხილება</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              ჩამოთვლილ კატეგორიებში დარჩენილია ლიმიტის 10% ან ნაკლები. წაშლის ღილაკი
              ასუფთავებს მხოლოდ ყველაზე ძველ თვეს კონკრეტულ კატეგორიაში.
            </DialogDescription>
          </DialogHeader>

          <div className="px-5 py-4 space-y-3 max-h-[60vh] overflow-y-auto">
            {alerts.map((alert) => {
              const isCritical = alert.percentRemaining <= 2;
              const isBusy = busyKey === alert.key;
              const barColor = isCritical ? 'var(--status-danger)' : 'var(--status-warn)';

              return (
                <div
                  key={alert.key}
                  className="rounded-lg border border-border bg-muted/30 p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-foreground">{alert.label}</div>
                      <div className="text-xs text-muted-foreground tabular-nums mt-0.5">
                        {alert.count.toLocaleString('en-US')} /{' '}
                        {alert.max.toLocaleString('en-US')} · დარჩენილია {alert.percentRemaining}%
                      </div>
                    </div>
                    <span
                      className="text-xs font-semibold tabular-nums shrink-0"
                      style={{ color: barColor }}
                    >
                      {alert.percentUsed}%
                    </span>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-border overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, alert.percentUsed)}%`,
                        backgroundColor: barColor,
                      }}
                    />
                  </div>

                  {alert.oldestMonthLabel ? (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-0.5">
                      <div className="text-xs text-muted-foreground">
                        ყველაზე ძველი თვე:{' '}
                        <span className="font-semibold text-foreground">
                          {alert.oldestMonthLabel}
                        </span>{' '}
                        <span className="tabular-nums">({alert.oldestMonthCount} ჩანაწერი)</span>
                      </div>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={Boolean(busyKey)}
                        onClick={() => setConfirmTarget(alert)}
                        className="h-8 px-3 text-xs font-medium gap-1.5 shrink-0"
                      >
                        <Trash2 className="size-3.5" />
                        <span>{isBusy ? 'იშლება...' : 'ყველაზე ძველი თვის წაშლა'}</span>
                      </Button>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {alert.readOnlyHint ||
                        'ამ კატეგორიაში თარიღით დაჯგუფებული წასაშლელი ჩანაწერები ვერ მოიძებნა.'}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <DialogFooter className="mx-0 mb-0 px-5 py-3 border-t border-border bg-muted/40">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              className="h-9 px-3.5 text-sm"
            >
              დახურვა
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(confirmTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setConfirmTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ყველაზე ძველი თვის წაშლა</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmTarget
                ? `ნამდვილად გსურთ „${confirmTarget.label}“-დან ${confirmTarget.oldestMonthLabel}-ის ყველა ჩანაწერის (${confirmTarget.oldestMonthCount}) სამუდამოდ წაშლა? ეს მოქმედება მხოლოდ ამ კატეგორიას შეეხება და უკან ვეღარ დაბრუნდება.`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (!confirmTarget) return;
                const key = confirmTarget.key;
                setConfirmTarget(null);
                void onDeleteOldestMonth(key);
              }}
            >
              სამუდამოდ წაშლა
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
