import { z } from 'zod';

/**
 * Canonical enum values for the whole platform. Values are English/code
 * identifiers; Spanish display labels live in the admin i18n dictionary.
 *
 * Each enum is exported both as a `const` tuple (so `@dmtx/db` can build the
 * matching Postgres `pgEnum`) and as a Zod schema + inferred type.
 */

const enumOf = <const T extends readonly [string, ...string[]]>(values: T) => z.enum(values);

// --- Content lifecycle -------------------------------------------------------
export const CONTENT_STATUS = ['draft', 'published', 'archived'] as const;
export const contentStatusSchema = enumOf(CONTENT_STATUS);
export type ContentStatus = z.infer<typeof contentStatusSchema>;

export const DIFFICULTY = ['beginner', 'intermediate', 'advanced'] as const;
export const difficultySchema = enumOf(DIFFICULTY);
export type Difficulty = z.infer<typeof difficultySchema>;

// --- Muscles -----------------------------------------------------------------
// The body zones the app browses by; each muscle belongs to one. Fixed: the
// app's chips and rows are built from them. Spanish names in the i18n.
export const MUSCLE_ZONE = ['chest', 'back', 'shoulders', 'arms', 'core', 'legs'] as const;
export const muscleZoneSchema = enumOf(MUSCLE_ZONE);
export type MuscleZone = z.infer<typeof muscleZoneSchema>;

/** Spanish names of the zones (shared by the admin and the app). */
export const MUSCLE_ZONE_LABEL: Record<MuscleZone, string> = {
  chest: 'Pecho',
  back: 'Espalda',
  shoulders: 'Hombros',
  arms: 'Brazos',
  core: 'Core',
  legs: 'Piernas',
};

/** The parts of the drawn body a muscle can light up. */
export const BODY_PART = [
  'chest',
  'deltoids',
  'biceps',
  'triceps',
  'forearm',
  'abs',
  'obliques',
  'trapezius',
  'upper-back',
  'lower-back',
  'gluteal',
  'quadriceps',
  'adductors',
  'hamstring',
  'calves',
  'tibialis',
  'neck-front',
  'neck-back',
  'hands',
  'feet',
] as const;
export const bodyPartSchema = enumOf(BODY_PART);
export type BodyPart = z.infer<typeof bodyPartSchema>;

export const BODY_PART_LABEL: Record<BodyPart, string> = {
  chest: 'Pecho',
  deltoids: 'Hombros',
  biceps: 'Bíceps',
  triceps: 'Tríceps',
  forearm: 'Antebrazo',
  abs: 'Abdomen',
  obliques: 'Oblicuos',
  trapezius: 'Trapecio',
  'upper-back': 'Espalda alta',
  'lower-back': 'Espalda baja',
  gluteal: 'Glúteos',
  quadriceps: 'Cuádriceps',
  adductors: 'Aductores',
  hamstring: 'Femorales',
  calves: 'Pantorrillas',
  tibialis: 'Tibial',
  'neck-front': 'Cuello frontal',
  'neck-back': 'Cuello posterior',
  hands: 'Manos',
  feet: 'Pies',
};

/** The zone a part of the drawn body belongs to: clicking it opens that zone. */
export const BODY_PART_ZONE: Record<BodyPart, MuscleZone> = {
  chest: 'chest',
  deltoids: 'shoulders',
  biceps: 'arms',
  triceps: 'arms',
  forearm: 'arms',
  abs: 'core',
  obliques: 'core',
  trapezius: 'back',
  'upper-back': 'back',
  'lower-back': 'back',
  gluteal: 'legs',
  quadriceps: 'legs',
  adductors: 'legs',
  hamstring: 'legs',
  calves: 'legs',
  tibialis: 'legs',
  'neck-front': 'shoulders',
  'neck-back': 'shoulders',
  hands: 'arms',
  feet: 'legs',
};

