import type { CreateDraftInput, Draft, DraftKind, DraftList, DraftRef, UpdateDraftInput } from '@dmtx/schemas';
import type { Http } from './http';

/** The versions in progress («borradores») of a program, rutina or skill: several at once, one open in the builder. */
export function draftsApi(http: Http) {
  const base = (kind: DraftKind, ownerId: string) => `/api/drafts/${kind}/${ownerId}`;
  return {
    list(kind: DraftKind, ownerId: string): Promise<DraftList> {
      return http.request(base(kind, ownerId));
    },
    /** «Guardar como versión nueva» / «Copiar»: a new one named «Versión N» unless a name is given. */
    create(kind: DraftKind, ownerId: string, input: CreateDraftInput): Promise<DraftRef> {
      return http.request(base(kind, ownerId), { method: 'POST', body: JSON.stringify(input) });
    },
    get(kind: DraftKind, ownerId: string, draftId: string): Promise<Draft> {
      return http.request(`${base(kind, ownerId)}/${draftId}`);
    },
    /** «Guardar» in the builder: the payload as the admin left it (or a new name). */
    update(kind: DraftKind, ownerId: string, draftId: string, input: UpdateDraftInput): Promise<DraftRef> {
      return http.request(`${base(kind, ownerId)}/${draftId}`, { method: 'PUT', body: JSON.stringify(input) });
    },
    remove(kind: DraftKind, ownerId: string, draftId: string): Promise<void> {
      return http.request(`${base(kind, ownerId)}/${draftId}`, { method: 'DELETE' });
    },
  };
}
