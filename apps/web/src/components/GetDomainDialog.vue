<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { api } from "../api";
import type { CommerceSettingsResponse } from "../utils/commerce";
import {
  chargeNote,
  cleanRegistrant,
  emptyRegistrant,
  priceLabel,
  registrantCountries,
  registrantMissingLine,
  registrationIsSettling,
  registrationPath,
  trialLine,
  type DomainOption,
  type DomainRegistrationOverview,
  type DomainRegistrationStatus,
  type DomainSearchResponse,
  type Registrant,
} from "../utils/domainRegistration";
import AppDialog from "./AppDialog.vue";
import Button from "./Button.vue";
import UiIcon from "./UiIcon.vue";

/**
 * Get your domain: search, the owner's details, then progress while ME3 registers and connects it.
 * Cloud registers through Cloudflare and keeps going if this closes.
 */
const props = defineProps<{ open: boolean; username: string }>();
const emit = defineEmits<{ close: [] }>();

const query = ref("");
const options = ref<DomainOption[]>([]);
const searching = ref(false);
const searched = ref(false);
const chosen = ref<DomainOption | null>(null);
const details = ref<Registrant>(emptyRegistrant());
const status = ref<DomainRegistrationStatus | null>(null);
const working = ref(false);
const error = ref("");
const countries = registrantCountries();

const missingLine = computed(() => registrantMissingLine(details.value));
const note = computed(() => (chosen.value ? chargeNote(chosen.value) : null));
const settling = computed(() => registrationIsSettling(status.value));
const title = computed(() => (!status.value && chosen.value ? "Registered to you" : "Get your domain"));
const emailLine = computed(() => {
  const email = status.value?.email;
  if (!email) return "";
  if (email.receiving && email.sending) return `${email.address} is yours too. Mail to any address here reaches your ME3 inbox, and you can send from it.`;
  if (email.receiving) return `Mail to ${email.address} reaches your ME3 inbox. Sending from it is being set up.`;
  return `Email at ${email.address.split("@").pop()} is being set up.`;
});

let searchTimer: ReturnType<typeof setTimeout> | undefined;
let searchId = 0;
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let closed = false;

watch(query, (value) => {
  clearTimeout(searchTimer);
  const term = value.trim().toLowerCase();
  const id = ++searchId;
  if (term.length < 2) {
    options.value = [];
    searched.value = false;
    searching.value = false;
    return;
  }
  searchTimer = setTimeout(() => void runSearch(term, id), 400);
});

async function runSearch(term: string, id: number) {
  searching.value = true;
  try {
    const response = await api.get<DomainSearchResponse>(`${registrationPath(props.username)}/search?q=${encodeURIComponent(term)}`);
    if (id !== searchId) return;
    options.value = response.options ?? [];
    const eligibility = response.eligibility;
    error.value = eligibility?.eligible !== false ? ""
      : eligibility.reason === "trialing" ? trialLine(eligibility)
      : eligibility.message ?? "";
    searched.value = true;
  } catch (failure) {
    if (id !== searchId) return;
    error.value = failure instanceof Error ? failure.message : "Search didn't work. Try again.";
  } finally {
    if (id === searchId) searching.value = false;
  }
}

function choose(option: DomainOption) {
  chosen.value = option;
  error.value = "";
}

function back() {
  chosen.value = null;
  error.value = "";
}

// The browser's region can be anywhere the owner set it, so prefer where ME3 sees them, as Payments does.
let countryTouched = false;
async function suggestCountry() {
  try {
    const response = await api.get<CommerceSettingsResponse & { suggestedCountry?: string | null }>("/commerce/status");
    const suggested = response.suggestedCountry?.toUpperCase();
    if (!countryTouched && suggested && countries.some((country) => country.code === suggested)) details.value.country_code = suggested;
  } catch {
    // Keep the browser's region.
  }
}

async function register() {
  const option = chosen.value;
  if (!option || working.value || missingLine.value) return;
  working.value = true;
  error.value = "";
  try {
    status.value = await api.post<DomainRegistrationStatus>(registrationPath(props.username), {
      domain: option.domain,
      registrant: cleanRegistrant(details.value),
      // What the owner saw, so a price that rose since is refused rather than charged.
      extra_first_year_cents: option.extra_first_year_cents ?? 0,
      extra_yearly_cents: option.extra_yearly_cents ?? 0,
    });
    pollWhileSettling(0);
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : "That didn't work. Try again.";
  } finally {
    working.value = false;
  }
}

