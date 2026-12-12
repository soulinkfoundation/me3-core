<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { useRoute } from "vue-router";
import AppSwitch from "../AppSwitch.vue";
import PhoneNumberSetting from "./PhoneNumberSetting.vue";
import { useAppToast } from "../../composables/useAppToast";
import { CONTACT_DISCOVERY_ANCHOR, useMessagingStore } from "../../stores/messaging";

/**
 * "Let contacts find me": whether people who already have the owner's email can match them on ME3. Soulink keeps the
 * setting; it is separate from the public profile. Shows nothing until messaging is connected and Soulink has
 * answered, so an older Soulink leaves no dead switch.
 */
const route = useRoute();
const messaging = useMessagingStore();
const { toastError } = useAppToast();
const row = ref<HTMLElement | null>(null);
const saving = ref(false);

watch(
  () => messaging.ready,
  (ready) => { if (ready && !messaging.contactDiscovery) void messaging.loadContactDiscovery(); },
  { immediate: true },
);

// Arriving from the Messages notice's Change: bring the switch into view once it exists.
watch(row, async (element) => {
  if (!element || route.hash !== `#${CONTACT_DISCOVERY_ANCHOR}`) return;
  await nextTick();
  element.scrollIntoView({ block: "center" });
  element.querySelector<HTMLElement>("[role=switch]")?.focus({ preventScroll: true });
});

async function save(enabled: boolean) {
  if (saving.value) return;
  saving.value = true;
  try {
    await messaging.setContactDiscovery(enabled);
  } catch {
    toastError("That didn't save. Please try again.");
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <template v-if="messaging.ready && messaging.contactDiscovery">
    <div :id="CONTACT_DISCOVERY_ANCHOR" ref="row" class="contact-discovery">
      <div class="contact-discovery__copy">
        <span class="contact-discovery__title">Let contacts find me</span>
      </div>
      <AppSwitch :model-value="messaging.contactDiscovery.enabled" label="Let contacts find me" :disabled="saving" @update:model-value="save" />
    </div>
    <PhoneNumberSetting />
  </template>
</template>

<style scoped>
/* Sits with the connection rows in Settings, so it matches them. */
.contact-discovery { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 12px; border: 1px solid var(--ui-border); border-radius: var(--ui-radius-sm, 8px); background: var(--ui-surface-muted); }
.contact-discovery__copy { display: grid; flex: 1; gap: 2px; min-width: 0; }
.contact-discovery__title { color: var(--ui-text); font-size: 14px; font-weight: 650; line-height: 1.2; }
</style>
