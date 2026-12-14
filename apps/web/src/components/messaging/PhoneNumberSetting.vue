<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import Button from "../Button.vue";
import { useAppToast } from "../../composables/useAppToast";
import { useMessagingStore } from "../../stores/messaging";

/**
 * The owner's own phone number, verified by a texted code, so friends who hold it find them on ME3. Soulink keeps only
 * a hash; this shows the country code and last two digits back. Shows nothing when Soulink can't send texts.
 */
const messaging = useMessagingStore();
const { toastError } = useAppToast();

const step = ref<"idle" | "number" | "code">("idle");
const typed = ref("");
const code = ref("");
const sentTo = ref("");
const error = ref("");
const busy = ref(false);

const masked = computed(() => messaging.phone ? `+${messaging.phone.callingCode} •••• ••${messaging.phone.lastDigits}` : "");

onMounted(() => { void messaging.loadPhone(); });

function message(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

async function run(action: () => Promise<void>, fallback: string) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await action();
  } catch (cause) {
    error.value = message(cause, fallback);
  } finally {
    busy.value = false;
  }
}

function open() {
  step.value = "number";
  typed.value = "";
  code.value = "";
  error.value = "";
}

function sendCode() {
  return run(async () => {
    sentTo.value = await messaging.startPhone(typed.value.trim());
    code.value = "";
    step.value = "code";
  }, "We couldn't send the code. Try again.");
}

function confirm() {
  return run(async () => {
    await messaging.confirmPhone(sentTo.value, code.value.trim());
    step.value = "idle";
  }, "We couldn't check the code. Try again.");
}

async function remove() {
  if (busy.value || !window.confirm("Remove your number? People who have it will stop finding you by it.")) return;
  busy.value = true;
  try {
    await messaging.removePhone();
  } catch {
    toastError("That didn't save. Please try again.");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="messaging.phoneAvailable" class="phone-number">
    <div class="phone-number__row">
      <div class="phone-number__copy">
        <span class="phone-number__title">Phone number</span>
        <span v-if="messaging.phone" class="phone-number__value">{{ masked }}</span>
      </div>
      <Button v-if="messaging.phone" type="button" color="outline" size="small" :disabled="busy" @click="remove">Remove</Button>
      <Button v-else-if="step === 'idle'" type="button" color="outline" size="small" @click="open">Add</Button>
    </div>

    <form v-if="!messaging.phone && step === 'number'" class="phone-number__form" @submit.prevent="sendCode">
      <label class="phone-number__label" for="phone-number-input">So friends who have your number find you on ME3.</label>
      <input id="phone-number-input" v-model="typed" class="phone-number__input" type="tel" autocomplete="tel" placeholder="+44 7700 900000" required>
      <p v-if="error" class="phone-number__error" role="alert">{{ error }}</p>
      <div class="phone-number__actions">
        <Button type="submit" color="primary" size="small" :disabled="busy || typed.trim().length < 5">Text me a code</Button>
        <Button type="button" color="outline" size="small" :disabled="busy" @click="step = 'idle'">Cancel</Button>
      </div>
    </form>

    <form v-else-if="!messaging.phone && step === 'code'" class="phone-number__form" @submit.prevent="confirm">
      <label class="phone-number__label" for="phone-code-input">Enter the code we texted to {{ sentTo }}</label>
      <input id="phone-code-input" v-model="code" class="phone-number__input" inputmode="numeric" autocomplete="one-time-code" pattern="\d{4,10}" required>
      <p v-if="error" class="phone-number__error" role="alert">{{ error }}</p>
      <div class="phone-number__actions">
        <Button type="submit" color="primary" size="small" :disabled="busy || code.trim().length < 4">Confirm</Button>
        <Button type="button" color="outline" size="small" :disabled="busy" @click="sendCode">Send again</Button>
        <Button type="button" color="outline" size="small" :disabled="busy" @click="step = 'idle'">Cancel</Button>
      </div>
    </form>
  </div>
</template>

<style scoped>
/* Sits under the Let contacts find me row and matches it. */
.phone-number { display: grid; gap: 10px; padding: 8px 12px; border: 1px solid var(--ui-border); border-radius: var(--ui-radius-sm, 8px); background: var(--ui-surface-muted); }
.phone-number__row { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px; }
.phone-number__copy { display: grid; flex: 1; gap: 2px; min-width: 0; }
.phone-number__title { color: var(--ui-text); font-size: 14px; font-weight: 650; line-height: 1.2; }
.phone-number__value { color: var(--ui-text-muted); font-size: 13px; }
.phone-number__form { display: grid; gap: 8px; }
.phone-number__label { color: var(--ui-text-muted); font-size: 13px; }
.phone-number__input { box-sizing: border-box; width: 100%; padding: 12px 14px; border: 1px solid var(--color-border); border-radius: 10px; background: var(--color-bg); color: var(--color-text); font: inherit; }
.phone-number__error { margin: 0; color: var(--ui-danger); font-size: 13px; }
.phone-number__actions { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
