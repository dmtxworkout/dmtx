import type {
  CreateWorkoutInput,
  DuplicateWorkoutInput,
  PaginationQuery,
  Place,
  UpdateWorkoutInput,
  Workout,
  WorkoutDraftInput,
  WorkoutListItem,
  WorkoutStats,
} from '@dmtx/schemas';
import { type Http, listQuery } from './http';
import type { Paginated } from './exercises';

export function workoutsApi(http: Http) {
  return {
    list(query?: Partial<PaginationQuery> & { place?: Place; listed?: boolean }): Promise<Paginated<WorkoutListItem>> {
      const extra: string[] = [];
      if (query?.place) extra.push(`place=${query.place}`);
      if (query?.listed !== undefined) extra.push(`listed=${query.listed}`);
      const base = listQuery(query);
      return http.request(`/api/workouts${base}${extra.length ? `${base ? '&' : '?'}${extra.join('&')}` : ''}`);
    },
    get(id: string): Promise<Workout> {
      return http.request(`/api/workouts/${id}`);
    },
    create(input: CreateWorkoutInput): Promise<Workout> {
      return http.request('/api/workouts', { method: 'POST', body: JSON.stringify(input) });
    },
    update(id: string, input: UpdateWorkoutInput): Promise<Workout> {
      return http.request(`/api/workouts/${id}`, { method: 'PATCH', body: JSON.stringify(input) });
    },
    remove(id: string): Promise<void> {
      return http.request(`/api/workouts/${id}`, { method: 'DELETE' });
    },
    /** How it has been trained: by everyone, or from one program day. */
    stats(id: string, query?: { programDayId?: string }): Promise<WorkoutStats> {
      return http.request(`/api/workouts/${id}/stats${query?.programDayId ? `?programDayId=${query.programDayId}` : ''}`);
    },
    /** The builder's autosave: kept aside until «Guardar». */
    saveDraft(id: string, draft: WorkoutDraftInput): Promise<{ draftUpdatedAt: string }> {
      return http.request(`/api/workouts/${id}/draft`, { method: 'PUT', body: JSON.stringify(draft) });
    },
    discardDraft(id: string): Promise<void> {
      return http.request(`/api/workouts/${id}/draft`, { method: 'DELETE' });
    },
    /** «Duplicar como Casa»: a copy with the other place, the same saved blocks, copies of its own blocks. */
    duplicate(id: string, input: DuplicateWorkoutInput): Promise<Workout> {
      return http.request(`/api/workouts/${id}/duplicate`, { method: 'POST', body: JSON.stringify(input) });
    },
    /** «Desvincular»: the block takes a copy of the saved block's content and lets go of the link. */
    unlinkBlock(id: string, blockId: string): Promise<Workout> {
      return http.request(`/api/workouts/${id}/blocks/${blockId}/unlink`, { method: 'POST' });
    },
    /** «Guardar como bloque guardado»: the block's content becomes a saved block, and the block links it. */
    saveBlock(id: string, blockId: string, name: string): Promise<Workout> {
      return http.request(`/api/workouts/${id}/blocks/${blockId}/save`, { method: 'POST', body: JSON.stringify({ name }) });
    },
  };
}
