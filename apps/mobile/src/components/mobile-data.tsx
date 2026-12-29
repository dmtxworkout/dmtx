import { useState, type ReactNode } from 'react';
import { Bold, ConfirmDialog } from './confirm';
import { allowMobile, asksForMobile, formatBytes, leaveForWifi, SELF_OWNER, useUpdatesToAsk, type Download } from '../lib/downloads';
import { showToast } from './toast';

/**
 * Before a download the member asks for: on mobile data with its setting off,
 * whether to use it now or leave it for the Wi-Fi. `ask` goes ahead at once
 * otherwise. `go` gets whether it may use the mobile data.
 */
export function useMobileAsk(): { ask: (what: { name: string; bytes?: number | null }, go: (overMobile: boolean) => void) => void; dialog: ReactNode } {
  const [asking, setAsking] = useState<{ name: string; bytes?: number | null; go: (overMobile: boolean) => void } | null>(null);
  const [open, setOpen] = useState(false);
  return {
    ask: (what, go) => {
      if (!asksForMobile()) {
        showToast('Descargando…');
        go(false);
        return;
      }
      setAsking({ ...what, go });
      setOpen(true);
    },
    // It keeps its words while it fades out.
    dialog: asking ? (
      <ConfirmDialog
        visible={open}
        title="Estás usando datos móviles"
        message={
          <>
            ¿Descargar <Bold>{asking.name}</Bold>
            {asking.bytes ? ` (unos ${formatBytes(asking.bytes)})` : ''} ahora o esperar al Wi‑Fi?
          </>
        }
        stacked
        actions={[
          {
            label: 'Descargar ahora',
            style: 'primary',
            onPress: () => {
              showToast('Descargando…');
              asking.go(true);
            },
          },
          {
            label: 'Esperar al Wi‑Fi',
            style: 'cancel',
            onPress: () => {
              showToast('Se descargará con Wi‑Fi');
              asking.go(false);
            },
          },
        ]}
        onClose={() => setOpen(false)}
      />
    ) : null,
  };
}

/** What an update is called: the rutina, or the program or skill that gained one. */
const nameOf = (d: Download) => (d.added ? d.owners.find((o) => o.key !== SELF_OWNER.key)?.name : null) ?? d.name;

/** «A», «A y B», «A, B y 3 más», each in bold. */
function Names({ names }: { names: string[] }) {
  const shown = names.slice(0, 2);
  const more = names.length - shown.length;
  return (
    <>
      {shown.map((n, i) => (
        <Bold key={n}>{`${i ? (more ? ', ' : ' y ') : ''}${n}`}</Bold>
      ))}
      {more ? ` y ${more} más` : ''}
    </>
  );
}

/** The downloads have changes to bring and the phone is on mobile data: asked once, over the app's screens. */
export function UpdatesOnMobile() {
  const updates = useUpdatesToAsk();
  const ids = updates.map((d) => d.id);
  const names = [...new Set(updates.map(nameOf))];
  // It keeps its words while it fades out.
  const [last, setLast] = useState<string[]>([]);
  if (names.length && names.join() !== last.join()) setLast(names);
  const said = names.length ? names : last;
  return (
    <ConfirmDialog
      visible={ids.length > 0}
      title="Hay cambios en tus descargas"
      message={
        <>
          <Names names={said} /> {said.length === 1 ? 'tiene' : 'tienen'} contenido nuevo. ¿Actualizar ahora con datos móviles o esperar al Wi‑Fi?
        </>
      }
      stacked
      actions={[
        { label: 'Actualizar ahora', style: 'primary', stay: true, onPress: () => allowMobile(ids) },
        { label: 'Esperar al Wi‑Fi', style: 'cancel' },
      ]}
      onClose={() => leaveForWifi(ids)}
    />
  );
}
