import type { Brand, BrandFont, UploadBrandFont } from '@dmtx/schemas';
import type { Http } from './http';

/** The app's brand (colors, typefaces, buttons, logos) and the font files uploaded. */
export function brandApi(http: Http) {
  return {
    get(): Promise<Brand> {
      return http.request('/api/brand');
    },
    save(brand: Brand): Promise<Brand> {
      return http.request('/api/brand', { method: 'PUT', body: JSON.stringify(brand) });
    },
    fonts(): Promise<BrandFont[]> {
      return http.request('/api/brand/fonts');
    },
    /** One face; the same family, weight and style again replaces it. Answers with all of them. */
    uploadFont(face: UploadBrandFont): Promise<BrandFont[]> {
      return http.request('/api/brand/fonts', { method: 'POST', body: JSON.stringify(face) });
    },
    /** A whole typeface, or one of its faces. */
    deleteFont(family: string, id?: string): Promise<BrandFont[]> {
      return http.request(`/api/brand/fonts?${new URLSearchParams({ family, ...(id && { id }) })}`, { method: 'DELETE' });
    },
  };
}
