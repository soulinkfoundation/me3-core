<script setup lang="ts">
import { computed, ref } from "vue";
import { Cropper } from "vue-advanced-cropper";
import "vue-advanced-cropper/dist/style.css";
import { useWizardStore } from "../../stores/wizard";
import UiIcon from "../UiIcon.vue";
import Button from "../Button.vue";
import { loadRandomPhoto } from "../../utils/randomPhoto";
import { generateBannerPhoto } from "../../api";
import { bannerCropSpec, bannerOutputSize } from "../../utils/bannerCrop";

const wizard = useWizardStore();
const cropSpec = computed(() => bannerCropSpec(wizard.profile.layout));

const cropperRef = ref<InstanceType<typeof Cropper> | null>(null);
const tempImageUrl = ref<string | null>(null);
const showCropper = ref(false);
const isLoadingRandomBanner = ref(false);
const randomBannerError = ref<string | null>(null);
const isGeneratingBanner = ref(false);
/** Shown when Generate is pressed before the owner has said what they do. */
const askTrade = ref(false);
const isBusy = computed(() => isLoadingRandomBanner.value || isGeneratingBanner.value);

function handleFileSelect(event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.files && input.files[0]) {
    // Keep original upload around (in-memory) for re-cropping.
    wizard.updateProfile({ bannerOriginalBlob: input.files[0] });
    tempImageUrl.value = URL.createObjectURL(input.files[0]);
    showCropper.value = true;
  }
}

function cancelCrop() {
  if (tempImageUrl.value) {
    URL.revokeObjectURL(tempImageUrl.value);
  }
  tempImageUrl.value = null;
  showCropper.value = false;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function loadRandomBanner() {
  if (isLoadingRandomBanner.value) return;
  isLoadingRandomBanner.value = true;
  randomBannerError.value = null;

  try {
    const size = bannerOutputSize(cropSpec.value, cropSpec.value.fixed ? 0 : 1920);
    const blob = await loadRandomPhoto(size.width, size.height);
    wizard.updateProfile({
      banner: await blobToDataUrl(blob),
      bannerBlob: blob,
      bannerOriginalBlob: null,
    });
  } catch (e) {
    console.error(e);
    randomBannerError.value =
      "Couldn't load a random banner right now. Please try again.";
  } finally {
    isLoadingRandomBanner.value = false;
  }
}

/** The photo cut to the banner's size from its centre, as the cropper would. */
async function fitBanner(blob: Blob): Promise<Blob> {
  const size = bannerOutputSize(cropSpec.value, cropSpec.value.fixed ? 0 : 1536);
  const bitmap = await createImageBitmap(blob);
  const scale = Math.max(size.width / bitmap.width, size.height / bitmap.height);
  const width = size.width / scale, height = size.height / scale;
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return blob;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (bitmap.width - width) / 2, (bitmap.height - height) / 2, width, height, 0, 0, size.width, size.height);
  bitmap.close();
  return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9)) ?? blob;
}

/** A photo of what the owner does, made by their ME3 from the basics they filled in. */
async function generateBanner() {
  if (isBusy.value) return;
  randomBannerError.value = null;
  const { trade, bio, location } = wizard.profile;
  if (!trade.trim() && !bio.trim()) {
    askTrade.value = true;
    return;
  }
  isGeneratingBanner.value = true;
  try {
    const photo = await generateBannerPhoto({ trade, bio, location });
    const blob = await fitBanner(photo);
    wizard.updateProfile({
      banner: await blobToDataUrl(blob),
      bannerBlob: blob,
      bannerOriginalBlob: photo,
    });
    askTrade.value = false;
  } catch (e) {
    randomBannerError.value = e instanceof Error ? e.message : "Couldn't make a banner right now. Please try again.";
  } finally {
    isGeneratingBanner.value = false;
  }
}

function startRecropBanner() {
  if (!wizard.profile.bannerOriginalBlob) return;
  randomBannerError.value = null;
  tempImageUrl.value = URL.createObjectURL(wizard.profile.bannerOriginalBlob);
  showCropper.value = true;
}

async function confirmCrop() {
  if (!cropperRef.value) return;

  const { canvas } = cropperRef.value.getResult();
  if (!canvas) return;

  // 1200x400 strip for most layouts; a larger, taller photo for the full-bleed Cover hero.
  const { width, height } = bannerOutputSize(cropSpec.value, canvas.width);
  const outputCanvas = document.createElement("canvas");
  outputCanvas.width = width;
  outputCanvas.height = height;

  const ctx = outputCanvas.getContext("2d");
  if (ctx) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(canvas, 0, 0, width, height);

    // Get as blob for uploading later
    const blob = await new Promise<Blob | null>((resolve) => {
      outputCanvas.toBlob(resolve, "image/jpeg", 0.9);
    });

    // Get as data URL for preview
    const dataUrl = outputCanvas.toDataURL("image/jpeg", 0.9);

    wizard.updateProfile({
      banner: dataUrl,
      bannerBlob: blob,
    });
  }

  cancelCrop();
}

function removeBanner() {
  wizard.updateProfile({
    banner: null,
    bannerBlob: null,
    bannerOriginalBlob: null,
  });
}
</script>

