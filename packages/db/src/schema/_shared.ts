import { pgEnum, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import {
  ACTIVITY_KIND,
  ACTIVITY_LEVEL,
  BILLING_INTERVAL_UNIT,
  BODY_FIGURE,
  GENDER,
  BLOCK_KIND,
  BLOCK_SECTION,
  BLOCK_TYPE,
  ITEM_KIND,
  CONTENT_STATUS,
  DIFFICULTY,
  DISCOUNT_DURATION,
  DISCOUNT_TYPE,
  MEASUREMENT_TYPE,
  MEDIA_KIND,
  MEDIA_PROCESSING_STATUS,
  MUSCLE_ROLE,
  BODY_PART,
  MUSCLE_ZONE,
  PAYMENT_STATUS,
  SUBSCRIPTION_STATUS,
  SUBSCRIPTION_KIND,
  INVOICE_STATUS,
  INVOICE_LINE_KIND,
  WORKOUT_FORMAT,
  TRAINING_MODE,
} from '@dmtx/schemas';

// --- Postgres enums (values sourced from @dmtx/schemas, the single truth) ----
export const contentStatusEnum = pgEnum('content_status', CONTENT_STATUS);
export const difficultyEnum = pgEnum('difficulty', DIFFICULTY);
export const measurementTypeEnum = pgEnum('measurement_type', MEASUREMENT_TYPE);
export const trainingModeEnum = pgEnum('training_mode', TRAINING_MODE);
export const workoutFormatEnum = pgEnum('workout_format', WORKOUT_FORMAT);
export const blockTypeEnum = pgEnum('block_type', BLOCK_TYPE);
export const blockKindEnum = pgEnum('block_kind', BLOCK_KIND);
export const blockSectionEnum = pgEnum('block_section', BLOCK_SECTION);
export const itemKindEnum = pgEnum('item_kind', ITEM_KIND);
export const muscleZoneEnum = pgEnum('muscle_zone', MUSCLE_ZONE);
export const bodyPartEnum = pgEnum('body_part', BODY_PART);
export const activityKindEnum = pgEnum('activity_kind', ACTIVITY_KIND);
export const genderEnum = pgEnum('gender', GENDER);
export const bodyFigureEnum = pgEnum('body_figure', BODY_FIGURE);
export const activityLevelEnum = pgEnum('activity_level', ACTIVITY_LEVEL);
export const muscleRoleEnum = pgEnum('muscle_role', MUSCLE_ROLE);
export const mediaKindEnum = pgEnum('media_kind', MEDIA_KIND);
export const mediaProcessingStatusEnum = pgEnum('media_processing_status', MEDIA_PROCESSING_STATUS);
export const subscriptionStatusEnum = pgEnum('subscription_status', SUBSCRIPTION_STATUS);
export const paymentStatusEnum = pgEnum('payment_status', PAYMENT_STATUS);
export const subscriptionKindEnum = pgEnum('subscription_kind', SUBSCRIPTION_KIND);
export const invoiceStatusEnum = pgEnum('invoice_status', INVOICE_STATUS);
export const invoiceLineKindEnum = pgEnum('invoice_line_kind', INVOICE_LINE_KIND);
export const discountTypeEnum = pgEnum('discount_type', DISCOUNT_TYPE);
export const discountDurationEnum = pgEnum('discount_duration', DISCOUNT_DURATION);
export const billingIntervalUnitEnum = pgEnum('billing_interval_unit', BILLING_INTERVAL_UNIT);

// --- Reusable column helpers -------------------------------------------------

/** UUIDv7 primary key (time-ordered; generated app-side, DB-agnostic). */
export const primaryId = () =>
  uuid('id')
    .primaryKey()
    .$defaultFn(() => uuidv7());

export const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
};

export const softDelete = {
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
};

export const publishable = {
  publishedAt: timestamp('published_at', { withTimezone: true }),
};
