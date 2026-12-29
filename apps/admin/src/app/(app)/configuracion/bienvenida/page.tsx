'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type Brand, type BrandFont, type Welcome } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { BrandFontFaces, useBrand, useBrandFonts } from '@/components/brand/fonts';
import { IconButton } from '@/components/builder/ui';
import { useUndoable } from '@/components/builder/use-undoable';
import { useUnsavedChanges } from '@/components/unsaved-changes';
import { WelcomeBuilder, blockMissing, blockName } from '@/components/welcome-builder';
import { Loader } from '@/components/ui/gorilla-loader';
import { PageHeader } from '@/components/ui/page-header';
import { toast } from '@/components/ui/toast';

/** «Bienvenida»: the first screen of the app, for whoever hasn't signed in, built with blocks. */
export default function WelcomePage() {
  const saved = useQuery({ queryKey: ['welcome'], queryFn: () => api.welcome.get(), refetchOnWindowFocus: false });
  const brand = useBrand();
  const fonts = useBrandFonts();
  // The free trial can be named in the texts.
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api.subscriptions.plans() });
  if (saved.isError) return <p className="p-8 text-[13px] text-ink-3">{saved.error instanceof Error ? saved.error.message : es.app.error}</p>;
  if (!saved.data || !brand.data || plans.isPending) return <Loader className="flex-1" />;
  return (
    <>
      <BrandFontFaces fonts={fonts} />
      <Editor saved={saved.data} brand={brand.data} fonts={fonts} trialDays={plans.data?.trialDays ?? null} />
    </>
  );
}

function Editor({ saved, brand, fonts, trialDays }: { saved: Welcome; brand: Brand; fonts: BrandFont[]; trialDays: number | null }) {
  const qc = useQueryClient();
  const { state: w, setState: setW, reset, undo, redo, canUndo, canRedo } = useUndoable<Welcome>(() => saved);
  const [baseline, setBaseline] = useState(saved);
  const dirty = w !== baseline && JSON.stringify(w) !== JSON.stringify(baseline);

  const save = useMutation({
    mutationFn: (next: Welcome) => api.welcome.save(next),
    onSuccess: (next) => {
      qc.setQueryData(['welcome'], next);
      setBaseline(next);
      reset(next);
      toast('Bienvenida guardada');
    },
    onError: (e) => toast(e instanceof Error ? e.message : 'No se pudo guardar', 'error'),
  });
  const submit = () => {
    const blank = w.blocks.find(blockMissing);
    if (blank) return toast(`${blockName(blank)}: ${blockMissing(blank)}`, 'error');
    // A point left empty isn't kept.
    save.mutate({ ...w, blocks: w.blocks.map((b) => (b.type === 'list' ? { ...b, items: b.items.filter((x) => x.text.trim()) } : b)) });
  };
  const { pill } = useUnsavedChanges({ dirty, saving: save.isPending, onSave: submit, onDiscard: () => reset(baseline) });

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader
        title="Bienvenida"
        center={pill}
        actions={
          <>
            <IconButton label="Deshacer (⌘Z)" onClick={undo} disabled={!canUndo} path="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
            <IconButton label="Rehacer (⇧⌘Z)" onClick={redo} disabled={!canRedo} path="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
          </>
        }
      />
      <WelcomeBuilder w={w} brand={brand} fonts={fonts} onChange={setW} trialDays={trialDays} />
    </div>
  );
}
