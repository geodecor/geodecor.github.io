import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Trash2, Upload, X, ZoomIn } from 'lucide-react';
import {
  PHOTO_CATEGORY_LABELS,
  PhotoCategory,
  WorkshopPhoto,
  compressImageFile,
  deleteStoredPhoto,
  listStoredPhotos,
  saveStoredPhoto,
} from '../lib/photoStore';
import { MATERIAL_OPTIONS } from '../types/cnc';

const STARTER_PHOTOS: WorkshopPhoto[] = [
  {
    id: 'starter-fluted',
    title: 'ღარებიანი MDF კედლის პანელი',
    category: 'panel',
    material: 'MDF (უმი) · 18 მმ',
    description: 'ვერტიკალური ფრეზირებული პანელის ნიმუში.',
    dataUrl: '/cnc-test-assets/cnc_mdf_fluted_panel_1798222413516.jpg',
    createdAtMs: 1,
    isStarter: true,
  },
  {
    id: 'starter-cabinet',
    title: 'სამზარეულოს ფასადი (Shaker)',
    category: 'door',
    material: 'MDF (უმი) · 18 მმ',
    description: 'ჩაღრმავებული ჩარჩო და სუფთა კანტი.',
    dataUrl: '/cnc-test-assets/cnc_cabinet_front_1798222414975.jpg',
    createdAtMs: 2,
    isStarter: true,
  },
  {
    id: 'starter-lattice',
    title: 'დეკორატიული ტიხარი / ცხაური',
    category: 'lattice',
    material: 'ფანერა (არყის) · 12 მმ',
    description: 'გამჭოლი გეომეტრიული ჭრა.',
    dataUrl: '/cnc-test-assets/cnc_lattice_screen_1798222415968.jpg',
    createdAtMs: 3,
    isStarter: true,
  },
  {
    id: 'starter-oak',
    title: 'მუხის რელიეფური გრავირება',
    category: 'engraving',
    material: 'მყარი ხე (მუხა) · 25 მმ',
    description: 'ზედაპირული გეომეტრიული გრავირება.',
    dataUrl: '/cnc-test-assets/cnc_oak_engraving_1798222413724.jpg',
    createdAtMs: 4,
    isStarter: true,
  },
];

const CATEGORIES: ('all' | PhotoCategory)[] = [
  'all',
  'panel',
  'door',
  'lattice',
  'engraving',
  'other',
];