<template>
  <div class="step-banner">
    <h2>Add a banner image</h2>

    <div class="banner-upload">
      <!-- Current banner or placeholder -->
      <div
        class="banner-preview"
        :class="{ 'has-image': wizard.profile.banner }"
      >
        <img
          v-if="wizard.profile.banner"
          :src="wizard.profile.banner"
          alt="Site banner"
        />
        <span v-else class="placeholder">
          <UiIcon name="Image" :size="18" aria-hidden="true" />
          <span>Banner image</span>
        </span>

        <div
          v-if="isBusy"
          class="loading-overlay"
          aria-hidden="true"
        >
          <div class="loading-pill">{{ isGeneratingBanner ? "Making your photo…" : "Loading…" }}</div>
        </div>

        <button
          v-if="wizard.profile.banner && wizard.profile.bannerOriginalBlob"
          class="crop-overlay"
          type="button"
          aria-label="Re-crop banner"
          @click="startRecropBanner"
        >
          ✂︎
        </button>
      </div>

      <div class="banner-actions">
        <label class="upload-btn">
          {{ wizard.profile.banner ? "Change" : "Upload" }}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            @change="handleFileSelect"
          />
        </label>

        <Button color="ghost" size="large" icon-only aria-label="Generate a banner of what you do" title="Generate a banner of what you do" :disabled="isBusy" @click="generateBanner"><UiIcon name="Sparkles" :size="20" /></Button>
        <Button color="ghost" size="large" icon-only aria-label="Random banner" title="Random banner" :disabled="isBusy" @click="loadRandomBanner"><UiIcon name="Shuffle" :size="20" /></Button>
        <Button v-if="wizard.profile.banner" color="ghost" size="large" icon-only aria-label="Remove banner" @click="removeBanner"><UiIcon name="Trash2" :size="20" /></Button>
      </div>

      <form v-if="askTrade" class="banner-trade" @submit.prevent="generateBanner">
        <label for="banner-trade">What do you do?</label>
        <div class="banner-trade__row">
          <input id="banner-trade" :value="wizard.profile.trade" type="text" maxlength="60" placeholder="e.g. Hairdresser" autocomplete="off" @input="wizard.updateProfile({ trade: ($event.target as HTMLInputElement).value })" />
          <Button type="submit" color="primary" :disabled="isBusy || !wizard.profile.trade.trim()">Generate</Button>
        </div>
      </form>

      <p v-if="randomBannerError" class="error-hint">{{ randomBannerError }}</p>
    </div>

    <!-- Cropper Modal -->
    <div v-if="showCropper" class="cropper-modal">
      <div class="cropper-container">
        <h3>{{ cropSpec.title }}</h3>
        <p v-if="cropSpec.hint" class="cropper-hint">{{ cropSpec.hint }}</p>

        <div class="cropper-wrapper">
          <Cropper
            ref="cropperRef"
            :src="tempImageUrl!"
            :stencil-props="{ aspectRatio: cropSpec.aspectRatio }"
            class="cropper"
          />
        </div>

        <div class="cropper-actions">
          <button class="btn secondary" @click="cancelCrop">Cancel</button>
          <button class="btn primary" @click="confirmCrop">Save</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.step-banner h2 {
  font-size: 28px;
  margin-bottom: 8px;
}

.banner-trade { display: grid; gap: 8px; width: 100%; max-width: 420px; margin-top: 12px; }
.banner-trade label { font-weight: 600; }
.banner-trade__row { display: flex; gap: 8px; }
.banner-trade__row input { flex: 1; min-width: 0; }

.banner-upload {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
}

.banner-preview {
  width: 100%;
  aspect-ratio: v-bind("cropSpec.aspectRatio");
  border-radius: 12px;
  background: var(--color-border);
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border: 3px dashed var(--color-border);
}

.banner-preview.has-image {
  border-style: solid;
  border-color: var(--color-text);
}

.banner-preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.crop-overlay {
  position: absolute;
  top: 10px;
  right: 10px;
  width: 38px;
  height: 38px;
  border-radius: 10px;
  border: none;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: 16px;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s ease;
}

.banner-preview.has-image:hover .crop-overlay {
  opacity: 1;
}

@media (hover: none) {
  .crop-overlay {
    opacity: 1;
  }
}

.placeholder {
  font-size: 16px;
  color: var(--color-text-muted);
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.loading-overlay {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: rgba(0, 0, 0, 0.25);
  pointer-events: none;
}

.loading-pill {
  background: rgba(0, 0, 0, 0.65);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  padding: 8px 12px;
  border-radius: 999px;
}

.banner-actions {
  display: flex;
  gap: 12px;
}

.upload-btn {
  padding: 12px 24px;
  background: var(--color-text);
  color: var(--color-bg);
  border-radius: 8px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: opacity 0.2s;
}

.upload-btn:hover {
  opacity: 0.9;
}

.upload-btn input {
  display: none;
}

.error-hint {
  font-size: 13px;
  color: #c62828;
  margin-top: -8px;
}

/* Cropper Modal */
.cropper-modal {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.8);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  z-index: 1000;
}

.cropper-container {
  background: var(--color-bg);
  border-radius: 16px;
  padding: 24px;
  width: 100%;
  max-width: 600px;
}

.cropper-container h3 {
  font-size: 20px;
  margin-bottom: 16px;
}

.cropper-hint {
  margin: -8px 0 16px;
  color: var(--color-text-muted);
  font-size: 14px;
}

.cropper-wrapper {
  height: 300px;
  background: #000;
  border-radius: 8px;
  overflow: hidden;
}

.cropper {
  height: 100%;
  width: 100%;
}

.cropper-actions {
  display: flex;
  gap: 12px;
  margin-top: 16px;
  justify-content: flex-end;
}

.btn {
  padding: 12px 24px;
  font-size: 14px;
  font-weight: 600;
  border: none;
  border-radius: 8px;
  cursor: pointer;
}

.btn.primary {
  background: var(--color-text);
  color: var(--color-bg);
}

.btn.secondary {
  background: var(--color-border);
  color: var(--color-text);
}
</style>
