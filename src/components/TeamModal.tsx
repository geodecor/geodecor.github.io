import React, { useState } from 'react';
import { toast } from 'sonner';
import { Check, Pencil, Trash2, UserPlus, X } from 'lucide-react';
import type { MemberPrivateInfo, MemberProfile, RoleId, TeamInvite } from '../types';
import { clampStr, ROLE_META } from '../types';
import { getNameInitial } from '../utils/format';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';

interface TeamModalProps {
  open: boolean;
  currentUid: string;
  members: MemberProfile[];
  memberEmails: Record<string, MemberPrivateInfo>;
  invites: TeamInvite[];
  onClose: () => void;
  onCreateInvite: (email: string, displayName: string, role: RoleId) => Promise<void>;
  onDeleteInvite: (invite: TeamInvite) => Promise<void>;
  onUpdateInviteName: (invite: TeamInvite, newName: string) => Promise<void>;
  onUpdateMemberName: (member: MemberProfile, newName: string) => Promise<void>;
  onUpdateMemberRole: (member: MemberProfile, newRole: RoleId) => Promise<void>;
  onRemoveMember: (member: MemberProfile) => Promise<void>;
}

export const TeamModal: React.FC<TeamModalProps> = ({
  open,
  currentUid,
  members,
  memberEmails,
  invites,
  onClose,
  onCreateInvite,
  onDeleteInvite,
  onUpdateInviteName,
  onUpdateMemberName,
  onUpdateMemberRole,
  onRemoveMember,
}) => {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<RoleId>('operator');
  const [submitting, setSubmitting] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<MemberProfile | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [savingName, setSavingName] = useState(false);

  const startEditName = (key: string, currentName: string) => {
    setEditingKey(key);
    setEditingName(currentName);
  };

  const cancelEditName = () => {
    if (savingName) return;
    setEditingKey(null);
    setEditingName('');
  };

  const saveMemberName = async (member: MemberProfile) => {
    if (savingName) return;
    const clean = clampStr(editingName, 100);
    if (!clean) return;
    if (clean === member.displayName) {
      cancelEditName();
      return;
    }
    setSavingName(true);
    try {
      await onUpdateMemberName(member, clean);
      setEditingKey(null);
      setEditingName('');
    } catch {
      // Error toast is shown by parent handler
    } finally {
      setSavingName(false);
    }
  };

  const saveInviteName = async (invite: TeamInvite) => {
    if (savingName) return;
    const clean = clampStr(editingName, 100);
    if (!clean) return;
    if (clean === invite.displayName) {
      cancelEditName();
      return;
    }
    setSavingName(true);
    try {
      await onUpdateInviteName(invite, clean);
      setEditingKey(null);
      setEditingName('');
    } catch {
      // Error toast is shown by parent handler
    } finally {
      setSavingName(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const cleanEmail = clampStr(email, 150).toLowerCase();
    const cleanName = clampStr(displayName, 100);
    if (!cleanEmail || !cleanName) return;

    const alreadyInvited = invites.some((inv) => (inv.email || '').toLowerCase() === cleanEmail);
    if (alreadyInvited) {
      toast.warning('ამ ელ-ფოსტაზე მოწვევა უკვე გაგზავნილია');
      return;
    }

    const alreadyMember = Object.values(memberEmails).some(
      (info) => (info.email || '').toLowerCase() === cleanEmail
    );
    if (alreadyMember) {
      toast.warning('ეს თანამშრომელი უკვე დამატებულია გუნდში');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateInvite(cleanEmail, cleanName, role);
      setEmail('');
      setDisplayName('');
      setRole('operator');
    } catch (err) {
      console.error('Create invite failed:', err);
      toast.error('მოწვევის დამატება ვერ მოხერხდა');
    } finally {
      setSubmitting(false);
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
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto p-0 gap-0">
          <DialogHeader className="px-6 pt-5 pb-4 border-b border-border">
            <DialogTitle className="text-base font-semibold">გუნდი და წვდომის როლები</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              ადმინი (ყველა სექცია) · CNC ოპერატორი (შეკვეთები და მარაგი) · ბუღალტერი (მხოლოდ
              შეკვეთები).
            </DialogDescription>
          </DialogHeader>

          <div className="px-6 py-5 space-y-5">
            {/* Invite Form */}
            <form
              onSubmit={handleInvite}
              className="rounded-lg border border-border bg-muted p-4 space-y-3"
            >
              <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <UserPlus className="size-3.5" />
                <span>ახალი თანამშრომლის დამატება</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-4 space-y-1">
                  <Label className="text-xs text-muted-foreground">სახელი გვარი</Label>
                  <Input
                    type="text"
                    required
                    maxLength={100}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="გიორგი ბერიძე"
                    className="h-9 text-sm bg-card"
                  />
                </div>
                <div className="sm:col-span-4 space-y-1">
                  <Label className="text-xs text-muted-foreground">ელ-ფოსტა</Label>
                  <Input
                    type="email"
                    required
                    maxLength={150}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@geodecor.ge"
                    className="h-9 text-sm bg-card"
                  />
                </div>
                <div className="sm:col-span-4 space-y-1">
                  <Label className="text-xs text-muted-foreground">როლი</Label>
                  <div className="flex gap-1.5">
                    <Select
                      value={role}
                      items={{
                        operator: ROLE_META.operator.label,
                        accountant: ROLE_META.accountant.label,
                        admin: ROLE_META.admin.label,
                      }}
                      onValueChange={(v) => setRole((v as RoleId) || 'operator')}
                    >
                      <SelectTrigger className="h-9 flex-1 bg-card text-xs">
                        <SelectValue>
                          {(val) => ROLE_META[val as RoleId]?.label || ROLE_META.operator.label}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="operator">CNC ოპერატორი</SelectItem>
                        <SelectItem value="accountant">ბუღალტერი</SelectItem>
                        <SelectItem value="admin">ადმინი</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      type="submit"
                      disabled={submitting}
                      className="h-9 px-3 text-xs font-medium shrink-0"
                    >
                      {submitting ? '...' : 'დამატება'}
                    </Button>
                  </div>
                </div>
              </div>
            </form>

            {/* Active Members */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-foreground">
                აქტიური თანამშრომლები ({members.length})
              </h3>
              <div className="divide-y divide-border rounded-lg border border-border overflow-hidden">
                {members.map((m) => {
                  const isSelf = m.uid === currentUid;
                  const emailStr = memberEmails[m.uid]?.email;
                  return (
                    <div
                      key={m.uid}
                      className="px-3.5 py-2.5 bg-card flex flex-wrap items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="size-8 rounded-md bg-secondary border border-border flex items-center justify-center font-semibold text-xs text-foreground shrink-0">
                          {getNameInitial(m.displayName, m.avatar)}
                        </div>
                        <div className="min-w-0 flex-1">
                          {editingKey === `member:${m.uid}` ? (
                            <div className="flex items-center gap-1.5">
                              <Input
                                type="text"
                                autoFocus
                                maxLength={100}
                                value={editingName}
                                disabled={savingName}
                                onChange={(e) => setEditingName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void saveMemberName(m);
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    cancelEditName();
                                  }
                                }}
                                aria-label="ახალი სახელი"
                                className="h-8 max-w-[220px] text-sm bg-card"
                              />
                              <Button
                                type="button"
                                size="icon"
                                disabled={savingName || !editingName.trim()}
                                onClick={() => void saveMemberName(m)}
                                title="შენახვა"
                                className="size-8 shrink-0"
                              >
                                <Check className="size-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={savingName}
                                onClick={cancelEditName}
                                title="გაუქმება"
                                className="size-8 shrink-0"
                              >
                                <X className="size-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <div className="text-sm font-medium text-foreground flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{m.displayName}</span>
                              {isSelf && (
                                <span className="text-xs text-muted-foreground font-normal shrink-0">
                                  (თქვენ)
                                </span>
                              )}
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => startEditName(`member:${m.uid}`, m.displayName)}
                                title="სახელის შეცვლა"
                                className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
                              >
                                <Pencil className="size-3" />
                              </Button>
                            </div>
                          )}
                          <div className="text-xs text-muted-foreground truncate">
                            {emailStr
                              ? `${emailStr} · ${ROLE_META[m.role]?.label}`
                              : ROLE_META[m.role]?.label}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Select
                          value={m.role}
                          items={{
                            admin: ROLE_META.admin.label,
                            operator: ROLE_META.operator.label,
                            accountant: ROLE_META.accountant.label,
                          }}
                          disabled={isSelf}
                          onValueChange={(v) => {
                            if (v) void onUpdateMemberRole(m, v as RoleId);
                          }}
                        >
                          <SelectTrigger className="h-8 w-36 bg-card text-xs">
                            <SelectValue>
                              {(val) => ROLE_META[val as RoleId]?.label || ROLE_META[m.role]?.label}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="admin">ადმინი</SelectItem>
                            <SelectItem value="operator">CNC ოპერატორი</SelectItem>
                            <SelectItem value="accountant">ბუღალტერი</SelectItem>
                          </SelectContent>
                        </Select>
                        {!isSelf && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setMemberToRemove(m)}
                            title="წვდომის გაუქმება"
                            className="size-8 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Pending Invites */}
            {invites.length > 0 && (
              <>
                <Separator />
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-foreground">
                    მოლოდინში მყოფი მოწვევები ({invites.length})
                  </h3>
                  <div className="divide-y divide-border rounded-lg border border-border overflow-hidden">
                    {invites.map((inv) => (
                      <div
                        key={inv.id}
                        className="px-3.5 py-2.5 bg-card flex flex-wrap items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          {editingKey === `invite:${inv.id}` ? (
                            <div className="flex items-center gap-1.5">
                              <Input
                                type="text"
                                autoFocus
                                maxLength={100}
                                value={editingName}
                                disabled={savingName}
                                onChange={(e) => setEditingName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void saveInviteName(inv);
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    cancelEditName();
                                  }
                                }}
                                aria-label="ახალი სახელი"
                                className="h-8 max-w-[220px] text-sm bg-card"
                              />
                              <Button
                                type="button"
                                size="icon"
                                disabled={savingName || !editingName.trim()}
                                onClick={() => void saveInviteName(inv)}
                                title="შენახვა"
                                className="size-8 shrink-0"
                              >
                                <Check className="size-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={savingName}
                                onClick={cancelEditName}
                                title="გაუქმება"
                                className="size-8 shrink-0"
                              >
                                <X className="size-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <div className="text-sm font-medium text-foreground flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{inv.displayName}</span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => startEditName(`invite:${inv.id}`, inv.displayName)}
                                title="სახელის შეცვლა"
                                className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
                              >
                                <Pencil className="size-3" />
                              </Button>
                            </div>
                          )}
                          <div className="text-xs text-muted-foreground truncate">
                            {inv.email} · {ROLE_META[inv.role]?.label}
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => void onDeleteInvite(inv)}
                          title="მოწვევის გაუქმება"
                          className="size-8 text-muted-foreground hover:text-destructive shrink-0"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!memberToRemove}
        onOpenChange={(next) => {
          if (!next) setMemberToRemove(null);
        }}
      >
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">წვდომის გაუქმება</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              დარწმუნებული ხართ, რომ გსურთ გაუუქმოთ წვდომა თანამშრომელს{' '}
              <strong className="text-foreground">{memberToRemove?.displayName}</strong>?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 gap-2">
            <AlertDialogCancel className="h-9 px-4 text-sm">გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (memberToRemove) void onRemoveMember(memberToRemove);
                setMemberToRemove(null);
              }}
              className="h-9 px-4 text-sm font-medium"
            >
              წვდომის გაუქმება
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