/** Cloudflare usually finishes within seconds; Cloud keeps going if the dialog closes. */
function pollWhileSettling(tries: number) {
  clearTimeout(pollTimer);
  if (closed || tries >= 40 || !settling.value) return;
  pollTimer = setTimeout(async () => {
    try {
      const overview = await api.get<DomainRegistrationOverview>(registrationPath(props.username));
      if (!closed && overview?.registration) status.value = overview.registration;
    } catch {
      // Try again next time.
    }
    pollWhileSettling(tries + 1);
  }, 3000);
}

function reset() {
  clearTimeout(searchTimer);
  clearTimeout(pollTimer);
  searchId++;
  query.value = "";
  options.value = [];
  searched.value = false;
  searching.value = false;
  chosen.value = null;
  status.value = null;
  error.value = "";
}

watch(() => props.open, (open) => {
  closed = !open;
  if (open) {
    reset();
    countryTouched = false;
    void suggestCountry();
  } else {
    clearTimeout(pollTimer);
  }
}, { immediate: true });

onBeforeUnmount(() => {
  closed = true;
  clearTimeout(searchTimer);
  clearTimeout(pollTimer);
});

function close() {
  if (working.value) return;
  emit("close");
}
</script>

<template>
  <AppDialog :open="open" labelled-by="get-domain-title" close-on-backdrop @close="close">
    <section class="get-domain">
      <header class="get-domain__head">
        <button v-if="chosen && !status" type="button" class="get-domain__back" :disabled="working" @click="back">Back</button>
        <span v-else aria-hidden="true" />
        <h2 id="get-domain-title">{{ title }}</h2>
        <button type="button" class="get-domain__close" aria-label="Close" :disabled="working" @click="close"><UiIcon name="X" :size="20" /></button>
      </header>

      <div v-if="status" class="get-domain__progress" role="status">
        <span v-if="settling" class="get-domain__spinner" aria-hidden="true" />
        <UiIcon v-else :name="status.state === 'action_required' ? 'Mail' : 'CircleCheck'" :size="22" class="get-domain__done-icon" aria-hidden="true" />
        <div>
          <strong>{{ status.domain }}</strong>
          <p>{{ status.message }}</p>
          <p v-if="emailLine">{{ emailLine }}</p>
        </div>
      </div>
      <Button v-if="status && !settling" color="primary" shape="soft" size="medium" @click="close">Done</Button>

      <form v-else-if="chosen && !status" class="get-domain__form" @submit.prevent="register">
        <p class="get-domain__domain">{{ chosen.domain }}</p>
        <label class="get-domain__field"><span>Full name</span><input v-model="details.name" type="text" autocomplete="name" /></label>
        <label class="get-domain__field"><span>Business name (optional)</span><input v-model="details.organization" type="text" autocomplete="organization" /></label>
        <label class="get-domain__field"><span>Email</span><input v-model="details.email" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" /></label>
        <label class="get-domain__field"><span>Phone</span><input v-model="details.phone" type="tel" autocomplete="tel" placeholder="+353 87 123 4567" /></label>
        <label class="get-domain__field"><span>Street</span><input v-model="details.street" type="text" autocomplete="street-address" /></label>
        <label class="get-domain__field"><span>Town or city</span><input v-model="details.city" type="text" autocomplete="address-level2" /></label>
        <label class="get-domain__field"><span>County or state</span><input v-model="details.state" type="text" autocomplete="address-level1" /></label>
        <label class="get-domain__field"><span>Postcode</span><input v-model="details.postal_code" type="text" autocomplete="postal-code" /></label>
        <label class="get-domain__field"><span>Country</span>
          <select v-model="details.country_code" autocomplete="country" @change="countryTouched = true">
            <option v-for="country in countries" :key="country.code" :value="country.code">{{ country.name }}</option>
          </select>
        </label>
        <p v-if="note" class="get-domain__note">{{ note }}</p>
        <Button type="submit" color="primary" shape="soft" size="medium" :disabled="working || Boolean(missingLine)">
          {{ working ? `Getting ${chosen.domain}…` : `Get ${chosen.domain}` }}
        </Button>
        <p v-if="error" class="get-domain__error" role="alert">{{ error }}</p>
        <p v-else-if="missingLine" class="get-domain__note" data-test="missing">{{ missingLine }}</p>
        <p class="get-domain__note">Your details are hidden from public lookups. Confirm the email Cloudflare sends, or the domain pauses after 15 days.</p>
      </form>

      <div v-else class="get-domain__search">
        <label class="get-domain__field">
          <span class="get-domain__sr">Search for a domain</span>
          <input v-model="query" type="search" placeholder="Your business or name" autocomplete="off" autocapitalize="off" spellcheck="false" />
        </label>
        <p v-if="searching" class="get-domain__note" role="status">Searching…</p>
        <ul v-else-if="options.length" class="get-domain__options">
          <li v-for="option in options" :key="option.domain">
            <button type="button" class="get-domain__option" @click="choose(option)">
              <span class="get-domain__option-name">{{ option.domain }}</span>
              <span class="get-domain__tag" :class="{ 'get-domain__tag--included': priceLabel(option) === 'Included' }">{{ priceLabel(option) }}</span>
              <UiIcon name="ChevronRight" :size="16" aria-hidden="true" />
            </button>
          </li>
        </ul>
        <p v-else-if="searched && query.trim().length >= 2" class="get-domain__note">No domains for that. Try a shorter or different name.</p>
        <p v-else class="get-domain__note">Type a name to see domains for your site. Included ones cost nothing extra on Business; others show what they add each year.</p>
        <p v-if="error" class="get-domain__error" role="alert">{{ error }}</p>
      </div>
    </section>
  </AppDialog>
