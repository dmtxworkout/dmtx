import type { Welcome } from '@dmtx/schemas';
import type { Http } from './http';

/** The app's welcome screen: its blocks and the picture behind them. */
export function welcomeApi(http: Http) {
  return {
    get(): Promise<Welcome> {
      return http.request('/api/welcome');
    },
    save(welcome: Welcome): Promise<Welcome> {
      return http.request('/api/welcome', { method: 'PUT', body: JSON.stringify(welcome) });
    },
  };
}
