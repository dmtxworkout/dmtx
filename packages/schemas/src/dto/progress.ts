import { z } from 'zod';
import { measurementTypeSchema, trainingModeSchema, workoutFormatSchema } from '../enums';

/** One logged mark within a session (per exercise instance/round/set). */
export const setResultInputSchema = z.object({
  exerciseId: z.uuid(),
  exerciseName: z.string(),
  /** The block's line it is a mark of, when the app knows it. */
  blockItemId: z.uuid().nullish(),
  position: z.number().int().nonnegative().default(0),
  round: z.number().int().positive().nullish(),
  setNumber: z.number().int().positive().nullish(),
  measure: measurementTypeSchema.nullish(),
  reps: z.number().int().nonnegative().nullish(),
  seconds: z.number().int().nonnegative().nullish(),
  distanceMeters: z.number().int().nonnegative().nullish(),
  loadKg: z.number().nonnegative().nullish(),
});
export type SetResultInput = z.infer<typeof setResultInputSchema>;

/** A member opened a piece of content, or started training; searches are recorded by the API. */
export const trackActivitySchema = z.object({
  kind: z.enum(['view_workout', 'view_program', 'view_skill', 'start_workout']),
  contentId: z.uuid(),
  /** Of a start: the block, and the program's day it was started from. */
  blockName: z.string().max(200).nullish(),
  programDayId: z.uuid().nullish(),
});
export type TrackActivityInput = z.infer<typeof trackActivitySchema>;

/**
 * Payload the mobile player sends after a session: one session is one BLOCK
 * of a rutina. The revision ids are filled by the API from the current
 * revisions when the app does not know them.
 */
export const createWorkoutLogSchema = z.object({
  workoutId: z.uuid(),
  /** The variant of the rutina it was («Gym», «Casa»); filled from the block when the app does not send it. */
  workoutVariantId: z.uuid().nullish(),
  /** The block of the rutina this session is (null on a rutina left without any). */
  workoutBlockId: z.uuid().nullish(),
  workoutRevisionId: z.uuid().nullish(),
  blockRevisionId: z.uuid().nullish(),
  /** Trained from a program's day: that day is marked done (the same rutina may be on several days). */
  programDayId: z.uuid().nullish(),
  /** Trained from a skill's level: that skill advances (its rutina may also be used elsewhere). */
  skillId: z.uuid().nullish(),
  workoutName: z.string(),
  /** The block's name as it was («Fuerza»); null for an unnamed one. */
  blockName: z.string().nullish(),
  format: workoutFormatSchema.nullish(),
  /** Followed the video class or guided exercise by exercise. */
  mode: trainingModeSchema.nullish(),
  startedAt: z.iso.datetime().nullish(),
  completedAt: z.iso.datetime().nullish(),
  durationSeconds: z.number().int().nonnegative().nullish(),
  roundsCompleted: z.number().int().nonnegative().nullish(),
  totalVolume: z.number().nonnegative().nullish(),
  notes: z.string().nullish(),
  results: z.array(setResultInputSchema),
});
export type CreateWorkoutLogInput = z.infer<typeof createWorkoutLogSchema>;

/** Correct a session of one's own: when, how long, the note; `results` replaces its marks. */
export const updateWorkoutLogSchema = z.object({
  startedAt: z.iso.datetime().nullish(),
  completedAt: z.iso.datetime().nullish(),
  durationSeconds: z.number().int().nonnegative().nullish(),
  notes: z.string().nullish(),
  results: z.array(setResultInputSchema).optional(),
});
export type UpdateWorkoutLogInput = z.infer<typeof updateWorkoutLogSchema>;
