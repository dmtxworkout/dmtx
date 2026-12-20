'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { VARIANT, VARIANT_LABEL, type Variant } from '@dmtx/schemas';

/** The name offered to a new program, so two of them tell apart: «Programa 20/12/2026 19:05». */
const defaultName = () => `Programa ${new Date().toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '')}`;

/**
 * «Nuevo programa»: the name, offered with the date and the time and free to
 * change, where it is for (Gym, Casa or both) and «Crear programa». The draft
 * is created on the server with those variants and no weeks yet (the admin
 * adds them), and the builder opens on its settings.
 */
export default function NuevoProgramaPage() {
  const router = useRouter();
  const [name, setName] = useState(defaultName);
  // The variants it starts with: one or both, none ticked until the admin chooses.
  const [chosen, setChosen] = useState<Set<Variant>>(new Set());
  const variants = VARIANT.filter((v) => chosen.has(v));
  const toggleVariant = (v: Variant) =>
    setChosen((s) => {
      const next = new Set(s);
      if (next.has(v)) next.delete(v);
      else next.add(v);
      return next;
    });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || !variants.length || busy) return;
    setBusy(true);
    setError(null);
    api.programs
      .create({ name: trimmed, difficulty: 'intermediate', status: 'draft', workouts: [], variants: variants.map((variant) => ({ variant, days: [] })) })
      .then((p) => router.replace(`/programas/${p.id}?nuevo`))
      .catch(() => {
        setError(es.app.error);
        setBusy(false);
      });
  };

  return (
    <div className="flex flex-1 items-start justify-center px-6 py-16">
      <Card className="w-full max-w-[440px]">
        <CardContent className="px-6 py-6">
          <form onSubmit={submit} className="flex flex-col gap-5">
            <div className="flex flex-col gap-1">
              <h1 className="text-[18px] font-bold tracking-tight text-ink">{es.programs.new}</h1>
              <p className="text-[13px] text-ink-3">Puedes cambiar el nombre cuando quieras desde los ajustes del programa.</p>
            </div>
            <div>
              <Label htmlFor="program-name">Nombre</Label>
              <Input id="program-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} autoFocus onFocus={(e) => e.target.select()} />
            </div>
            <div>
              <Label>Variantes</Label>
              <div className="flex gap-2">
                {VARIANT.map((v) => {
                  const on = chosen.has(v);
                  return (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleVariant(v)}
                      className={`flex h-10 flex-1 items-center gap-2.5 rounded-lg border px-3 text-[14px] transition-colors ${on ? 'border-ink bg-surface-2 font-semibold text-ink' : 'border-line-2 bg-surface text-ink-2 hover:border-ink-3'}`}
                    >
                      <span aria-hidden className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border text-[10px] leading-none ${on ? 'border-ink bg-ink text-white' : 'border-line-2 bg-surface'}`}>
                        {on ? '✓' : ''}
                      </span>
                      {VARIANT_LABEL[v]}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[12px] text-ink-3">{variants.length === 2 ? 'Dos versiones del programa, cada una con sus semanas. El miembro elige una al empezar.' : variants.length === 1 ? 'Podrás añadir la otra variante más adelante desde el constructor.' : 'Elige al menos una: el programa puede tener una versión para el gym, otra para casa, o las dos.'}</p>
            </div>
            {error && <p className="text-[13px] text-red-600">{error}</p>}
            <div className="flex items-center justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => router.push('/programas')} disabled={busy}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy || !name.trim() || !variants.length} className="bg-ink hover:bg-ink-2 disabled:opacity-40">
                {busy ? 'Creando…' : 'Crear programa'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
