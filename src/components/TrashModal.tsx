import React, { useMemo, useState } from 'react';
import { RotateCcw, Search, Trash2 } from 'lucide-react';
import {
  type OrderDoc,
  ROLE_META,
  TRASH_RETENTION_DAYS,
  TRASH_RETENTION_MS,
  type TrashAuditDoc,
} from '../types';
import { formatDateGeo, formatGel } from '../utils/format';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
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

interface TrashModalProps {
  open: boolean;
  isAdmin: boolean;
  trashedOrders: OrderDoc[];
  trashAuditMap: Record<string, TrashAuditDoc>;
  onClose: () => void;
  onRestoreOrder: (order: OrderDoc) => Promise<void>;
  onPermanentDeleteOrder: (order: OrderDoc) => Promise<void>;
  onEmptyTrash: (ordersToPurge: OrderDoc[]) => Promise<void>;
}

function getTrashTiming(order: OrderDoc, nowMs: number): {
  deletedDateText: string;
  daysLeft: number;
} {
  const deletedMs = order.deletedAt?.toMillis?.() ?? nowMs;
  const effectiveTrashMs = Math.max(deletedMs, order.updatedAt?.toMillis?.() ?? deletedMs);
  const elapsed = Math.max(0, nowMs - effectiveTrashMs);
  const remainingMs = Math.max(0, TRASH_RETENTION_MS - elapsed);
  const daysLeft = Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
  const d = new Date(effectiveTrashMs);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
  return {
    deletedDateText: formatDateGeo(iso),
    daysLeft: Math.min(TRASH_RETENTION_DAYS, daysLeft),
  };
}

