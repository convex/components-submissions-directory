/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as aiProviderFallback from "../aiProviderFallback.js";
import type * as aiReview from "../aiReview.js";
import type * as aiSettings from "../aiSettings.js";
import type * as apiKeys from "../apiKeys.js";
import type * as auth from "../auth.js";
import type * as badgeGlyphs from "../badgeGlyphs.js";
import type * as badgeSvg from "../badgeSvg.js";
import type * as contentGenerationLimits from "../contentGenerationLimits.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as directoryPage from "../directoryPage.js";
import type * as downloadsGrowth from "../downloadsGrowth.js";
import type * as githubIssues from "../githubIssues.js";
import type * as githubReplySync from "../githubReplySync.js";
import type * as gitlabApi from "../gitlabApi.js";
import type * as http from "../http.js";
import type * as mcp from "../mcp.js";
import type * as notifications from "../notifications.js";
import type * as npmDownloads from "../npmDownloads.js";
import type * as orgRename from "../orgRename.js";
import type * as packageMessaging from "../packageMessaging.js";
import type * as packages from "../packages.js";
import type * as payments from "../payments.js";
import type * as paymentsDb from "../paymentsDb.js";
import type * as preflight from "../preflight.js";
import type * as readmeAutoUpdate from "../readmeAutoUpdate.js";
import type * as repoLocator from "../repoLocator.js";
import type * as reviewMessages from "../reviewMessages.js";
import type * as router from "../router.js";
import type * as securityAdmin from "../securityAdmin.js";
import type * as securityScan from "../securityScan.js";
import type * as securitySkip from "../securitySkip.js";
import type * as seed from "../seed.js";
import type * as seoContent from "../seoContent.js";
import type * as seoContentDb from "../seoContentDb.js";
import type * as slack from "../slack.js";
import type * as thumbnailGenerator from "../thumbnailGenerator.js";
import type * as thumbnails from "../thumbnails.js";
import type * as userAccess from "../userAccess.js";
import type * as userAccounts from "../userAccounts.js";
import type * as userActivity from "../userActivity.js";
import type * as userValidators from "../userValidators.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  aiProviderFallback: typeof aiProviderFallback;
  aiReview: typeof aiReview;
  aiSettings: typeof aiSettings;
  apiKeys: typeof apiKeys;
  auth: typeof auth;
  badgeGlyphs: typeof badgeGlyphs;
  badgeSvg: typeof badgeSvg;
  contentGenerationLimits: typeof contentGenerationLimits;
  crons: typeof crons;
  dashboard: typeof dashboard;
  directoryPage: typeof directoryPage;
  downloadsGrowth: typeof downloadsGrowth;
  githubIssues: typeof githubIssues;
  githubReplySync: typeof githubReplySync;
  gitlabApi: typeof gitlabApi;
  http: typeof http;
  mcp: typeof mcp;
  notifications: typeof notifications;
  npmDownloads: typeof npmDownloads;
  orgRename: typeof orgRename;
  packageMessaging: typeof packageMessaging;
  packages: typeof packages;
  payments: typeof payments;
  paymentsDb: typeof paymentsDb;
  preflight: typeof preflight;
  readmeAutoUpdate: typeof readmeAutoUpdate;
  repoLocator: typeof repoLocator;
  reviewMessages: typeof reviewMessages;
  router: typeof router;
  securityAdmin: typeof securityAdmin;
  securityScan: typeof securityScan;
  securitySkip: typeof securitySkip;
  seed: typeof seed;
  seoContent: typeof seoContent;
  seoContentDb: typeof seoContentDb;
  slack: typeof slack;
  thumbnailGenerator: typeof thumbnailGenerator;
  thumbnails: typeof thumbnails;
  userAccess: typeof userAccess;
  userAccounts: typeof userAccounts;
  userActivity: typeof userActivity;
  userValidators: typeof userValidators;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  mcpRateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"mcpRateLimiter">;
};