export const PhotosView: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [photos, setPhotos] = useState<WorkshopPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState<'all' | PhotoCategory>('all');
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<WorkshopPhoto | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Upload form state
  const [pendingDataUrl, setPendingDataUrl] = useState<string>('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<PhotoCategory>('panel');
  const [material, setMaterial] = useState<string>('MDF (უმი) · 18 მმ');
  const [description, setDescription] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [failedImgs, setFailedImgs] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    listStoredPhotos()
      .then((stored) => {
        if (active) {
          setPhotos(stored);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const allPhotos = useMemo(() => [...photos, ...STARTER_PHOTOS], [photos]);

  const filteredPhotos = useMemo(
    () =>
      activeCategory === 'all'
        ? allPhotos
        : allPhotos.filter((p) => p.category === activeCategory),
    [allPhotos, activeCategory],
  );

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('გთხოვთ, აირჩიოთ ფოტო ფაილი (JPG, PNG, WebP).');
      return;
    }
    setUploadError(null);
    setUploading(true);
    try {
      const compressed = await compressImageFile(file);
      setPendingDataUrl(compressed);
      if (!title) {
        const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
        setTitle(cleanName);
      }
      setShowUploadModal(true);
    } catch {
      setUploadError('ფოტოს წაკითხვა ვერ მოხერხდა.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSavePhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingDataUrl || title.trim().length < 2) {
      setUploadError('გთხოვთ, შეიყვანოთ ნამუშევრის დასახელება.');
      return;
    }
    setUploading(true);
    setUploadError(null);
    const nextPhoto: WorkshopPhoto = {
      id: `pho_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim().slice(0, 120),
      category,
      material: material.trim().slice(0, 80),
      description: description.trim().slice(0, 400),
      dataUrl: pendingDataUrl,
      createdAtMs: Date.now(),
    };
    try {
      await saveStoredPhoto(nextPhoto);
      setPhotos((prev) => [nextPhoto, ...prev]);
      setShowUploadModal(false);
      setPendingDataUrl('');
      setTitle('');
      setDescription('');
    } catch {
      setUploadError('ფოტოს შენახვა ვერ მოხერხდა.');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteStoredPhoto(id);
      setPhotos((prev) => prev.filter((p) => p.id !== id));
      setConfirmDeleteId(null);
      if (previewPhoto?.id === id) setPreviewPhoto(null);
    } catch {
      // Ignore error
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            ნამუშევრების ფოტოები
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            ატვირთეთ რეალური ფოტოები დამკვეთისთვის საჩვენებლად — ინახება ამ მოწყობილობაზე.
          </p>
        </div>

        <div className="shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFilePick}
            className="sr-only"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 h-9 px-4 text-xs font-semibold text-primary-foreground bg-primary hover:opacity-90 disabled:opacity-60 rounded-md transition-opacity whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            {uploading ? 'იტვირთება...' : 'ფოტოს ატვირთვა'}
          </button>
        </div>
      </div>

      {/* Category Filter */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1">
        {CATEGORIES.map((cat) => {
          const active = activeCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted'
              }`}
            >
              {cat === 'all' ? `ყველა (${allPhotos.length})` : PHOTO_CATEGORY_LABELS[cat]}
            </button>
          );
        })}
      </div>

      {/* Photo Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="bg-card border border-border rounded-xl overflow-hidden animate-pulse">
              <div className="aspect-[4/3] bg-muted" />
              <div className="p-4 space-y-2">
                <div className="h-4 w-2/3 bg-muted rounded" />
                <div className="h-3 w-1/2 bg-muted/60 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredPhotos.length === 0 ? (
        <div className="bg-card border border-dashed border-border rounded-xl p-12 text-center">
          <ImagePlus className="w-8 h-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-sm font-medium text-foreground mb-1">
            ამ კატეგორიაში ფოტო ჯერ არ არის
          </p>
          <p className="text-xs text-muted-foreground mb-5">
            ატვირთეთ თქვენი შესრულებული ნამუშევრის რეალური ფოტო.
          </p>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-primary-foreground bg-primary hover:opacity-90 rounded-md cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            ფოტოს ატვირთვა
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredPhotos.map((photo) => {
            const broken = failedImgs[photo.id];
            return (
              <div
                key={photo.id}
                className="bg-card border border-border rounded-xl overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setPreviewPhoto(photo)}
                  className="group aspect-[4/3] bg-muted relative overflow-hidden text-left cursor-pointer"
                >
                  {broken ? (
                    <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground gap-2">
                      <ImagePlus className="w-7 h-7" />
                      <span className="text-xs">{photo.title}</span>
                    </div>
                  ) : (
                    <img
                      src={photo.dataUrl}
                      alt={photo.title}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImgs((prev) => ({ ...prev, [photo.id]: true }))
                      }
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  )}
                  <span className="absolute right-2.5 bottom-2.5 p-1.5 rounded bg-black/70 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                    <ZoomIn className="w-4 h-4" />
                  </span>
                </button>

                <div className="p-4 flex-1 flex flex-col">
                  <div className="text-[11px] text-muted-foreground mb-1">
                    {PHOTO_CATEGORY_LABELS[photo.category]}
                    {photo.material && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>{photo.material}</span>
                      </>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-foreground">{photo.title}</h3>
                  {photo.description && (
                    <p className="text-xs text-muted-foreground mt-1 leading-relaxed flex-1">
                      {photo.description}
                    </p>
                  )}

                  {!photo.isStarter && (
                    <div className="pt-3 mt-3 border-t border-border/60 flex justify-end">
                      {confirmDeleteId === photo.id ? (
                        <div className="flex items-center gap-2 text-xs">
                          <span style={{ color: 'var(--status-danger)' }}>წავშალოთ?</span>
                          <button
                            type="button"
                            onClick={() => handleDelete(photo.id)}
                            className="px-2 py-0.5 bg-destructive text-white rounded font-medium cursor-pointer"
                          >
                            დიახ
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-1.5 py-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            არა
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(photo.id)}
                          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          წაშლა
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Upload Details Modal */}
      {showUploadModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => setShowUploadModal(false)}
        >
          <form
            onSubmit={handleSavePhoto}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-card text-foreground border border-border rounded-xl overflow-hidden shadow-xl"
          >
            <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
              <h2 className="text-base font-semibold text-foreground">ფოტოს დამატება</h2>
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                className="p-1 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {pendingDataUrl && (
                <div className="aspect-[16/10] bg-muted rounded-md overflow-hidden border border-border">
                  <img
                    src={pendingDataUrl}
                    alt="ასატვირთი ფოტო"
                    className="w-full h-full object-contain"
                  />
                </div>
              )}

              {uploadError && (
                <p
                  className="text-xs border px-3 py-2 rounded-md"
                  style={{
                    backgroundColor: 'var(--status-danger-bg)',
                    borderColor: 'var(--status-danger-border)',
                    color: 'var(--status-danger)',
                  }}
                >
                  {uploadError}
                </p>
              )}

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  ნამუშევრის დასახელება *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="მაგ: ტალღოვანი MDF პანელი მისაღებისთვის"
                  className="w-full px-3 py-2 text-sm bg-background text-foreground placeholder:text-muted-foreground border border-input rounded-md focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">კატეგორია</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as PhotoCategory)}
                    className="w-full px-3 py-2 text-sm bg-background text-foreground border border-input rounded-md focus:outline-none focus:border-primary"
                  >
                    {(Object.keys(PHOTO_CATEGORY_LABELS) as PhotoCategory[]).map((k) => (
                      <option key={k} value={k} className="bg-popover text-popover-foreground">
                        {PHOTO_CATEGORY_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    მასალა / სისქე
                  </label>
                  <input
                    type="text"
                    list="cnc-material-suggestions"
                    value={material}
                    onChange={(e) => setMaterial(e.target.value)}
                    placeholder="MDF 18 მმ"
                    className="w-full px-3 py-2 text-sm bg-background text-foreground placeholder:text-muted-foreground border border-input rounded-md focus:outline-none focus:border-primary"
                  />
                  <datalist id="cnc-material-suggestions">
                    {MATERIAL_OPTIONS.slice(0, -1).map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  მოკლე აღწერა
                </label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="მაგ: ფრეზი R6, ბიჯი 40 მმ, შეღებილია მატ თეთრად..."
                  className="w-full px-3 py-2 text-sm bg-background text-foreground placeholder:text-muted-foreground border border-input rounded-md focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-border flex justify-end gap-2 bg-muted/40">
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                className="px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
              >
                გაუქმება
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="px-4 py-2 text-xs font-semibold text-primary-foreground bg-primary hover:opacity-90 disabled:opacity-50 rounded-md cursor-pointer"
              >
                {uploading ? 'ინახება...' : 'გალერეაში დამატება'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Fullscreen Lightbox */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="max-w-4xl w-full bg-card text-foreground border border-border rounded-xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3 border-b border-border flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">{previewPhoto.title}</h3>
                <p className="text-xs text-muted-foreground">
                  {PHOTO_CATEGORY_LABELS[previewPhoto.category]}
                  {previewPhoto.material ? ` · ${previewPhoto.material}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="p-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[75vh] overflow-hidden">
              <img
                src={previewPhoto.dataUrl}
                alt={previewPhoto.title}
                referrerPolicy="no-referrer"
                className="max-h-[75vh] w-auto object-contain"
              />
            </div>
            {previewPhoto.description && (
              <p className="px-5 py-3 text-xs text-muted-foreground border-t border-border">
                {previewPhoto.description}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