</template>

<style scoped>
.get-domain { display: grid; gap: 14px; box-sizing: border-box; width: min(100%, 520px); max-height: min(90dvh, 760px); overflow-y: auto; margin: auto; padding: 12px 20px 24px; border-radius: 24px; background: var(--ui-surface); color: var(--ui-text); box-shadow: var(--ui-shadow-md); }
.get-domain__head { display: grid; grid-template-columns: 64px minmax(0, 1fr) 64px; align-items: center; }
.get-domain__head h2 { margin: 0; overflow: hidden; font-size: 17px; text-align: center; text-overflow: ellipsis; white-space: nowrap; }
.get-domain__close { justify-self: end; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 999px; background: transparent; color: var(--ui-text); cursor: pointer; }
.get-domain__back { justify-self: start; min-height: 44px; padding: 0 4px; border: 0; background: transparent; color: var(--ui-text); font: 500 15px var(--font-sans); cursor: pointer; }
.get-domain__form, .get-domain__search { display: grid; gap: 12px; }
.get-domain__domain { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
.get-domain__field { display: grid; gap: 6px; font-size: 13px; font-weight: 600; color: var(--ui-text-muted); }
.get-domain__field input, .get-domain__field select { box-sizing: border-box; width: 100%; min-height: 48px; padding: 0 14px; border: 1px solid var(--ui-border); border-radius: var(--ui-radius-sm, 10px); background: var(--ui-bg); color: var(--ui-text); font: inherit; font-size: 16px; font-weight: 400; }
.get-domain__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.get-domain__options { display: grid; margin: 0; padding: 4px 0; list-style: none; border-radius: 18px; background: var(--ui-surface-muted); }
.get-domain__options li + li { border-top: 1px solid var(--ui-border); }
.get-domain__option { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 52px; padding: 0 16px; border: 0; background: transparent; color: var(--ui-text); font: 400 16px var(--font-sans); text-align: left; cursor: pointer; }
.get-domain__option > svg { flex: none; color: var(--ui-text-muted); }
.get-domain__option-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.get-domain__tag { flex: none; padding: 4px 10px; border-radius: 999px; background: var(--ui-surface); color: var(--ui-text); font-size: 13px; font-weight: 600; }
.get-domain__tag--included { background: color-mix(in srgb, var(--ui-accent) 14%, transparent); color: var(--ui-accent-strong, var(--ui-accent)); }
.get-domain__note { margin: 0; color: var(--ui-text-muted); font-size: 13px; line-height: 1.45; }
.get-domain__error { margin: 0; color: var(--ui-danger, #b42318); font-size: 13px; }
.get-domain__progress { display: flex; align-items: flex-start; gap: 12px; padding: 16px; border-radius: 18px; background: var(--ui-surface-muted); }
.get-domain__progress strong { display: block; overflow-wrap: anywhere; }
.get-domain__progress p { margin: 4px 0 0; color: var(--ui-text-muted); font-size: 15px; line-height: 1.45; }
.get-domain__done-icon { flex: none; color: var(--ui-accent-strong, var(--ui-accent)); }
.get-domain__spinner { flex: none; width: 18px; height: 18px; margin-top: 2px; border: 2px solid var(--ui-text-muted); border-right-color: transparent; border-radius: 50%; animation: get-domain-spin .8s linear infinite; }
@keyframes get-domain-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .get-domain__spinner { animation-duration: 2.4s; } }
button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
</style>
