import { z } from 'zod';
import { draftRefSchema } from '../common';
import { programDraftSchema, programWorkoutSchema } from './program';
import { skillDraftSchema } from './skill';
import { workoutDraftSchema } from './workout';

/**
 * Versions in progress («borradores»). A program, rutina or skill may have
 * several at once (like YouSendIt's flow versions), each a full publish
 * payload with a name; one is opened in the builder at a time, saved there
 * and published from there (publishing applies it and removes it: the
 * published version is then the revision it made). At most DRAFT_LIMIT each.
 */
export const DRAFT_LIMIT = 20;

export const DRAFT_KIND = ['program', 'workout', 'skill'] as const;
export const draftKindSchema = z.enum(DRAFT_KIND);
export type DraftKind = z.infer<typeof draftKindSchema>;

export const draftPayloadSchema = z.union([programDraftSchema, workoutDraftSchema, skillDraftSchema]);
export type DraftPayload = z.infer<typeof draftPayloadSchema>;

/** A draft with what it holds, and the rutinas it links or edits as they are today (none for a rutina's own). */
export const draftSchema = draftRefSchema.extend({ kind: draftKindSchema, payload: draftPayloadSchema, rutinas: z.array(programWorkoutSchema) });
export type Draft = z.infer<typeof draftSchema>;

// The request bodies carry the payload untouched (`z.unknown()`): a union of the three
// schemas would let the first one match a payload of another kind and strip its keys
// (a rutina's `blocks`, a skill's `levels`). The route parses it with the kind's own schema.
const draftName = z.string().trim().min(1).max(80).optional();
export const createDraftSchema = z.object({ name: draftName, payload: z.unknown() });
export type CreateDraftInput = { name?: string; payload: DraftPayload };
export const updateDraftSchema = z.object({ name: draftName, payload: z.unknown().optional() });
export type UpdateDraftInput = { name?: string; payload?: DraftPayload };

export const draftListSchema = z.object({ kind: draftKindSchema, drafts: z.array(draftRefSchema) });
export type DraftList = z.infer<typeof draftListSchema>;
