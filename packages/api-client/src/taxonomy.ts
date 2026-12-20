import type {
  CreateEquipmentInput,
  CreateMuscleInput,
  CreateVariantInput,
  Equipment,
  Muscle,
  Taxonomy,
  UpdateEquipmentInput,
  UpdateMuscleInput,
  UpdateVariantInput,
  Variant,
} from '@dmtx/schemas';
import type { Http } from './http';

/** Muscles and equipment (with how many exercises use each) and variants (with how many rutinas carry each). */
export function taxonomyApi(http: Http) {
  const json = (body: unknown) => ({ body: JSON.stringify(body) });
  return {
    get(): Promise<Taxonomy> {
      return http.request('/api/taxonomy');
    },
    createMuscle(input: CreateMuscleInput): Promise<Muscle> {
      return http.request('/api/taxonomy/muscles', { method: 'POST', ...json(input) });
    },
    updateMuscle(id: string, input: UpdateMuscleInput): Promise<Muscle> {
      return http.request(`/api/taxonomy/muscles/${id}`, { method: 'PATCH', ...json(input) });
    },
    removeMuscle(id: string): Promise<void> {
      return http.request(`/api/taxonomy/muscles/${id}`, { method: 'DELETE' });
    },
    createEquipment(input: CreateEquipmentInput): Promise<Equipment> {
      return http.request('/api/taxonomy/equipment', { method: 'POST', ...json(input) });
    },
    updateEquipment(id: string, input: UpdateEquipmentInput): Promise<Equipment> {
      return http.request(`/api/taxonomy/equipment/${id}`, { method: 'PATCH', ...json(input) });
    },
    removeEquipment(id: string): Promise<void> {
      return http.request(`/api/taxonomy/equipment/${id}`, { method: 'DELETE' });
    },
    createVariant(input: CreateVariantInput): Promise<Variant> {
      return http.request('/api/taxonomy/variants', { method: 'POST', ...json(input) });
    },
    updateVariant(id: string, input: UpdateVariantInput): Promise<Variant> {
      return http.request(`/api/taxonomy/variants/${id}`, { method: 'PATCH', ...json(input) });
    },
    removeVariant(id: string): Promise<void> {
      return http.request(`/api/taxonomy/variants/${id}`, { method: 'DELETE' });
    },
  };
}