/** Other names people search a zone by; the app only ever shows the label. */
export const MUSCLE_ZONE_ALIASES: Record<MuscleZone, string[]> = {
  chest: ['pectorales', 'tren superior'],
  back: ['tren superior'],
  shoulders: ['deltoides', 'tren superior'],
  arms: ['tren superior'],
  core: ['abdomen', 'abdominales', 'zona abdominal', 'zona media', 'abs'],
  legs: ['muslos', 'tren inferior'],
};

/** How much a rutina works a muscle: most of its exercises (primary) or a few (secondary). */
export const MUSCLE_ROLE = ['primary', 'secondary'] as const;
export const muscleRoleSchema = enumOf(MUSCLE_ROLE);
export type MuscleRole = z.infer<typeof muscleRoleSchema>;

// --- Exercises ---------------------------------------------------------------
export const MEASUREMENT_TYPE = ['reps', 'time', 'distance'] as const;
export const measurementTypeSchema = enumOf(MEASUREMENT_TYPE);
export type MeasurementType = z.infer<typeof measurementTypeSchema>;


// --- Workouts (rutinas) ------------------------------------------------------
// How a user did a rutina: following the video class, or guided exercise by
// exercise. Recorded on each workout log (preferences, recommendations).
export const TRAINING_MODE = ['class', 'guided'] as const;
export const trainingModeSchema = enumOf(TRAINING_MODE);
export type TrainingMode = z.infer<typeof trainingModeSchema>;

export const WORKOUT_FORMAT = [
  'amrap',
  'emom',
  'tabata',
  'strength',
  'chipper',
  'for_time',
  'circuit',
] as const;
export const workoutFormatSchema = enumOf(WORKOUT_FORMAT);
export type WorkoutFormat = z.infer<typeof workoutFormatSchema>;

export const BLOCK_TYPE = ['single', 'superset', 'circuit', 'emom', 'tabata'] as const;
export const blockTypeSchema = enumOf(BLOCK_TYPE);
export type BlockType = z.infer<typeof blockTypeSchema>;

// An item is an exercise or a rest; a block is a group of items or a rest.
export const ITEM_KIND = ['exercise', 'rest'] as const;
export const itemKindSchema = enumOf(ITEM_KIND);
export type ItemKind = z.infer<typeof itemKindSchema>;

// A block is a group of items, a rest, or a PART: a format (AMRAP/EMOM/…) holding
// the blocks under it.
export const BLOCK_KIND = ['group', 'rest', 'part'] as const;
export const blockKindSchema = enumOf(BLOCK_KIND);
export type BlockKind = z.infer<typeof blockKindSchema>;

// Which part of the day a BLOCK («Bloque») is: the warm-up and the stretch are
// optional and skippable in the app, and don't count toward results/progress.
export const BLOCK_SECTION = ['warmup', 'main', 'cooldown'] as const;
export const blockSectionSchema = enumOf(BLOCK_SECTION);
export type BlockSection = z.infer<typeof blockSectionSchema>;

// The sections a block's TEXT can have: its content, and an «Objetivo» with the
// marks to reach (a skill level's unlock the next level).
export const TEXT_SECTION = ['main', 'goal'] as const;
export const textSectionSchema = enumOf(TEXT_SECTION);
export type TextSection = z.infer<typeof textSectionSchema>;

// --- Media -------------------------------------------------------------------
export const MEDIA_KIND = ['video', 'image'] as const;
export const mediaKindSchema = enumOf(MEDIA_KIND);
export type MediaKind = z.infer<typeof mediaKindSchema>;

// uploading: the record exists but the bytes are still on their way (the admin
// keeps working meanwhile); processing: Cloudflare Stream is encoding the
// video; ready: servable; failed: Stream could not encode it.
export const MEDIA_PROCESSING_STATUS = ['uploading', 'processing', 'ready', 'failed'] as const;
export const mediaProcessingStatusSchema = enumOf(MEDIA_PROCESSING_STATUS);
export type MediaProcessingStatus = z.infer<typeof mediaProcessingStatusSchema>;

// --- Users & billing ---------------------------------------------------------
export const USER_ROLE = ['admin', 'user'] as const;
export const userRoleSchema = enumOf(USER_ROLE);
export type UserRole = z.infer<typeof userRoleSchema>;

