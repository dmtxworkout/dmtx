import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from './api';
import { useRutinaInProgress } from './in-progress';

/** What Inicio shows. What is in progress has its own section, so the picks leave it out. */
export function useHome(enabled = true) {
  const inProgress = useRutinaInProgress();
  return useQuery({ queryKey: ['home', inProgress], queryFn: () => api.home(inProgress), enabled, placeholderData: keepPreviousData });
}
