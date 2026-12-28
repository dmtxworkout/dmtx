'use client';

// «Tipografías subidas» of the brand: the files, by typeface. What each one is
// (family, weight, italic) is read from the file and can be corrected before
// it goes up. They are saved as they are uploaded, apart from the page's bar.
import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FONT_WEIGHTS, FONT_WEIGHT_LABEL, type BrandFont } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { readFontFile, toBase64 } from '@/lib/font-file';
import { fontCss } from '@/components/brand/fonts';
import { IconButton, inputClass } from '@/components/builder/ui';
import { Button } from '@/components/ui/button';
import { confirm } from '@/components/ui/confirm';
import { Dialog } from '@/components/ui/dialog';
import { Dropdown } from '@/components/ui/dropdown';
import { toast } from '@/components/ui/toast';

const TRASH = 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6';
const faceName = (f: { weight: number; italic: boolean }) => `${FONT_WEIGHT_LABEL[f.weight] ?? f.weight}${f.italic ? ' cursiva' : ''}`;

interface Item {
  file: File;
  family: string;
  weight: number;
  italic: boolean;
  variable: boolean;
  error?: string;
}

export function FontUploads({ fonts }: { fonts: BrandFont[] }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [over, setOver] = useState(false);
  const families = [...new Set(fonts.map((f) => f.family))];

  const read = async (files: File[]) => {
    if (!files.length) return;
    setItems(
      await Promise.all(
        files.map(async (file): Promise<Item> => {
          try {
            return { file, ...(await readFontFile(file)) };
          } catch (e) {
            return { file, family: '', weight: 400, italic: false, variable: false, error: e instanceof Error ? e.message : 'No se pudo leer' };
          }
        }),
      ),
    );
  };
  const good = items?.filter((i) => !i.error) ?? [];
  const set = (file: File, patch: Partial<Item>) => setItems((list) => list?.map((i) => (i.file === file ? { ...i, ...patch } : i)) ?? null);
  const upload = async () => {
    setSaving(true);
    try {
      for (const i of good) qc.setQueryData(['brand-fonts'], await api.brand.uploadFont({ family: i.family.trim(), weight: i.weight, italic: i.italic, fileName: i.file.name, data: await toBase64(i.file) }));
      toast(good.length === 1 ? 'Tipografía subida' : `${good.length} archivos subidos`);
      setItems(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo subir', 'error');
    } finally {
      setSaving(false);
    }
  };
  const remove = async (family: string, face?: BrandFont) => {
    const ok = await confirm({ title: 'Eliminar tipografía', message: face ? `Se elimina el archivo ${faceName(face)} de «${family}».` : `Se eliminan todos los archivos de «${family}».`, confirmLabel: 'Eliminar' });
    if (!ok) return;
    try {
      qc.setQueryData(['brand-fonts'], await api.brand.deleteFont(family, face?.id));
      toast('Tipografía eliminada');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo eliminar', 'error');
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {families.map((family) => (
        <div key={family} className="flex items-start gap-3 rounded-[12px] border border-line px-3 py-2.5">
          <span aria-hidden className="w-10 shrink-0 text-center text-[24px] leading-9 text-ink" style={fontCss(family, 700, fonts)}>
            Aa
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-ink">{family}</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {fonts
                .filter((f) => f.family === family)
                .map((f) => (
                  <span key={f.id} className="flex h-6 items-center gap-1 rounded-md bg-line-4 pl-2 pr-1 text-[12px] text-ink-2" title={f.fileName}>
                    {faceName(f)}
                    <button type="button" aria-label={`Eliminar ${faceName(f)}`} onClick={() => void remove(family, f)} className="flex h-4 w-4 items-center justify-center rounded text-ink-3 hover:bg-line-2 hover:text-ink">
                      ×
                    </button>
                  </span>
                ))}
            </div>
          </div>
          <IconButton size="sm" label={`Eliminar ${family}`} path={TRASH} onClick={() => void remove(family)} />
        </div>
      ))}
      <input
        ref={input}
        type="file"
        multiple
        accept=".ttf,.otf,.woff,.woff2"
        className="hidden"
        onChange={(e) => {
          void read([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void read([...e.dataTransfer.files]);
        }}
        className={cn('flex flex-col items-center gap-0.5 rounded-[12px] border border-dashed px-4 py-4 text-center', over ? 'border-accent bg-accent-tint/30' : 'border-faint-2 hover:border-ink-3')}
      >
        <span className="text-[13px] font-semibold text-ink">Subir tipografía</span>
        <span className="text-[12.5px] text-ink-3">Archivos TTF u OTF, uno por cada grosor. También puedes arrastrarlos aquí.</span>
      </button>

      <Dialog open={!!items} onClose={() => !saving && setItems(null)} title="Subir tipografía" className="max-w-2xl">
        <div className="flex max-h-[55vh] flex-col gap-3 overflow-y-auto px-5 pt-5">
          {items?.map((i) => (
            <div key={i.file.name} className="flex flex-col gap-2 rounded-[12px] border border-line p-3">
              <p className="truncate text-[12.5px] text-ink-3">{i.file.name}</p>
              {i.error ? (
                <p className="text-[13px] text-accent-dark">{i.error}</p>
              ) : (
                <>
                  <div className="grid grid-cols-[1fr_150px_110px] gap-2">
                    <input aria-label="Nombre de la tipografía" value={i.family} maxLength={60} onChange={(e) => set(i.file, { family: e.target.value })} className={inputClass} />
                    <Dropdown aria-label="Grosor" value={String(i.weight)} onChange={(w) => set(i.file, { weight: Number(w) })} options={FONT_WEIGHTS.map((w) => ({ value: String(w), label: FONT_WEIGHT_LABEL[w] }))} className="h-[38px]" />
                    <Dropdown aria-label="Estilo" value={i.italic ? 'italic' : 'normal'} onChange={(v) => set(i.file, { italic: v === 'italic' })} options={[{ value: 'normal', label: 'Recta' }, { value: 'italic', label: 'Cursiva' }]} className="h-[38px]" />
                  </div>
                  {i.variable && <p className="text-[12.5px] leading-relaxed text-ink-3">Es una fuente variable: la app solo mostrará un grosor. Para tener varios, sube un archivo por grosor (suelen venir en la carpeta static).</p>}
                  {fonts.some((f) => f.family === i.family.trim() && f.weight === i.weight && f.italic === i.italic) && <p className="text-[12.5px] text-ink-3">Reemplaza al que ya está subido.</p>}
                </>
              )}
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2 px-5 py-4">
          <Button variant="outline" onClick={() => setItems(null)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={() => void upload()} disabled={saving || !good.length || good.some((i) => !i.family.trim())}>
            {saving ? 'Subiendo…' : good.length > 1 ? `Subir ${good.length}` : 'Subir'}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
