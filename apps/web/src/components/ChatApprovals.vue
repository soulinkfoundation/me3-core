<script setup lang="ts">
import { ref, watch } from "vue";
import { api } from "../api";
import { useAppToast } from "../composables/useAppToast";
import AssistantApprovalDialog from "./AssistantApprovalDialog.vue";
import { paymentApprovalView, type PaymentApprovalLike } from "../utils/agentPayments";
import { FREE_CALL_TOOL, SITE_DRAFT_TOOL } from "../utils/firstSite";

/**
 * Approvals waiting in the open Chat thread that have no card of their own, such as sending an
 * email. Payments, the website draft and a free call booking are shown by their own Chat cards.
 */
type Approval = { id: string; actionId?: string; threadId?: string; title: string; summary?: string | null; payload?: Record<string, unknown> };
const props = defineProps<{ threadId: string | null; refreshKey?: number }>();
const emit = defineEmits<{ decided: [] }>();
const { toastFromUnknown } = useAppToast();

const approvals = ref<Approval[]>([]);
const reviewing = ref<Approval | null>(null);
const busy = ref(false);
const error = ref("");
let loadSeq = 0;

async function load() {
  const threadId = props.threadId, seq = ++loadSeq;
  if (!threadId) { approvals.value = []; return; }
  try {
    const { approvals: list } = await api.get<{ approvals: Approval[] }>("/assistant/approvals?status=pending");
    if (seq !== loadSeq) return;
    approvals.value = (list || []).filter(approval => approval.threadId === threadId
      && ![SITE_DRAFT_TOOL, FREE_CALL_TOOL].includes(approval.actionId || "") && !paymentApprovalView(approval as PaymentApprovalLike)).reverse();
  } catch {
    if (seq === loadSeq) approvals.value = [];
  }
}

async function decide(decision: "approved" | "declined") {
  const approval = reviewing.value;
  if (!approval || busy.value) return;
  busy.value = true; error.value = "";
  try {
    await api.post(`/assistant/approvals/${encodeURIComponent(approval.id)}`, { decision });
    approvals.value = approvals.value.filter(item => item.id !== approval.id); reviewing.value = null;
    emit("decided");
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "Couldn't save this decision. Try again.";
    toastFromUnknown(caught, "Couldn't save approval");
  } finally { busy.value = false; }
}

watch(() => [props.threadId, props.refreshKey], load, { immediate: true });
</script>

<template>
  <div v-if="approvals.length || reviewing" class="chat-approvals" aria-label="Waiting for your approval">
    <div v-for="approval in approvals" :key="approval.id" class="chat-approvals__row">
      <span class="chat-approvals__what"><strong>{{ approval.title }}</strong><small v-if="approval.summary">{{ approval.summary }}</small></span>
      <button type="button" @click="reviewing = approval; error = ''">Review</button>
    </div>
    <AssistantApprovalDialog :approval="reviewing" :busy="busy" :error="error" @close="reviewing = null" @decide="decide" />
  </div>
</template>

<style scoped>
/* The chat page aligns assistant messages to the start, so rows stretch themselves to the message column. */
.chat-approvals { display: flex; flex-direction: column; gap: 10px; width: 100%; }
.chat-approvals__row { display: flex; align-self: stretch; align-items: center; box-sizing: border-box; min-width: 0; gap: 12px; padding: 12px 12px 12px 16px; border-radius: 20px; background: var(--ui-surface); box-shadow: var(--ui-shadow-sm); }
.chat-approvals__what { display: flex; flex: 1; flex-direction: column; min-width: 0; font-size: 15px; }
.chat-approvals__what strong { font-weight: 600; overflow-wrap: anywhere; }
.chat-approvals__what small { overflow: hidden; color: var(--ui-text-muted); font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.chat-approvals__row button { flex: 0 0 auto; min-height: 44px; padding: 0 16px; border: 0; border-radius: 999px; background: var(--ui-primary); color: var(--ui-primary-contrast); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
</style>
