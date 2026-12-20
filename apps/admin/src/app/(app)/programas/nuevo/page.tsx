'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';

/** The default name tells new programs apart: «Programa 20/12/2026 19:05». */
const defaultName = () => `Programa ${new Date().toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '')}`;

/** «Nuevo programa»: a draft is created on the server and the builder opens on it. */
export default function NuevoProgramaPage() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    api.programs
      .create({ name: defaultName(), difficulty: 'intermediate', status: 'draft', workouts: [], variants: [{ variant: 'gym', days: [{ week: 0, isRestDay: false, workoutKey: null }] }] })
      .then((p) => router.replace(`/programas/${p.id}`))
      .catch(() => setFailed(true));
  }, [router]);
  return <div className="flex flex-1 items-center justify-center text-[13px] text-muted">{failed ? es.app.error : 'Creando el programa…'}</div>;
}
