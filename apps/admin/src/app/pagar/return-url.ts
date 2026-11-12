const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';

/** Back to the app: the API redirects to the app's link, which closes the in-app browser. */
export const returnToApp = (status: string) =>
  `${API_URL}/api/auth/web-handoff/return?status=${encodeURIComponent(status)}`;
