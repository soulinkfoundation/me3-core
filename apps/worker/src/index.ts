import { runPayDirectlyFollowUps } from "./pay-directly-holds";
import { reconcileProductOrders } from "./commerce-reconciliation";
import { expireStaleAgentCheckouts } from "./agent-commerce";
import { pollNetworkPurchases } from "./agent-network-commerce";
import { reconcileMailboxAttachmentStaging } from "./mailbox-attachment-staging";
import app from "./app";
import { dispatchDueCalendarSourceRefreshes } from "./calendar-sources";
import { dispatchDueCalendarPushNotifications } from "./calendar-push-notifications";
import { dispatchDueMorningCalendarPushes } from "./morning-calendar-push";
import { dispatchDueNewsPapers } from "./news-paper";
import { dispatchDueNewsNotifications } from "./news-push";
import { dispatchDueGratitudeReminders } from "./gratitude";
import { archiveStaleLoginCodes, purgeStaleSpam, retryPendingMailTriage } from "./mailbox-triage";
import { purgeExpiredDriveTrash } from "./files";
import { dispatchDueMailboxSends } from "./mailbox-send";
import { retryAgentTurnNotifications } from "./agent-notifications";
import {
  BOOKING_REMINDER_QUEUE_NAME,
  dispatchDueBookingReminders,
  processBookingReminderBatch,
} from "./booking-reminders";
import {
  dispatchDueSocialPublications,
  processSocialPublishBatch,
  recoverStrandedQueuedSocialPublications,
  socialPublishActivityHooks,
  SOCIAL_PUBLISH_QUEUE_NAME,
} from "./social-publishing";
import {
  handleInboundEmail,
  type ForwardableEmailMessageLike,
} from "./routes/mailbox";
import {
  ensureCoreRuntimeMigrations,
  ensureCoreRuntimeMigrationsForRequest,
} from "./core-runtime-migrations";
import { Me3UserAgent } from "./user-agent";
import { Me3Agent } from "./me3-agent";
import { refreshManagedBillingPolicyIfStale, syncManagedAiUsage } from "./managed-ai-billing";
import { syncDueSoulinkContacts } from "./routes/channels";
import {
  CAMPAIGN_DISPATCH_CRON,
  dispatchDueCampaignJobs,
  recoverManagedCampaignEvents,
} from "./campaign-delivery";
import {
  beginManagedRuntimeWriteLease,
  getManagedInstallationId,
  isManagedRuntime,
  releaseManagedRuntimeWriteLease,
} from "./managed-runtime-lifecycle";
import { isOwnerAppStaticAssetPath } from "./owner-app-assets";
import type {
  BookingReminderQueueMessage,
  Env,
  SocialPublishQueueMessage,
} from "./types";

export { Me3UserAgent, Me3Agent };
export { getMe3CloudUsernamePublishBlockReason } from "./sites";

const worker = {
  async fetch(request: Request, env: Env, ctx?: ExecutionContext) {
    // Static files never touch D1, so they do not wait for the migration gate.
    if (!isOwnerAppStaticAssetPath(new URL(request.url).pathname)) {
      const migrationResponse = await ensureCoreRuntimeMigrationsForRequest(request, env);
      if (migrationResponse) return migrationResponse;
    }
    return app.fetch(request, env, ctx);
  },
  async email(message: ForwardableEmailMessageLike, env: Env, _ctx?: ExecutionContext) {
    await ensureCoreRuntimeMigrations(env);
    const lease = await acquireBackgroundWriteLease(env, "EMAIL", "email");
    if (shouldBlockManagedRuntimeBackground(env, lease)) {
      message.setReject("Managed ME3 is not accepting email during maintenance");
      return;
    }
    try {
      return await handleInboundEmail(message, env, {
        waitUntil: _ctx ? (work) => _ctx.waitUntil(work) : undefined,
      });
    } finally {
      await releaseManagedRuntimeWriteLease(env, lease);
    }
  },
  async scheduled(_event: ScheduledEvent, env: Env, _ctx?: ExecutionContext) {
    await ensureCoreRuntimeMigrations(env);
    const lease = await acquireBackgroundWriteLease(env, "SCHEDULED", "scheduled");
    if (shouldBlockManagedRuntimeBackground(env, lease)) return;
    try {
      await runScheduledSteps(
        env,
        _event.cron === CAMPAIGN_DISPATCH_CRON ? MINUTE_SCHEDULED_STEPS : QUARTER_HOUR_SCHEDULED_STEPS,
      );
    } finally {
      await releaseManagedRuntimeWriteLease(env, lease);
    }
  },
  async queue(
    batch: MessageBatch<
      BookingReminderQueueMessage | SocialPublishQueueMessage
    >,
    env: Env,
  ) {
    await ensureCoreRuntimeMigrations(env);
    const lease = await acquireBackgroundWriteLease(env, "QUEUE", "queue");
    if (shouldBlockManagedRuntimeBackground(env, lease)) {
      for (const message of batch.messages) message.retry();
      return;
    }
    try {
      if (batch.queue === BOOKING_REMINDER_QUEUE_NAME || batch.queue.includes("booking-reminders")) {
        return await processBookingReminderBatch(
          batch as MessageBatch<BookingReminderQueueMessage>,
          env,
        );
      }
      if (batch.queue === SOCIAL_PUBLISH_QUEUE_NAME || batch.queue.includes("social-publish")) {
        return await processSocialPublishBatch(batch as MessageBatch<SocialPublishQueueMessage>, env, socialPublishActivityHooks(env));
      }
      for (const message of batch.messages) message.ack();
    } finally {
      await releaseManagedRuntimeWriteLease(env, lease);
    }
  },
};

