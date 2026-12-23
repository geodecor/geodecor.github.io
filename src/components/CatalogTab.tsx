import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Database, MoreHorizontal, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { CatalogCategory, CatalogItemDoc } from '../types';
import { CATALOG_CATEGORIES, clampNum, clampStr } from '../types';
import { formatGel } from '../utils/format';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface CatalogTabProps {
  catalog: CatalogItemDoc[];
  canEdit: boolean;
  onSaveItem: (
    data: { name: string; category: CatalogCategory; price: number },
    existing: CatalogItemDoc | null
  ) => Promise<void>;
  onDeleteItem: (item: CatalogItemDoc) => Promise<void>;
  onSeedCatalog: () => Promise<void>;
  seedingBusy: boolean;
}

export const CatalogTab: React.FC<CatalogTabProps> = ({
  catalog,
  canEdit,
  onSaveItem,
  onDeleteItem,
  onSeedCatalog,
  seedingBusy,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CatalogItemDoc | null>(null);
  const [itemToDelete, setItemToDelete] = useState<CatalogItemDoc | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<CatalogCategory>('MDF');
  const [price, setPrice] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return catalog.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.category.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [catalog, search, categoryFilter]);

  const openModal = (item: CatalogItemDoc | null = null) => {
    setEditing(item);
    setName(item ? item.name : '');
    setCategory(item ? item.category : 'MDF');
    setPrice(item ? String(item.price) : '');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const cleanName = clampStr(name, 200);
    if (!cleanName) return;
    const duplicate = catalog.some(
      (c) =>
        c.id !== editing?.id && c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      toast.warning('ასეთი დასახელების ფილა უკვე არსებობს კატალოგში');
      return;
    }
    setSaving(true);
    try {
      await onSaveItem(
        {
          name: cleanName,
          category,
          price: clampNum(Number(price), 0, 1000000),
        },
        editing
      );
      setModalOpen(false);
    } catch (err) {
      console.error('Catalog save failed:', err);
      toast.error('კატალოგში შენახვა ვერ მოხერხდა');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            ფასების კატალოგი
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            ფილების ფასები ავტომატურად გამოიყენება შეკვეთების დამატებისას.
          </p>
        </div>
        {canEdit && (
          <Button
            type="button"
            onClick={() => openModal(null)}
            className="h-9 px-4 text-sm font-medium gap-1.5"
          >
            <Plus className="size-4" />
            <span>ახალი ფილის დამატება</span>
          </Button>
        )}
      </div>

      {/* Search & Category */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ძიება ფილის დასახელებით ან ზომით..."
            className="h-9 pl-8.5 pr-3 text-sm bg-card"
          />
        </div>
        <Select
          value={categoryFilter}
          onValueChange={(v) => setCategoryFilter(v ?? 'all')}
        >
          <SelectTrigger className="h-9 w-full sm:w-52 bg-card text-sm">
            <SelectValue placeholder="ყველა კატეგორია" />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="all">ყველა კატეგორია</SelectItem>
            {CATALOG_CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {catalog.length === 0 ? (
        <Card className="p-10 text-center border border-border space-y-3">
          <p className="text-sm font-semibold text-foreground">ფასების კატალოგი ცარიელია</p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            დაამატეთ თქვენი ფილები ან ჩატვირთეთ 22 სტანდარტული MDF ფილის სია, რომ შეკვეთების
            დამატებისას ფასები ავტომატურად შეივსოს.
          </p>
          {canEdit && (
            <Button
              type="button"
              disabled={seedingBusy}
              onClick={() => void onSeedCatalog()}
              className="h-9 px-4 text-sm font-medium gap-1.5"
            >
              <Database className="size-4" />
              <span>სტანდარტული 22 MDF ფილის ჩატვირთვა</span>
            </Button>
          )}
        </Card>
      ) : (
        <Card className="overflow-hidden border border-border py-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50 border-b border-border">
                  <TableHead className="w-[56px] py-2.5 px-4 text-xs font-medium text-muted-foreground">
                    #
                  </TableHead>
                  <TableHead className="py-2.5 px-4 text-xs font-medium text-muted-foreground">
                    ფილა (სახელი / ზომა)
                  </TableHead>
                  <TableHead className="py-2.5 px-4 text-xs font-medium text-muted-foreground">
                    კატეგორია
                  </TableHead>
                  <TableHead className="py-2.5 px-4 text-right text-xs font-medium text-muted-foreground">
                    ერთეულის ფასი (₾)
                  </TableHead>
                  {canEdit && (
                    <TableHead className="w-[56px] py-2.5 px-3 text-right text-xs font-medium text-muted-foreground">
                      <span className="sr-only">მოქმედება</span>
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((item, idx) => (
                  <TableRow key={item.id} className="border-b border-border hover:bg-muted/35">
                    <TableCell className="py-2.5 px-4 text-xs text-muted-foreground tabular-nums">
                      {idx + 1}
                    </TableCell>
                    <TableCell className="py-2.5 px-4 text-sm font-medium text-foreground">
                      {item.name}
                    </TableCell>
                    <TableCell className="py-2.5 px-4 text-xs text-muted-foreground">
                      {item.category}
                    </TableCell>
                    <TableCell
                      className="py-2.5 px-4 text-right text-sm font-semibold tabular-nums"
                      style={{ color: 'var(--status-success)' }}
                    >
                      {formatGel(item.price)}
                    </TableCell>
                    {canEdit && (
                      <TableCell className="py-2.5 px-3 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-8 text-muted-foreground hover:text-foreground"
                                aria-label="მოქმედებები"
                              />
                            }
                          >
                            <MoreHorizontal className="size-4" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-40">
                            <DropdownMenuItem
                              onClick={() => openModal(item)}
                              className="cursor-pointer gap-2 text-xs font-medium"
                            >
                              <Pencil className="size-3.5" />
                              <span>რედაქტირება</span>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={() => setItemToDelete(item)}
                              className="cursor-pointer gap-2 text-xs font-medium"
                            >
                              <Trash2 className="size-3.5" />
                              <span>წაშლა</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}

      {/* Add / Edit Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-md p-0 gap-0">
          <DialogHeader className="px-6 pt-5 pb-4 border-b border-border">
            <DialogTitle className="text-base font-semibold">
              {editing ? 'ფილის ფასის რედაქტირება' : 'ახალი ფილის დამატება'}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit}>
            <div className="px-6 py-5 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="cat-name" className="text-xs font-medium text-muted-foreground">
                  დასახელება და ზომა *
                </Label>
                <Input
                  id="cat-name"
                  type="text"
                  required
                  maxLength={200}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="მაგ: 18მმ გოლი (2800x2100)"
                  className="h-9 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">კატეგორია</Label>
                <Select
                  value={category}
                  onValueChange={(v) => setCategory((v as CatalogCategory) || 'MDF')}
                >
                  <SelectTrigger className="h-9 w-full bg-card text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATALOG_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-price" className="text-xs font-medium text-muted-foreground">
                  ერთეულის ფასი (₾) *
                </Label>
                <Input
                  id="cat-price"
                  type="number"
                  step="0.01"
                  min={0}
                  required
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="0.00"
                  className="h-9 text-sm tabular-nums"
                />
              </div>
            </div>
            <DialogFooter className="mx-0 mb-0 px-6 py-3.5 border-t border-border bg-muted/40">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
                className="h-9 px-4 text-sm"
              >
                გაუქმება
              </Button>
              <Button type="submit" disabled={saving} className="h-9 px-5 text-sm font-medium">
                {saving ? 'ინახება...' : 'შენახვა'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Safe Delete Confirmation */}
      <AlertDialog
        open={!!itemToDelete}
        onOpenChange={(open) => {
          if (!open) setItemToDelete(null);
        }}
      >
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">ფილის წაშლა კატალოგიდან</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              დარწმუნებული ხართ, რომ გსურთ წაშალოთ{' '}
              <strong className="text-foreground">{itemToDelete?.name}</strong>?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 gap-2">
            <AlertDialogCancel className="h-9 px-4 text-sm">გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (itemToDelete) void onDeleteItem(itemToDelete);
                setItemToDelete(null);
              }}
              className="h-9 px-4 text-sm font-medium"
            >
              დიახ, წაშლა
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};
