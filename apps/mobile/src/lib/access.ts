import { useQuery } from '@tanstack/react-query';
import { api } from './api';

/**
 * Whether the member has an active subscription. Without one the app still
 * shows the catalog; what needs it (training, following a program) points to
 * the subscription screen. True until `/me` answers, so nothing flashes.
 */
export function useAccess(): boolean {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  return me.data?.entitlement.active ?? true;
}
