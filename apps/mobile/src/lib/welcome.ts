// The welcome screen's blocks and picture, built in the portal. The last ones seen
// are kept on the phone, so the screen shows them at once the next time and
// brings what changed meanwhile.
import { useQuery } from '@tanstack/react-query';
import { DEFAULT_WELCOME, appWelcome, appWelcomeSchema, type AppWelcome } from '@dmtx/schemas';
import { api } from './api';
import { kept } from './kept';

const store = kept('welcome.json', appWelcomeSchema);

/** Null only the first time the app is opened, while they come; without a connection then, the screen it ships with. */
export function useWelcome(): AppWelcome | null {
  const q = useQuery({
    queryKey: ['welcome'],
    queryFn: async () => {
      const w = await api.welcome();
      store.write(w);
      return w;
    },
    initialData: store.read,
    initialDataUpdatedAt: 0,
    staleTime: 60_000,
    retry: false,
    networkMode: 'always',
  });
  if (q.data) return q.data;
  if (!q.isError) return null;
  return appWelcome(DEFAULT_WELCOME, () => null, null);
}
