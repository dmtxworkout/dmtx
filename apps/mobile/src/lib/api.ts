import type { AppBrand, AppWelcome, CreateWorkoutLogInput, SetResultInput, SkillGoal, TrackActivityInput, UpdateProfileInput } from '@dmtx/schemas';
import { API_URL, getSessionCookie } from './auth';
import type {
  Browse,
  BrowseFilters,
  Home,
  LevelUnlocked,
  SkillCompleted,
  Me,
  MovePreview,
  Profile,
  ProgramDetail,
  MyProgram,
  SessionLog,
  SkillDetail,
  WorkoutDetail,
  ContentCard,
  ContentKind,
} from './types';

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
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/** For what the app opens with: a slow connection doesn't hold it for long. */
function soon<T>(path: string, ms: number): Promise<T> {
  const wait = new AbortController();
  const timer = setTimeout(() => wait.abort(), ms);
  return req<T>(path, { signal: wait.signal }).finally(() => clearTimeout(timer));
}

export const api = {
  welcome: () => soon<AppWelcome>('/app/welcome', 6000),
  brand: () => soon<AppBrand>('/app/brand', 4000),
  me: () => req<Me>('/app/me'),
  sendEmailCode: () =>
    req<{ sent: true; resendIn: number }>('/app/me/email-code', { method: 'POST' }),
  updateProfile: (input: UpdateProfileInput) =>
    req<Profile>('/app/me/profile', { method: 'PATCH', body: JSON.stringify(input) }),
  /** `inProgress`: the rutina half-way right now, which the picks leave out. */
  home: (inProgress: string | null) => req<Home>(`/app/home${inProgress ? `?inProgress=${encodeURIComponent(inProgress)}` : ''}`),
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
    /** A variant's id (where or how it is done); none is anywhere. */
    variant?: string;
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
    if (opts?.variant) p.set('variant', opts.variant);
    const qs = p.toString();
    return req<Browse>(`/app/browse${qs ? `?${qs}` : ''}`);
  },
  /**
   * A rutina with one of its variants' blocks (the one asked for, else the first). `day`: opened from that program day,
   * so only its sessions count as done; `skill`: opened from a level of that skill, whose goals it brings.
   */
  workout: (id: string, variant?: string | null, day?: string | null, skill?: string | null) => {
    const qs = [variant ? `variant=${encodeURIComponent(variant)}` : '', day ? `day=${encodeURIComponent(day)}` : '', skill ? `skill=${encodeURIComponent(skill)}` : ''].filter(Boolean).join('&');
    return req<WorkoutDetail>(`/app/workouts/${id}${qs ? `?${qs}` : ''}`);
  },
  program: (id: string) => req<ProgramDetail>(`/app/programs/${id}`),
  startProgram: (id: string, body: { startDate: string; startPosition: number }) =>
    req<{ ok: true }>(`/app/programs/${id}/start`, { method: 'POST', body: JSON.stringify(body) }),
  leaveProgram: (id: string) => req<{ ok: true }>(`/app/programs/${id}/leave`, { method: 'POST' }),
  /** The programs the member follows, each on its revision. */
  myPrograms: () => req<{ programs: MyProgram[] }>('/app/my-programs'),
  /** What «Cambiarme» to a program's new version would do to this member. */
  programMovePreview: (id: string) => req<MovePreview>(`/app/programs/${id}/move-preview`),
  moveProgram: (id: string) => req<{ moved: number }>(`/app/programs/${id}/move`, { method: 'POST' }),
  skill: (id: string) => req<SkillDetail>(`/app/skills/${id}`),
  /** «Cambiarme» to a skill's new version: the levels unlocked are kept. */
  moveSkill: (id: string) => req<{ moved: number }>(`/app/skills/${id}/move`, { method: 'POST' }),
  likes: () => req<{ items: ContentCard[] }>('/app/likes'),
  setLiked: (kind: ContentKind, id: string, liked: boolean) =>
    req<{ liked: boolean }>(`/app/likes/${kind}/${id}`, { method: liked ? 'PUT' : 'DELETE' }),
  track: (payload: TrackActivityInput) =>
    req<{ ok: true }>('/app/activity', { method: 'POST', body: JSON.stringify(payload) }),
  saveLog: (payload: CreateWorkoutLogInput) =>
    req<{ id: string; unlocked: LevelUnlocked | null; completed?: SkillCompleted | null; goalsReached?: SkillGoal[] }>('/app/logs', { method: 'POST', body: JSON.stringify(payload) }),
  /** The member's latest sessions (any rutina), newest first, without their marks. */
  recentLogs: () => req<{ data: SessionLog[] }>('/app/logs'),
  /** The member's sessions of one rutina, newest first, with their marks. */
  workoutLogs: (workoutId: string) => req<{ data: SessionLog[] }>(`/app/logs?workoutId=${encodeURIComponent(workoutId)}`),
  /** Correct a session of one's own: when it happened, how long, the note; `results` replaces its marks. */
  updateLog: (
    id: string,
    body: {
      startedAt?: string | null;
      completedAt?: string | null;
      durationSeconds?: number | null;
      notes?: string | null;
      results?: SetResultInput[];
    },
  ) => req<{ id: string; unlocked: LevelUnlocked | null; completed?: SkillCompleted | null; goalsReached?: SkillGoal[] }>(`/app/logs/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteLog: (id: string) => req<void>(`/app/logs/${id}`, { method: 'DELETE' }),
};
