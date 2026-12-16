'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';

/** «Nuevo programa»: a draft is created on the server and the builder opens on it. */
export default function NuevoProgramaPage() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    api.programs
      .create({ name: 'Nuevo programa', difficulty: 'intermediate', status: 'draft', workouts: [], variants: [{ variant: 'gym', days: [{ week: 0, isRestDay: false, workoutKey: null }] }] })
      .then((p) => router.replace(`/programas/${p.id}`))
      .catch(() => setFailed(true));
  }, [router]);
  return <div className="flex flex-1 items-center justify-center text-[13px] text-muted">{failed ? es.app.error : 'Creando el programa…'}</div>;
}
