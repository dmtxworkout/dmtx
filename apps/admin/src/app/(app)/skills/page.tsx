'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Suspense, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { formatDateEs } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { Loader } from '@/components/ui/gorilla-loader';
import { SearchField } from '@/components/ui/search-field';
import { NoCoverFilter, useNoCover } from '@/components/ui/no-cover-filter';
import { ListBody, TableHead, TableLabels, rowClass } from '@/components/ui/data-table';

const COLS = 'grid-cols-[minmax(0,1fr)_90px_140px_120px_150px] items-center gap-3.5 px-4';

// useSearchParams needs a Suspense boundary above it for the build's static pass.
export default function SkillsPage() {
  return (
    <Suspense fallback={null}>
      <Skills />
    </Suspense>
  );
}

function Skills() {
  const noCover = useNoCover();
  const [search, setSearch] = useState('');
  const router = useRouter();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['skills', search, noCover],
    queryFn: () => api.skills.list({ search: search || undefined, pageSize: 60, missing: noCover ? 'cover' : undefined }),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];

  // The first load shows only the loader; searching keeps the previous rows meanwhile.
  if (isLoading) return <Loader className="flex-1" />;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader
        title={es.skills.title}
        actions={
          <Link href="/skills/nueva">
            <Button>{es.skills.new}</Button>
          </Link>
        }
      >
        <div className="flex items-center gap-2.5">
          <SearchField value={search} onChange={setSearch} placeholder="Buscar skill" />
          <NoCoverFilter />
        </div>
      </PageHeader>

      <ListBody>
        <div>
          <TableHead cols={COLS}>
            <TableLabels labels={['Nombre', 'Niveles', 'Dificultad', 'Estado', 'Actualizado']} right={[4]} />
          </TableHead>

          {isError ? (
            <div className="p-8 text-center text-sm text-accent-dark">{es.app.error}</div>
          ) : rows.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">{es.skills.empty}</div>
          ) : (
            rows.map((sk) => {
              return (
                <div key={sk.id} onClick={() => router.push(`/skills/${sk.id}`)} className={rowClass(COLS)}>
                  <div className="min-w-0 truncate text-sm font-semibold">{sk.name}</div>
                  <span className="text-[13px] text-ink-2">{sk.levelCount}</span>
                  <span className="text-[13px] text-ink-2">{sk.difficulty ? es.difficulty[sk.difficulty] : '—'}</span>
                  <span>
                    <Badge tone={sk.status}>{es.status[sk.status]}</Badge>
                  </span>
                  <span className="text-right font-mono text-[12px] text-muted">{formatDateEs(sk.updatedAt)}</span>
                </div>
              );
            })
          )}
        </div>
      </ListBody>
    </div>
  );
}
