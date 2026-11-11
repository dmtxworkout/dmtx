import type { CreateWorkoutLogInput, TrackActivityInput, UpdateProfileInput } from '@dmtx/schemas';
import { API_URL, getSessionCookie } from './auth';
import type { Browse, BrowseFilters, Home, Me, Profile, ProgramDetail, MyProgram,
  SkillDetail, WorkoutDetail, ContentCard, ContentKind } from './types';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    /** Seconds the server asks to wait before trying again (Retry-After). */
    public retryAfter?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Authenticated fetch against the DMTX API. Attaches the Better Auth cookie. */
async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const cookie = getSessionCookie();
  const res = await fetch(`${API_URL}/api${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
      ...init?.headers,
    },
  });
  if (!res.ok) {
    let message = `Error ${res.status}`;
    let code: string | undefined;
    try {
      const body = (await res.json()) as { error?: string; code?: string };
      if (body.error) message = body.error;
      code = body.code;
    } catch {
      // non-JSON error body
    }
    const retryAfter = Number(res.headers.get('Retry-After')) || undefined;
    throw new ApiError(res.status, message, code, retryAfter);
  }
  return res.json() as Promise<T>;
}

export const api = {
  me: () => req<Me>('/app/me'),
  sendEmailCode: () => req<{ sent: true; resendIn: number }>('/app/me/email-code', { method: 'POST' }),
  updateProfile: (input: UpdateProfileInput) =>
    req<Profile>('/app/me/profile', { method: 'PATCH', body: JSON.stringify(input) }),
  home: () => req<Home>('/app/home'),
  filters: () => req<BrowseFilters>('/app/filters'),
  browse: (opts?: {
    q?: string;
    /** The kinds to show; none is all. */
    types?: string[];
    zones?: string[];
    muscles?: string[];
    fullBody?: boolean;
    equipment?: string;
    video?: boolean;
    guided?: boolean;
    /** Levels (beginner, intermediate, advanced); none is any. */
    levels?: string[];
  }) => {
    const p = new URLSearchParams();
    if (opts?.q) p.set('q', opts.q);
    if (opts?.types?.length) p.set('type', opts.types.join(','));
    if (opts?.zones?.length) p.set('zones', opts.zones.join(','));
    if (opts?.muscles?.length) p.set('muscles', opts.muscles.join(','));
    if (opts?.fullBody) p.set('fullBody', '1');
    if (opts?.equipment) p.set('equipment', opts.equipment);
    if (opts?.video) p.set('video', '1');
    if (opts?.guided) p.set('guided', '1');
    if (opts?.levels?.length) p.set('levels', opts.levels.join(','));
    const qs = p.toString();
    return req<Browse>(`/app/browse${qs ? `?${qs}` : ''}`);
  },
  workout: (id: string) => req<WorkoutDetail>(`/app/workouts/${id}`),
  program: (id: string) => req<ProgramDetail>(`/app/programs/${id}`),
  startProgram: (id: string, body: { startDate: string; startPosition: number }) =>
    req<{ ok: true }>(`/app/programs/${id}/start`, { method: 'POST', body: JSON.stringify(body) }),
  leaveProgram: (id: string) => req<{ ok: true }>(`/app/programs/${id}/leave`, { method: 'POST' }),
  myProgram: () => req<{ program: MyProgram | null }>('/app/my-program'),
  skill: (id: string) => req<SkillDetail>(`/app/skills/${id}`),
  likes: () => req<{ items: ContentCard[] }>('/app/likes'),
  setLiked: (kind: ContentKind, id: string, liked: boolean) =>
    req<{ liked: boolean }>(`/app/likes/${kind}/${id}`, { method: liked ? 'PUT' : 'DELETE' }),
  track: (payload: TrackActivityInput) =>
    req<{ ok: true }>('/app/activity', { method: 'POST', body: JSON.stringify(payload) }),
  saveLog: (payload: CreateWorkoutLogInput) =>
    req<{ id: string }>('/app/logs', { method: 'POST', body: JSON.stringify(payload) }),
};
