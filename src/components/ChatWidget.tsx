import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { EyeOff, MessageSquare, Phone, Send, ThumbsUp, Trash2, Users, X } from 'lucide-react';
import type { ChatMessageDoc, OrderDoc } from '../types';
import { clampStr, ROLE_META } from '../types';
import { formatGel, getNameInitial } from '../utils/format';
import { ChatEmojiPicker } from './ChatEmojiPicker';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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

interface ChatWidgetProps {
  messages: ChatMessageDoc[];
  currentUid: string;
  isAdmin: boolean;
  orders: OrderDoc[];
  allOrders: OrderDoc[];
  memberPhotos: Record<string, string>;
  unreadCount: number;
  isOpen: boolean;
  onToggle: () => void;
  onSendMessage: (text: string, orderRef: string) => Promise<void>;
  onDeleteForMe: (msg: ChatMessageDoc) => Promise<void>;
  onDeleteForEveryone: (msg: ChatMessageDoc) => Promise<void>;
  onClearForMe: () => Promise<void>;
  onClearForEveryone: () => Promise<void>;
  onJumpToOrder: (orderNumber: number) => void;
}

function isSmallEmojiOnly(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 24) return false;
  try {
    const noSpace = trimmed.replace(/\s+/g, '');
    if (!noSpace) return false;
    if (!/^(?:\p{Extended_Pictographic}|\u200D|\uFE0F|\u{1F3FB}-\u{1F3FF})+$/u.test(noSpace)) {
      return false;
    }
    const matches = noSpace.match(/\p{Extended_Pictographic}/gu);
    return !!matches && matches.length >= 1 && matches.length <= 3;
  } catch {
    return false;
  }
}

