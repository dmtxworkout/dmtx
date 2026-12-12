import type { DeleteRevisionInput, MovePreview, MoveResult, RevisionDetail, RevisionKind, RevisionList } from '@dmtx/schemas';
import type { Http } from './http';

/** The version history of a block, saved block, rutina, program or skill («Historial de versiones»). */
export function revisionsApi(http: Http) {
  const base = (kind: RevisionKind, ownerId: string) => `/api/revisions/${kind}/${ownerId}`;
  return {
    list(kind: RevisionKind, ownerId: string): Promise<RevisionList> {
      return http.request(base(kind, ownerId));
    },
    /** «Ver»: the revision with its snapshot, to render it as it was. */
    get(kind: RevisionKind, ownerId: string, revisionId: string): Promise<RevisionDetail> {
      return http.request(`${base(kind, ownerId)}/${revisionId}`);
    },
    /** «Restaurar»: publishes a new revision copying this one. */
    restore(kind: RevisionKind, ownerId: string, revisionId: string): Promise<RevisionList> {
      return http.request(`${base(kind, ownerId)}/${revisionId}/restore`, { method: 'POST' });
    },
    /** What moving the members on this revision to the live one would do (programs and skills). */
    movePreview(kind: 'program' | 'skill', ownerId: string, revisionId: string): Promise<MovePreview> {
      return http.request(`${base(kind, ownerId)}/${revisionId}/move-preview`);
    },
    move(kind: 'program' | 'skill', ownerId: string, revisionId: string): Promise<MoveResult> {
      return http.request(`${base(kind, ownerId)}/${revisionId}/move`, { method: 'POST' });
    },
    /** «Eliminar»: to the 30-day trash, confirmed by typing the revision's name. */
    remove(kind: RevisionKind, ownerId: string, revisionId: string, input: DeleteRevisionInput): Promise<RevisionList> {
      return http.request(`${base(kind, ownerId)}/${revisionId}`, { method: 'DELETE', body: JSON.stringify(input) });
    },
    /** «Recuperar»: out of the trash. */
    recover(kind: RevisionKind, ownerId: string, revisionId: string): Promise<RevisionList> {
      return http.request(`${base(kind, ownerId)}/${revisionId}/recover`, { method: 'POST' });
    },
  };
}
