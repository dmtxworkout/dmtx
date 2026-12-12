import type { BlockSection, CreateSavedBlockInput, PaginationQuery, SavedBlock, SavedBlockListItem, UpdateSavedBlockInput } from '@dmtx/schemas';
import { type Http, listQuery } from './http';
import type { Paginated } from './exercises';

/** Saved blocks («Bloques guardados»): blocks shared by many rutinas through a link. */
export function savedBlocksApi(http: Http) {
  return {
    list(query?: Partial<PaginationQuery> & { section?: BlockSection }): Promise<Paginated<SavedBlockListItem>> {
      const base = listQuery(query);
      return http.request(`/api/saved-blocks${base}${query?.section ? `${base ? '&' : '?'}section=${query.section}` : ''}`);
    },
    get(id: string): Promise<SavedBlock> {
      return http.request(`/api/saved-blocks/${id}`);
    },
    create(input: CreateSavedBlockInput): Promise<SavedBlock> {
      return http.request('/api/saved-blocks', { method: 'POST', body: JSON.stringify(input) });
    },
    /** Saving publishes a revision of the saved block; every rutina linking it sees the change. */
    update(id: string, input: UpdateSavedBlockInput): Promise<SavedBlock> {
      return http.request(`/api/saved-blocks/${id}`, { method: 'PATCH', body: JSON.stringify(input) });
    },
    /** Refused (409) while any rutina links it. */
    remove(id: string): Promise<void> {
      return http.request(`/api/saved-blocks/${id}`, { method: 'DELETE' });
    },
  };
}
