<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { api } from "../../api";
import type { DomainStatus } from "../../stores/sites";
import {
  domainStatusTag,
  exampleDomain,
  loadDomainRegistration,
  registeredByME3,
  trialLine,
  type DomainRegistrationOverview,
} from "../../utils/domainRegistration";
import { domainSheetOpen } from "../../utils/wizardPublish";
import Button from "../Button.vue";
import GetDomainDialog from "../GetDomainDialog.vue";
import UiIcon from "../UiIcon.vue";

/**
 * Under the live preview on the Publish step: owners learn they can put their site on their own domain
 * without finding it in Settings. With a domain connected it's one row (domain and status) that opens the
 * Web address sheet. Otherwise Business gets one included; Starter sees it comes with Business; trials see
 * when it opens. Hidden while a domain is being registered. Self-hosted installs don't answer the
 * registration call, so they get a plain "Use your own domain" row instead of the offer.
 */
const props = defineProps<{ username: string; ownerName: string; siteDomain?: string | null }>();

const overview = ref<DomainRegistrationOverview | null>(null);
const domainStatus = ref<DomainStatus | null>(null);
const statusLoaded = ref(false);
const loaded = ref(false);
const getDomainOpen = ref(false);

type Offer = "included" | "withBusiness" | "afterTrial";

/** The connected domain without "www.", read fresh: the wizard's copy of the site can predate it. */
const connectedDomain = computed(() => {
  const status = domainStatus.value;
  if (!status?.connected || !status.domain?.trim()) return null;
  return status.domain.replace(/^www\./i, "");
});

const registering = computed(() => {
  const registration = overview.value?.registration;
  return Boolean(registration && registration.state !== "failed");
});

const offer = computed<Offer | null>(() => {
  if (connectedDomain.value || !overview.value || registering.value) return null;
  // A domain on the site whose status didn't load: don't offer another.
  if (props.siteDomain && !statusLoaded.value) return null;
  const eligibility = overview.value.eligibility;
  if (eligibility.eligible) return "included";
  if (eligibility.reason === "not_business") return "withBusiness";
  if (eligibility.reason === "trialing") return "afterTrial";
  return null;
});

const example = computed(() => exampleDomain(props.ownerName, props.username));
const tag = computed(() => {
  const domain = connectedDomain.value;
  if (!domain) return "";
  return domainStatusTag(domainStatus.value?.status, registeredByME3(domain, overview.value));
});
const offerTag = computed(() => (offer.value === "included" ? "Included" : offer.value === "withBusiness" ? "With Business" : "After your trial"));
const offerText = computed(() => (offer.value === "afterTrial" ? trialLine(overview.value?.eligibility) : `Put your site on a name like ${example.value}.`));
/** Nothing to offer and nothing connected (self-hosted, or a reason ME3 can't offer one): still a way in. */
const plainRow = computed(() => loaded.value && !connectedDomain.value && !offer.value && !registering.value);

async function load() {
  if (!props.username) return;
  const path = `/domains/${encodeURIComponent(props.username)}`;
  const [registration, status] = await Promise.all([
    loadDomainRegistration(props.username),
    (async () => {
      try {
        return (await api.get<DomainStatus>(path)) ?? null;
      } catch {
        return null;
      }
    })(),
  ]);
  overview.value = registration;
  domainStatus.value = status;
  statusLoaded.value = status !== null;
  loaded.value = true;
}

function openOwnDomain() {
  domainSheetOpen.value = true;
}

onMounted(() => void load());
watch(() => props.username, () => void load());
// The Web address sheet can connect or disconnect a domain; read again when it closes.
watch(domainSheetOpen, (open) => { if (!open) void load(); });
function closeGetDomain() {
  getDomainOpen.value = false;
  void load();
}
</script>

<template>
  <div class="domain-callout-root">
    <button v-if="connectedDomain" type="button" class="domain-callout domain-callout--row" data-test="domain-connected" aria-label="Open your domain settings" @click="openOwnDomain">
      <UiIcon name="Globe" :size="18" class="domain-callout__icon" aria-hidden="true" />
      <span class="domain-callout__domain">{{ connectedDomain }}</span>
      <span class="domain-callout__tag" :class="{ 'domain-callout__tag--accent': tag === 'Live', 'domain-callout__tag--danger': tag === 'Failed' }">{{ tag }}</span>
    </button>

    <section v-else-if="offer" class="domain-callout" data-test="domain-offer" aria-labelledby="domain-callout-title">
      <div class="domain-callout__head">
        <UiIcon name="Globe" :size="18" class="domain-callout__icon" aria-hidden="true" />
        <h3 id="domain-callout-title">Your own domain</h3>
        <span class="domain-callout__tag" :class="{ 'domain-callout__tag--accent': offer === 'included' }">{{ offerTag }}</span>
      </div>
      <p>{{ offerText }}</p>
      <div class="domain-callout__actions">
        <Button v-if="offer === 'included'" color="secondary" shape="soft" size="compact" @click="getDomainOpen = true">Get your domain</Button>
        <Button v-if="offer === 'withBusiness'" color="secondary" shape="soft" size="compact" href="https://me3.app/pricing" target="_blank" rel="noopener noreferrer">Upgrade</Button>
        <Button v-if="offer !== 'included'" color="secondary" shape="soft" size="compact" @click="openOwnDomain">I have one</Button>
        <a v-if="offer === 'afterTrial' && overview?.eligibility.can_start_now" class="domain-callout__link" href="https://me3.app/account" target="_blank" rel="noopener noreferrer">Start Business now</a>
      </div>
    </section>

    <button v-else-if="plainRow" type="button" class="domain-callout domain-callout--row" data-test="domain-plain" @click="openOwnDomain">
      <UiIcon name="Globe" :size="18" class="domain-callout__icon" aria-hidden="true" />
      <span class="domain-callout__domain">Use your own domain</span>
    </button>

    <GetDomainDialog :open="getDomainOpen" :username="username" @close="closeGetDomain" />
  </div>
</template>

<style scoped>
.domain-callout { display: grid; gap: 10px; box-sizing: border-box; width: 100%; margin: var(--domain-callout-margin, 0); padding: 16px; border: 0; border-radius: 18px; background: var(--ui-surface-muted); color: var(--ui-text); text-align: left; }
.domain-callout--row { display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 0 16px; font: 600 15px var(--font-sans); cursor: pointer; }
.domain-callout__head { display: flex; align-items: center; gap: 10px; }
.domain-callout__head h3 { flex: 1; margin: 0; font-size: 16px; font-weight: 600; }
.domain-callout__icon { flex: none; color: var(--ui-text-muted); }
.domain-callout__domain { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.domain-callout__tag { flex: none; padding: 4px 10px; border-radius: 999px; background: var(--ui-surface); color: var(--ui-text-muted); font-size: 12px; font-weight: 600; }
.domain-callout__tag--accent { background: color-mix(in srgb, var(--ui-accent) 14%, transparent); color: var(--ui-accent-strong, var(--ui-accent)); }
.domain-callout__tag--danger { color: var(--ui-danger, #b42318); }
.domain-callout p { margin: 0; color: var(--ui-text-muted); font-size: 15px; line-height: 1.45; }
.domain-callout__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.domain-callout__link { color: var(--ui-text); font-size: 14px; font-weight: 600; }
.domain-callout--row:focus-visible, .domain-callout__link:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 3px; }
</style>
