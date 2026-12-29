import type {
  CreateWorkoutInput,
  PaginationQuery,
  UpdateWorkoutInput,
  Workout,
  WorkoutListItem,
  WorkoutStats,
} from '@dmtx/schemas';
import { type Http, listQuery } from './http';
import type { Paginated } from './exercises';

export function workoutsApi(http: Http) {
  return {
    /** `variant` is a tag's id («Gym»): only the rutinas with a variant carrying it. */
    list(query?: Partial<PaginationQuery> & { variant?: string; listed?: boolean; /** Only the published ones without a cover. */ missing?: 'cover' }): Promise<Paginated<WorkoutListItem>> {
      const extra: string[] = [];
      if (query?.variant) extra.push(`variant=${query.variant}`);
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
    /** «Desvincular»: the block takes a copy of the saved block's content and lets go of the link. */
    unlinkBlock(id: string, blockId: string): Promise<Workout> {
      return http.request(`/api/workouts/${id}/blocks/${blockId}/unlink`, { method: 'POST' });
    },
    /** «Guardar para reutilizar»: the block's content becomes a saved block, and the block links it. */
    saveBlock(id: string, blockId: string, name: string): Promise<Workout> {
      return http.request(`/api/workouts/${id}/blocks/${blockId}/save`, { method: 'POST', body: JSON.stringify({ name }) });
    },
  };
}