export const SUBSCRIPTION_STATUS = [
  'active',
  'trialing',
  'past_due',
  'paused',
  'canceled',
  'expired',
] as const;
// Non-terminal statuses: a user may have at most one subscription in one of
// these at a time (the "live" episode). The rest are history.
export const LIVE_SUBSCRIPTION_STATUS = ['active', 'trialing', 'past_due', 'paused'] as const;
export const subscriptionStatusSchema = enumOf(SUBSCRIPTION_STATUS);
export type SubscriptionStatus = z.infer<typeof subscriptionStatusSchema>;

// What a subscription episode is: a free period with an end (the sign-up trial,
// or one the admin gives by days or until a date; a card added during it is
// charged when it ends), a paid one, or free for good (never charged).
export const SUBSCRIPTION_KIND = ['trial', 'paid', 'free'] as const;
export const subscriptionKindSchema = enumOf(SUBSCRIPTION_KIND);
export type SubscriptionKind = z.infer<typeof subscriptionKindSchema>;

export const PAYMENT_STATUS = [
  'pending',
  'succeeded',
  'failed',
  'requires_action',
  'refunded',
] as const;
export const paymentStatusSchema = enumOf(PAYMENT_STATUS);
export type PaymentStatus = z.infer<typeof paymentStatusSchema>;

// An invoice is issued when a period comes due and stays open until a charge
// attempt pays it; one nobody will pay is void (a first charge refused: nothing
// was owed) or uncollectible (a renewal given up after the retries).
export const INVOICE_STATUS = ['open', 'paid', 'void', 'uncollectible'] as const;
export const invoiceStatusSchema = enumOf(INVOICE_STATUS);
export type InvoiceStatus = z.infer<typeof invoiceStatusSchema>;

export const INVOICE_LINE_KIND = ['subscription', 'proration', 'adjustment'] as const;
export const invoiceLineKindSchema = enumOf(INVOICE_LINE_KIND);
export type InvoiceLineKind = z.infer<typeof invoiceLineKindSchema>;

export const DISCOUNT_TYPE = ['percent', 'fixed'] as const;
export const discountTypeSchema = enumOf(DISCOUNT_TYPE);
export type DiscountType = z.infer<typeof discountTypeSchema>;

export const DISCOUNT_DURATION = ['once', 'repeating', 'forever'] as const;
export const discountDurationSchema = enumOf(DISCOUNT_DURATION);
export type DiscountDuration = z.infer<typeof discountDurationSchema>;

export const BILLING_INTERVAL_UNIT = ['day', 'week', 'month', 'year'] as const;
export const billingIntervalUnitSchema = enumOf(BILLING_INTERVAL_UNIT);
export type BillingIntervalUnit = z.infer<typeof billingIntervalUnitSchema>;

export const CURRENCY = ['usd', 'eur', 'mxn', 'gbp'] as const;
export const currencySchema = enumOf(CURRENCY);
export type Currency = z.infer<typeof currencySchema>;

// --- Member profile ----------------------------------------------------------
export const GENDER = ['male', 'female'] as const;
export const genderSchema = enumOf(GENDER);
export type Gender = z.infer<typeof genderSchema>;

/** Which drawn body the app shows. Follows the gender until the member picks one. */
export const BODY_FIGURE = ['male', 'female'] as const;
export const bodyFigureSchema = enumOf(BODY_FIGURE);
export type BodyFigure = z.infer<typeof bodyFigureSchema>;

export const ACTIVITY_LEVEL = ['sedentary', 'light', 'moderate', 'active', 'very_active'] as const;
export const activityLevelSchema = enumOf(ACTIVITY_LEVEL);
export type ActivityLevel = z.infer<typeof activityLevelSchema>;

// --- Member activity ---------------------------------------------------------
/** What a member did in the app besides finishing a session (those are workout_logs). */
export const ACTIVITY_KIND = ['view_workout', 'view_program', 'view_skill', 'start_workout', 'search'] as const;
export const activityKindSchema = enumOf(ACTIVITY_KIND);
export type ActivityKind = z.infer<typeof activityKindSchema>;