type ScheduledStep = readonly [name: string, run: (env: Env) => Promise<unknown>];

// Calendar pushes run every minute so reminders arrive on time. They also stay
// on the quarter-hour list for installs without the minute cron; dispatch is
// idempotent per alert, so the overlapping runs never send twice.
const MINUTE_SCHEDULED_STEPS: readonly ScheduledStep[] = [
  ["campaign dispatch", dispatchDueCampaignJobs],
  ["calendar push dispatch", dispatchDueCalendarPushNotifications],
  // "Your news is ready" goes out at the owner's own minute; the quarter-hour list repeats it for installs without the minute cron.
  ["news notifications", dispatchDueNewsNotifications],
  // Held email (Send with Undo, Schedule send) goes out even when no client is open.
  ["held email sends", dispatchDueMailboxSends],
  // A post scheduled for 12:11 goes at 12:11, not at the next quarter hour; the quarter-hour list repeats it
  // for installs without the minute cron, and the claim is atomic, so overlapping runs never post twice.
  ["social publication dispatch", dispatchDueSocialPublications],
];

const QUARTER_HOUR_SCHEDULED_STEPS: readonly ScheduledStep[] = [
  ["product order reconciliation", reconcileProductOrders],
  ["agent checkout sweep", expireStaleAgentCheckouts],
  ["network purchase sweep", pollNetworkPurchases],
  ["mailbox attachment staging", reconcileMailboxAttachmentStaging],
  ["mail triage retry", retryPendingMailTriage],
  ["login code cleanup", archiveStaleLoginCodes],
  ["spam purge", purgeStaleSpam],
  // Files left in Trash for 30 days are removed from storage.
  ["files trash purge", purgeExpiredDriveTrash],
  ["held email sends", dispatchDueMailboxSends],
  ["news papers", dispatchDueNewsPapers],
  ["news notifications", dispatchDueNewsNotifications],
  ["morning calendar push", dispatchDueMorningCalendarPushes],
  ["gratitude reminders", dispatchDueGratitudeReminders],
  ["calendar push dispatch", dispatchDueCalendarPushNotifications],
  ["agent turn notification retry", retryAgentTurnNotifications],
  ["booking reminders", dispatchDueBookingReminders],
  ["pay-directly reminders and releases", (env) => runPayDirectlyFollowUps(env)],
  ["social publication dispatch", dispatchDueSocialPublications],
  ["stranded social publication recovery", recoverStrandedQueuedSocialPublications],
  ["calendar source refresh", dispatchDueCalendarSourceRefreshes],
  ["Soulink contact sync", syncDueSoulinkContacts],
  ["managed AI usage sync", syncManagedAiUsage],
  ["managed billing refresh", refreshManagedBillingPolicyIfStale],
  ["campaign dispatch", dispatchDueCampaignJobs],
  ["managed campaign event recovery", (env) => recoverManagedCampaignEvents(env).catch(() => undefined)],
];

// Each step runs even when an earlier one fails, so one broken job cannot
// silently drop time-sensitive work such as reminder pushes for that tick.
async function runScheduledSteps(env: Env, steps: readonly ScheduledStep[]) {
  const errors: unknown[] = [];
  for (const [name, run] of steps) {
    try {
      await run(env);
    } catch (error) {
      console.error(`Scheduled step failed: ${name}`, error);
      errors.push(error);
    }
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, `${errors.length} scheduled steps failed`);
}

async function acquireBackgroundWriteLease(
  env: Env,
  method: string,
  pathClass: "email" | "queue" | "scheduled",
) {
  if (!isManagedRuntime(env)) return null;
  if (!getManagedInstallationId(env) && env.ENVIRONMENT !== "production") return null;
  return beginManagedRuntimeWriteLease(env, method, pathClass);
}

export function shouldBlockManagedRuntimeBackground(
  env: Env,
  lease: { leaseId: string; installationId: string } | null,
): boolean {
  return (
    isManagedRuntime(env) &&
    (Boolean(getManagedInstallationId(env)) || env.ENVIRONMENT === "production") &&
    !lease
  );
}

export default worker;
