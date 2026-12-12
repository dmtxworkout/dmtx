import type {
  CreateProgramInput,
  DuplicateProgramInput,
  PaginationQuery,
  Program,
  ProgramDraft,
  ProgramListItem,
  UpdateProgramInput,
} from '@dmtx/schemas';
import { type Http, listQuery } from './http';
import type { Paginated } from './exercises';

export function programsApi(http: Http) {
  return {
    list(query?: Partial<PaginationQuery>): Promise<Paginated<ProgramListItem>> {
      return http.request(`/api/programs${listQuery(query)}`);
    },
    get(id: string): Promise<Program> {
      return http.request(`/api/programs/${id}`);
    },
    create(input: CreateProgramInput): Promise<Program> {
      return http.request('/api/programs', { method: 'POST', body: JSON.stringify(input) });
    },
    update(id: string, input: UpdateProgramInput): Promise<Program> {
      return http.request(`/api/programs/${id}`, { method: 'PATCH', body: JSON.stringify(input) });
    },
    remove(id: string): Promise<void> {
      return http.request(`/api/programs/${id}`, { method: 'DELETE' });
    },
    /** «Duplicar como Casa»: a copy (a draft) with the other place, its days linking copies of the rutinas. */
    duplicate(id: string, input: DuplicateProgramInput): Promise<Program> {
      return http.request(`/api/programs/${id}/duplicate`, { method: 'POST', body: JSON.stringify(input) });
    },
    /** The editor's autosave: kept on the program, applied only by `update` (publishing). */
    saveDraft(id: string, draft: ProgramDraft): Promise<{ draftUpdatedAt: string }> {
      return http.request(`/api/programs/${id}/draft`, { method: 'PUT', body: JSON.stringify(draft) });
    },
    discardDraft(id: string): Promise<void> {
      return http.request(`/api/programs/${id}/draft`, { method: 'DELETE' });
    },
  };
}