export const TrashModal: React.FC<TrashModalProps> = ({
  open,
  isAdmin,
  trashedOrders,
  trashAuditMap,
  onClose,
  onRestoreOrder,
  onPermanentDeleteOrder,
  onEmptyTrash,
}) => {
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [orderToPurge, setOrderToPurge] = useState<OrderDoc | null>(null);
  const [confirmEmptyAll, setConfirmEmptyAll] = useState(false);

  const nowMs = Date.now();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return trashedOrders;
    return trashedOrders.filter((o) => {
      const audit = isAdmin ? trashAuditMap[o.id] : undefined;
      const boards = (o.items || []).map((i) => i.name).join(' ').toLowerCase();
      return (
        String(o.orderNumber).includes(q) ||
        o.year.includes(q) ||
        o.clientName.toLowerCase().includes(q) ||
        (o.phone || '').toLowerCase().includes(q) ||
        (o.taxId || '').toLowerCase().includes(q) ||
        boards.includes(q) ||
        (audit?.deletedByName || '').toLowerCase().includes(q) ||
        (audit?.deletedByEmail || '').toLowerCase().includes(q)
      );
    });
  }, [trashedOrders, search, isAdmin, trashAuditMap]);

  const handleRestore = async (order: OrderDoc) => {
    if (busyId) return;
    setBusyId(order.id);
    try {
      await onRestoreOrder(order);
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmPurgeOne = async () => {
    if (!orderToPurge || busyId) return;
    const target = orderToPurge;
    setOrderToPurge(null);
    setBusyId(target.id);
    try {
      await onPermanentDeleteOrder(target);
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmEmptyAll = async () => {
    if (trashedOrders.length === 0 || busyId) return;
    setConfirmEmptyAll(false);
    setBusyId('__all__');
    try {
      await onEmptyTrash(trashedOrders);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
      >
        <DialogContent className="sm:max-w-[860px] max-h-[88vh] flex flex-col p-0 gap-0">
          <DialogHeader className="px-6 pt-5 pb-4 border-b border-border shrink-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-8">
              <div>
                <DialogTitle className="text-base font-semibold text-foreground flex items-center gap-2">
                  <Trash2 className="size-4 text-muted-foreground" />
                  <span>ნაგავი</span>
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">
                    ({trashedOrders.length})
                  </span>
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-1">
                  წაშლილი შეკვეთები ინახება {TRASH_RETENTION_DAYS} დღის განმავლობაში, შემდეგ კი
                  სამუდამოდ იშლება.
                </DialogDescription>
              </div>

              {isAdmin && trashedOrders.length > 0 && (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={busyId !== null}
                  onClick={() => setConfirmEmptyAll(true)}
                  className="h-8.5 px-3.5 text-xs font-semibold gap-1.5 shrink-0 bg-destructive text-white hover:bg-destructive/90 border border-destructive/20"
                >
                  <Trash2 className="size-3.5" />
                  <span>
                    {busyId === '__all__'
                      ? 'იშლება...'
                      : `ნაგვის გასუფთავება (${trashedOrders.length})`}
                  </span>
                </Button>
              )}
            </div>

            {trashedOrders.length > 0 && (
              <div className="relative mt-3">
                <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={
                    isAdmin
                      ? 'ძიება ნომრით, დამკვეთით, წამშლელით...'
                      : 'ძიება ნომრით, დამკვეთით, ფილით...'
                  }
                  className="h-8.5 pl-8.5 pr-3 text-xs bg-card"
                />
              </div>
            )}
          </DialogHeader>

          <div className="flex-1 overflow-y-auto px-6 py-4">
            {trashedOrders.length === 0 ? (
              <div className="py-12 text-center">
                <div className="size-10 rounded-lg bg-muted text-muted-foreground flex items-center justify-center mx-auto mb-3">
                  <Trash2 className="size-5" />
                </div>
                <h3 className="text-sm font-semibold text-foreground">ნაგავი ცარიელია</h3>
                <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                  წაშლილი შეკვეთები აქ გამოჩნდება და 30 დღის განმავლობაში შეგეძლებათ მათი აღდგენა.
                </p>
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                ძიებით წაშლილი შეკვეთები ვერ მოიძებნა.
              </div>
            ) : (
              <div className="rounded-lg border border-border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 hover:bg-muted/50 border-b border-border">
                      <TableHead className="py-2 px-3 text-xs font-medium text-muted-foreground whitespace-nowrap">
                        #
                      </TableHead>
                      <TableHead className="py-2 px-3 text-xs font-medium text-muted-foreground whitespace-nowrap">
                        დამკვეთი
                      </TableHead>
                      <TableHead className="py-2 px-3 text-xs font-medium text-muted-foreground whitespace-nowrap">
                        ფილა და თანხა
                      </TableHead>
                      <TableHead className="py-2 px-3 text-xs font-medium text-muted-foreground whitespace-nowrap">
                        შენახვის ვადა
                      </TableHead>
                      {isAdmin && (
                        <TableHead className="py-2 px-3 text-xs font-medium text-muted-foreground whitespace-nowrap">
                          ვინ წაშალა
                        </TableHead>
                      )}
                      <TableHead className="py-2 px-3 text-right text-xs font-medium text-muted-foreground whitespace-nowrap">
                        მოქმედება
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((order) => {
                      const timing = getTrashTiming(order, nowMs);
                      const audit = isAdmin ? trashAuditMap[order.id] : undefined;
                      const isRowBusy = busyId === order.id || busyId === '__all__';

                      return (
                        <TableRow
                          key={order.id}
                          className="border-b border-border hover:bg-muted/35"
                        >
                          <TableCell className="py-2.5 px-3 align-top whitespace-nowrap">
                            <div className="text-xs font-semibold text-foreground tabular-nums">
                              #{order.orderNumber}
                            </div>
                            <div className="text-[11px] text-muted-foreground tabular-nums">
                              {order.year} წ.
                            </div>
                          </TableCell>

                          <TableCell className="py-2.5 px-3 align-top whitespace-nowrap">
                            <div className="text-xs font-semibold text-foreground">
                              {order.clientName}
                            </div>
                            {order.phone && (
                              <div className="text-[11px] text-muted-foreground tabular-nums">
                                {order.phone}
                              </div>
                            )}
                          </TableCell>

                          <TableCell className="py-2.5 px-3 align-top whitespace-normal min-w-[180px]">
                            <div className="text-xs text-foreground leading-snug">
                              {(order.items || [])
                                .map((it) => `${it.name} × ${it.qty}`)
                                .join(', ')}
                            </div>
                            <div
                              className="text-[11px] font-medium mt-0.5 tabular-nums"
                              style={{ color: 'var(--status-success)' }}
                            >
                              სულ: {formatGel(order.totalCost)}
                            </div>
                          </TableCell>

                          <TableCell className="py-2.5 px-3 align-top whitespace-nowrap">
                            <div
                              className="text-xs font-medium tabular-nums"
                              style={{
                                color:
                                  timing.daysLeft <= 3
                                    ? 'var(--status-danger)'
                                    : 'var(--foreground)',
                              }}
                            >
                              დარჩა {timing.daysLeft} დღე
                            </div>
                            <div className="text-[11px] text-muted-foreground tabular-nums">
                              წაშლილია: {timing.deletedDateText}
                            </div>
                          </TableCell>

                          {isAdmin && (
                            <TableCell className="py-2.5 px-3 align-top whitespace-nowrap">
                              {audit ? (
                                <div className="space-y-0.5">
                                  <div className="text-xs font-medium text-foreground">
                                    {audit.deletedByName} ·{' '}
                                    <span className="text-muted-foreground font-normal">
                                      {ROLE_META[audit.deletedByRole]?.label || audit.deletedByRole}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-muted-foreground">
                                    {audit.deletedByEmail}
                                  </div>
                                </div>
                              ) : !order.confirmed && !order.completed ? (
                                <div className="space-y-0.5">
                                  <div className="text-xs font-medium text-foreground">
                                    ავტომატურად
                                  </div>
                                  <div className="text-[11px] text-muted-foreground">
                                    3 თვე სპამში (ვადა გავიდა)
                                  </div>
                                </div>
                              ) : (
                                <span className="text-xs text-muted-foreground">—</span>
                              )}
                            </TableCell>
                          )}

                          <TableCell className="py-2.5 px-3 align-top text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isRowBusy}
                                onClick={() => void handleRestore(order)}
                                className="h-7 px-2.5 text-xs font-medium gap-1"
                              >
                                <RotateCcw className="size-3" />
                                <span>აღდგენა</span>
                              </Button>
                              {isAdmin && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={isRowBusy}
                                  onClick={() => setOrderToPurge(order)}
                                  title="სამუდამოდ წაშლა"
                                  className="size-7 text-muted-foreground hover:text-destructive"
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>

          <DialogFooter className="mx-0 mb-0 px-6 py-3.5 border-t border-border bg-muted/40 shrink-0">
            <Button type="button" variant="outline" onClick={onClose} className="h-9 px-4 text-sm">
              დახურვა
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Permanent single delete confirm (Admin only) */}
      <AlertDialog
        open={!!orderToPurge}
        onOpenChange={(next) => {
          if (!next) setOrderToPurge(null);
        }}
      >
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">
              შეკვეთის სამუდამოდ წაშლა
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed">
              შეკვეთა{' '}
              <strong className="text-foreground">
                #{orderToPurge?.orderNumber} — {orderToPurge?.clientName}
              </strong>{' '}
              სამუდამოდ წაიშლება ბაზიდან. ეს მოქმედება შეუქცევადია.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 gap-2">
            <AlertDialogCancel className="h-9 px-4 text-sm">გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void handleConfirmPurgeOne()}
              className="h-9 px-4 text-sm font-medium"
            >
              სამუდამოდ წაშლა
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Empty Trash confirm (Admin only) */}
      <AlertDialog open={confirmEmptyAll} onOpenChange={setConfirmEmptyAll}>
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">
              ნაგვის სრულად გასუფთავება
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed">
              ნაგავში არსებული ყველა შეკვეთა ({trashedOrders.length}) სამუდამოდ წაიშლება.
              გსურთ გაგრძელება?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 gap-2">
            <AlertDialogCancel className="h-9 px-4 text-sm">გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void handleConfirmEmptyAll()}
              className="h-9 px-4 text-sm font-medium"
            >
              დიახ, გასუფთავება
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
