import type {
  CreateProgramInput,
  MovePreview,
  PaginationQuery,
  Program,
  ProgramListItem,
  PublishPreviewInput,
  UpdateProgramInput,
} from '@dmtx/schemas';
import { type Http, listQuery } from './http';
import type { Paginated } from './exercises';

export function programsApi(http: Http) {
  return {
    list(query?: Partial<PaginationQuery> & { /** Only the published ones without a cover. */ missing?: 'cover' }): Promise<Paginated<ProgramListItem>> {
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
    /** What moving everyone to a version with these days would do, before publishing it. */
    publishPreview(id: string, input: PublishPreviewInput): Promise<MovePreview> {
      return http.request(`/api/programs/${id}/publish-preview`, { method: 'POST', body: JSON.stringify(input) });
    },
    remove(id: string): Promise<void> {
      return http.request(`/api/programs/${id}`, { method: 'DELETE' });
    },
  };
}
