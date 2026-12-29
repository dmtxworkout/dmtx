import { createHttp, type HttpClientOptions } from './http';
import { exercisesApi } from './exercises';
import { mediaApi } from './media';
import { workoutsApi } from './workouts';
import { savedBlocksApi } from './saved-blocks';
import { revisionsApi } from './revisions';
import { draftsApi } from './drafts';
import { programsApi } from './programs';
import { skillsApi } from './skills';
import { subscriptionsApi } from './subscriptions';
import { reportsApi } from './reports';
import { taxonomyApi } from './taxonomy';
import { welcomeApi } from './welcome';
import { brandApi } from './brand';

/**
 * Typed client for the DMTX API. Types come from `@dmtx/schemas` (the single
 * source of truth shared with the server), so there is no codegen step and no
 * Hono `hc` cross-workspace inference issue.
 */
export function createApiClient(options: HttpClientOptions) {
  const http = createHttp(options);
  return {
    exercises: exercisesApi(http),
    media: mediaApi(http),
    workouts: workoutsApi(http),
    savedBlocks: savedBlocksApi(http),
    revisions: revisionsApi(http),
    drafts: draftsApi(http),
    programs: programsApi(http),
    skills: skillsApi(http),
    subscriptions: subscriptionsApi(http),
    reports: reportsApi(http),
    taxonomy: taxonomyApi(http),
    welcome: welcomeApi(http),
    brand: brandApi(http),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

export * from './http';
export type { ActivityReport, ActivityReportItem, AttentionItem, AttentionKey, Dashboard, DashboardPart, Pending, RevenueCharge, RevenueReport } from './reports';
export type { Paginated, ExerciseListItem } from './exercises';
export type {
  AdminUser,
  UserSubscription,
  PlansView,
  Invoice,
  InvoiceAttempt,
  InvoiceLine,
  InvoicesPage,
  ChargeRun,
  SubscriptionHistoryItem,
  MemberProfile,
  EntitlementResult,
  UserActivity,
  ContentLink,
  UserHistoryContent,
  UserHistoryItem,
  UserHistoryPage,
  UserHistoryQuery,
  UserSession,
  UserHistoryType,
} from './subscriptions';
export type {
  CreateUploadInput,
  CreateUploadResult,
  MediaAsset,
  MediaFolder,
  MediaKind,
  MediaStatus,
  MediaListQuery,
  MediaUsageItem,
  MediaCaptions,
  CaptionCue,
  UploadHooks,
} from './media';
export { isUploadCancelled } from './media';
