import { createApiClient } from '@dmtx/api-client';

/** Where the API is (its public files too). */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';

export const api = createApiClient({ baseUrl: API_URL });
