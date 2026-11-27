<template>
  <div class="fullscreen text-center q-pa-md flex flex-center">
    <div>
      <div class="text-h4">{{ t("notFound.title") }}</div>
      <q-btn
        class="q-mt-lg"
        color="primary"
        unelevated
        to="/"
        :label="t('notFound.home')"
        no-caps
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from "vue-i18n";

const { t } = useI18n();
</script>