export const ChatWidget: React.FC<ChatWidgetProps> = ({
  messages,
  currentUid,
  isAdmin,
  orders,
  allOrders,
  memberPhotos,
  unreadCount,
  isOpen,
  onToggle,
  onSendMessage,
  onDeleteForMe,
  onDeleteForEveryone,
  onClearForMe,
  onClearForEveryone,
  onJumpToOrder,
}) => {
  const [text, setText] = useState('');
  const [orderRef, setOrderRef] = useState('');
  const [sending, setSending] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [msgToDeleteEveryone, setMsgToDeleteEveryone] = useState<ChatMessageDoc | null>(null);
  const [confirmClearEveryone, setConfirmClearEveryone] = useState(false);
  const [failedPhotos, setFailedPhotos] = useState<Record<string, boolean>>({});
  const feedRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const ordersByNumber = useMemo(() => {
    const map = new Map<number, OrderDoc>();
    for (const o of allOrders) {
      map.set(o.orderNumber, o);
    }
    return map;
  }, [allOrders]);

  const selectedOrder = useMemo(() => {
    if (!orderRef.startsWith('#')) return null;
    const num = Number(orderRef.slice(1));
    return num > 0 ? ordersByNumber.get(num) ?? null : null;
  }, [orderRef, ordersByNumber]);

  useEffect(() => {
    if (isOpen && feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [isOpen, messages.length]);

  const markPhotoFailed = (url: string) => {
    setFailedPhotos((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  };

  const sendMessageContent = async (rawText: string, rawRef: string) => {
    const cleanRef = clampStr(rawRef, 30);
    const cleanText = clampStr(rawText, 1000) || (cleanRef ? `შეკვეთა ${cleanRef}` : '');
    if (!cleanText || sending) return;
    setSending(true);
    setEmojiOpen(false);
    try {
      await onSendMessage(cleanText, cleanRef);
      setText('');
      setOrderRef('');
    } catch (err) {
      console.error('Send chat failed:', err);
      toast.error('მესიჯის გაგზავნა ვერ მოხერხდა');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !orderRef.trim()) {
      await sendMessageContent('👍', '');
      return;
    }
    await sendMessageContent(text, orderRef);
  };

  const handleInsertEmoji = (emoji: string) => {
    const el = inputRef.current;
    if (el && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = (text.slice(0, start) + emoji + text.slice(end)).slice(0, 1000);
      setText(next);
      window.requestAnimationFrame(() => {
        try {
          el.focus();
          const caret = Math.min(next.length, start + emoji.length);
          el.setSelectionRange(caret, caret);
        } catch {
          // Safe fallback on older browsers
        }
      });
      return;
    }
    setText((prev) => (prev + emoji).slice(0, 1000));
  };

  return (
    <div className="fixed bottom-5 right-5 z-50 print:hidden">
      {isOpen && (
        <Card className="mb-3 w-[360px] sm:w-[420px] border border-border shadow-2xl overflow-hidden flex flex-col py-0">
          <div className="bg-muted/70 px-4 py-3.5 border-b border-border flex items-center justify-between">
            <div>
              <div className="font-bold text-sm text-foreground">შიდა სამუშაო ჩათი</div>
              <div className="text-xs text-muted-foreground mt-0.5">
                ადმინი · CNC ოპერატორი · ბუღალტერი
              </div>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={deletingBusy}
                        className="h-9 w-9 text-muted-foreground hover:text-foreground"
                        title="ჩათის წაშლა / გასუფთავება"
                        aria-label="ჩათის წაშლა"
                      />
                    }
                  >
                    <Trash2 className="w-4 h-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuItem
                      onClick={async () => {
                        setDeletingBusy(true);
                        try {
                          await onClearForMe();
                        } finally {
                          setDeletingBusy(false);
                        }
                      }}
                      className="cursor-pointer gap-2 text-xs font-medium"
                    >
                      <EyeOff className="size-3.5" />
                      <span>წაშლა მხოლოდ ჩემთან</span>
                    </DropdownMenuItem>
                    {isAdmin && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() => setConfirmClearEveryone(true)}
                          className="cursor-pointer gap-2 text-xs font-medium"
                        >
                          <Users className="size-3.5" />
                          <span>ყველასთან სრულად წაშლა</span>
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onToggle}
                className="h-9 w-9"
                aria-label="ჩათის დახურვა"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          </div>

          <div ref={feedRef} className="h-80 overflow-y-auto p-4 space-y-4 bg-background">
            {messages.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                ჯერ მესიჯები არ არის
              </div>
            ) : (
              messages.map((msg) => {
                const isMe = msg.senderUid === currentUid;
                const roleLabel = ROLE_META[msg.senderRole]?.label || msg.senderName;
                const roleInitial = getNameInitial(
                  msg.senderName,
                  ROLE_META[msg.senderRole]?.avatar || '?'
                );
                const avatarPhoto = memberPhotos[msg.senderUid] || msg.senderPhotoUrl || '';
                const showPhoto = Boolean(avatarPhoto && !failedPhotos[avatarPhoto]);

                const parsedOrderNum = msg.orderRef.startsWith('#')
                  ? Number(msg.orderRef.slice(1))
                  : 0;
                const linkedOrder =
                  parsedOrderNum > 0 ? ordersByNumber.get(parsedOrderNum) ?? null : null;
                const hideAutoText =
                  Boolean(linkedOrder) && msg.text === `შეკვეთა ${msg.orderRef}`;
                const bigEmojiOnly = !msg.orderRef && isSmallEmojiOnly(msg.text);

                return (
                  <div
                    key={msg.id}
                    className={`group flex items-end gap-2 ${isMe ? 'flex-row-reverse' : 'flex-row'}`}
                  >
                    {/* Sender Avatar (Profile Photo or Initial) */}
                    {showPhoto ? (
                      <img
                        src={avatarPhoto}
                        alt={msg.senderName}
                        referrerPolicy="no-referrer"
                        onError={() => markPhotoFailed(avatarPhoto)}
                        className="size-7 rounded-full object-cover border border-border shrink-0 mb-0.5"
                      />
                    ) : (
                      <div
                        className="size-7 rounded-full bg-secondary border border-border flex items-center justify-center text-xs font-semibold text-foreground shrink-0 mb-0.5"
                        title={`${msg.senderName} (${roleLabel})`}
                      >
                        {roleInitial}
                      </div>
                    )}

                    <div
                      className={`flex flex-col min-w-0 max-w-[82%] ${isMe ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`flex items-center gap-1.5 mb-1 ${isMe ? 'flex-row-reverse' : 'flex-row'}`}
                      >
                        <span className="text-xs font-semibold text-muted-foreground truncate">
                          {msg.senderName} ({roleLabel})
                        </span>
                        <span className="text-[11px] font-mono text-muted-foreground tabular-nums shrink-0">
                          {msg.timeText}
                        </span>
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <button
                                type="button"
                                disabled={deletingBusy}
                                className="p-0.5 rounded text-muted-foreground/60 opacity-60 group-hover:opacity-100 hover:text-destructive transition-opacity cursor-pointer focus-visible:outline-none focus-visible:opacity-100"
                                title="მესიჯის წაშლა"
                                aria-label="მესიჯის წაშლა"
                              />
                            }
                          >
                            <Trash2 className="size-3" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align={isMe ? 'end' : 'start'} className="w-48">
                            <DropdownMenuItem
                              onClick={async () => {
                                setDeletingBusy(true);
                                try {
                                  await onDeleteForMe(msg);
                                } finally {
                                  setDeletingBusy(false);
                                }
                              }}
                              className="cursor-pointer gap-2 text-xs font-medium"
                            >
                              <EyeOff className="size-3.5" />
                              <span>წაშლა ჩემთან</span>
                            </DropdownMenuItem>
                            {isAdmin && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  variant="destructive"
                                  onClick={() => setMsgToDeleteEveryone(msg)}
                                  className="cursor-pointer gap-2 text-xs font-medium"
                                >
                                  <Users className="size-3.5" />
                                  <span>წაშლა ყველასთან</span>
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>

                      <div
                        className={
                          bigEmojiOnly
                            ? 'px-1 py-0.5 text-[34px] leading-tight select-text'
                            : `w-full rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                                isMe
                                  ? 'bg-primary text-primary-foreground rounded-br-sm font-medium'
                                  : 'bg-secondary text-secondary-foreground border border-border rounded-bl-sm'
                              }`
                        }
                      >
                        {msg.orderRef && linkedOrder ? (
                          <button
                            type="button"
                            onClick={() => onJumpToOrder(linkedOrder.orderNumber)}
                            className={`w-full text-left rounded-xl border p-2.5 transition-colors cursor-pointer ${
                              !hideAutoText ? 'mb-2' : ''
                            } ${
                              isMe
                                ? 'bg-primary-foreground/12 border-primary-foreground/20 text-primary-foreground hover:bg-primary-foreground/18'
                                : 'bg-card border-border text-foreground hover:bg-muted/60'
                            }`}
                          >
                            <div className="flex items-baseline justify-between gap-2">
                              <div className="font-semibold text-xs leading-snug min-w-0">
                                <span className="font-mono font-bold mr-1.5">
                                  #{linkedOrder.orderNumber}
                                </span>
                                <span className="break-words">{linkedOrder.clientName}</span>
                              </div>
                              <span className="text-xs font-bold tabular-nums shrink-0">
                                CNC: {formatGel(linkedOrder.cncCost)}
                              </span>
                            </div>

                            {linkedOrder.phone && (
                              <div className="mt-1 flex items-center gap-1 text-[11px] opacity-85 tabular-nums">
                                <Phone className="size-3 shrink-0" />
                                <span>{linkedOrder.phone}</span>
                              </div>
                            )}

                            {linkedOrder.items && linkedOrder.items.length > 0 && (
                              <div
                                className={`mt-1.5 pt-1.5 border-t space-y-0.5 ${
                                  isMe ? 'border-primary-foreground/15' : 'border-border'
                                }`}
                              >
                                {linkedOrder.items.map((item, idx) => (
                                  <div
                                    key={idx}
                                    className="flex items-baseline justify-between gap-2 text-[11px] leading-snug"
                                  >
                                    <span className="opacity-90 break-words">{item.name}</span>
                                    <span className="font-semibold tabular-nums shrink-0">
                                      × {item.qty}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </button>
                        ) : (
                          msg.orderRef && (
                            <button
                              type="button"
                              onClick={() => {
                                if (parsedOrderNum > 0) onJumpToOrder(parsedOrderNum);
                              }}
                              className="inline-block font-mono text-xs font-bold underline underline-offset-2 mr-1.5 cursor-pointer"
                            >
                              {msg.orderRef}
                            </button>
                          )
                        )}

                        {!hideAutoText && <span className="break-words">{msg.text}</span>}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="p-3.5 bg-card border-t border-border space-y-2.5"
          >
            <select
              value={orderRef}
              onChange={(e) => setOrderRef(e.target.value)}
              className="w-full h-9 rounded-lg border border-input bg-background px-2.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">შეკვეთის მიბმა (არასავალდებულო)</option>
              {orders.slice(0, 50).map((o) => (
                <option key={o.id} value={`#${o.orderNumber}`}>
                  #{o.orderNumber} — {o.clientName}
                  {o.phone ? ` · ${o.phone}` : ''} · CNC {formatGel(o.cncCost)}
                </option>
              ))}
            </select>

            {selectedOrder && (
              <div className="rounded-lg border border-border bg-muted/50 px-2.5 py-2 text-[11px] space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-foreground truncate">
                    <span className="font-mono mr-1">#{selectedOrder.orderNumber}</span>
                    {selectedOrder.clientName}
                    {selectedOrder.phone ? ` · ${selectedOrder.phone}` : ''}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-bold text-foreground tabular-nums">
                      CNC: {formatGel(selectedOrder.cncCost)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOrderRef('')}
                      aria-label="მიბმის მოხსნა"
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                </div>
                {selectedOrder.items && selectedOrder.items.length > 0 && (
                  <div className="text-muted-foreground space-y-0.5">
                    {selectedOrder.items.map((item, idx) => (
                      <div key={idx} className="flex items-baseline justify-between gap-2">
                        <span className="truncate">{item.name}</span>
                        <span className="font-semibold text-foreground tabular-nums shrink-0">
                          × {item.qty}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <div className="flex-1 flex items-center rounded-xl border border-input bg-background pl-3 pr-1 h-11 focus-within:ring-2 focus-within:ring-ring transition-shadow">
                <Input
                  ref={inputRef}
                  type="text"
                  maxLength={1000}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="დაწერეთ მესიჯი..."
                  className="flex-1 h-9 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
                />
                <ChatEmojiPicker
                  open={emojiOpen}
                  onOpenChange={setEmojiOpen}
                  onSelect={handleInsertEmoji}
                  disabled={sending}
                />
              </div>
              <Button
                type="submit"
                size="icon"
                disabled={sending}
                className="h-11 w-11 rounded-xl shrink-0"
                title={!text.trim() && !orderRef.trim() ? 'მოწონების გაგზავნა (👍)' : 'გაგზავნა'}
                aria-label={!text.trim() && !orderRef.trim() ? 'მოწონების გაგზავნა' : 'გაგზავნა'}
              >
                {!text.trim() && !orderRef.trim() ? (
                  <ThumbsUp className="w-4 h-4" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Button
        type="button"
        variant="outline"
        onClick={onToggle}
        className="ml-auto h-12 px-5 rounded-xl bg-card border-border shadow-lg font-bold text-sm gap-2 relative"
      >
        <MessageSquare className="w-4 h-4" />
        <span>ჩათი</span>
        {unreadCount > 0 && (
          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-primary text-primary-foreground font-mono text-xs font-bold flex items-center justify-center">
            {unreadCount}
          </span>
        )}
      </Button>

      {/* Admin: Delete Single Message For Everyone Confirm */}
      <AlertDialog
        open={!!msgToDeleteEveryone}
        onOpenChange={(open) => {
          if (!open) setMsgToDeleteEveryone(null);
        }}
      >
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">
              მესიჯის წაშლა ყველასთან
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed">
              ეს მესიჯი სამუდამოდ წაიშლება ყველა თანამშრომლის ჩათიდან. გსურთ გაგრძელება?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 gap-2">
            <AlertDialogCancel className="h-9 px-4 text-sm">გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                if (!msgToDeleteEveryone) return;
                setDeletingBusy(true);
                try {
                  await onDeleteForEveryone(msgToDeleteEveryone);
                } finally {
                  setDeletingBusy(false);
                  setMsgToDeleteEveryone(null);
                }
              }}
              className="h-9 px-4 text-sm font-medium"
            >
              დიახ, წაშლა ყველასთან
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Admin: Clear Whole Chat For Everyone Confirm */}
      <AlertDialog open={confirmClearEveryone} onOpenChange={setConfirmClearEveryone}>
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">
              ჩათის წაშლა ყველასთან
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed">
              ჩათის ყველა მესიჯი ({messages.length}) სამუდამოდ წაიშლება ყველა თანამშრომლისთვის.
              გსურთ გაგრძელება?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 gap-2">
            <AlertDialogCancel className="h-9 px-4 text-sm">გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                setDeletingBusy(true);
                try {
                  await onClearForEveryone();
                } finally {
                  setDeletingBusy(false);
                  setConfirmClearEveryone(false);
                }
              }}
              className="h-9 px-4 text-sm font-medium"
            >
              დიახ, ყველასთან წაშლა
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
