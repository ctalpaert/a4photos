<template>
  <q-layout view="hHh lpR fFf">
    <q-header bordered class="bg-white">
      <EditorToolbar />
    </q-header>

    <q-page-container>
      <router-view />
    </q-page-container>
  </q-layout>
</template>

<script setup lang="ts">
import EditorToolbar from "@/components/editor/EditorToolbar.vue";
</script>
