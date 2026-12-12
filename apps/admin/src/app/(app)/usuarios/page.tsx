'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatDateEs } from '@/lib/utils';
import { access } from '@/lib/user-access';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Loader } from '@/components/ui/gorilla-loader';
import { SearchField } from '@/components/ui/search-field';
import { ListBody, TableHead, TableLabels, rowClass } from '@/components/ui/data-table';

const COLS = 'grid-cols-[minmax(0,2fr)_90px_130px_minmax(0,1fr)_20px] items-center gap-3 px-4';

function ini(name: string): string {
  return (name || '?')
    .split(' ')
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export default function UsuariosPage() {
  const [search, setSearch] = useState('');
  const router = useRouter();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['admin-users', search],
    queryFn: () => api.subscriptions.users(search || undefined),
    placeholderData: keepPreviousData,
  });
  const users = data?.data ?? [];

  // The first load shows only the loader; searching keeps the previous rows meanwhile.
  if (isLoading) return <Loader className="flex-1" />;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageHeader title="Usuarios">
        <SearchField value={search} onChange={setSearch} placeholder="Buscar por nombre o correo" />
      </PageHeader>

      <ListBody>
        {isError ? (
          <div className="p-10 text-center text-sm text-accent-dark">Ocurrió un error.</div>
        ) : users.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted">No hay usuarios.</div>
        ) : (
          <div>
            <TableHead cols={COLS}>
              <TableLabels labels={['Usuario', 'Rol', 'Registrado', 'Acceso', '']} />
            </TableHead>
            {users.map((u) => {
              const a = access(u.subscription);
              return (
                <div
                  key={u.id}
                  onClick={() => router.push(`/usuarios/${u.id}`)}
                  className={rowClass(COLS)}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f0ece4] text-[11px] font-semibold text-[#6b6760]">
                      {ini(u.name)}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-ink">{u.name || '—'}</div>
                      <div className="truncate font-mono text-[11px] text-muted">{u.email}</div>
                    </div>
                  </div>
                  <span className="text-[13px] text-ink-2">{u.role === 'admin' ? 'Admin' : 'Usuario'}</span>
                  <span className="font-mono text-[12px] text-muted">{formatDateEs(u.createdAt)}</span>
                  <span className="flex min-w-0 items-center gap-2">
                    <Badge tone={a.tone}>{a.label}</Badge>
                    {a.ends ? (
                      <span className="truncate font-mono text-[11px] text-muted">
                        {a.tone === 'canceled' ? 'venció' : 'hasta'} {formatDateEs(a.ends)}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-right text-faint-2">›</span>
                </div>
              );
            })}
          </div>
        )}
      </ListBody>
    </div>
  );
}
