<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import LitematicaView from './LitematicaView.vue'

const props = defineProps<{ tab?: 'map' | 'litematica' | null }>()
const { t } = useI18n()

const title = computed(() =>
  props.tab === 'litematica' ? t('app.navLabLitematica') : t('app.navLabMap'),
)
</script>

<template>
  <div class="lab-view">
    <header class="lab-header">
      <h1 class="lab-title">{{ title }}</h1>
    </header>
    <div class="lab-body" :class="{ 'lab-body-fill': props.tab === 'litematica' }">
      <LitematicaView v-if="props.tab === 'litematica'" />
      <p v-else class="lab-empty">{{ t('lab.mapComingSoon') }}</p>
    </div>
  </div>
</template>

<style scoped>
.lab-view {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.lab-header {
  padding: 20px 24px 12px;
  border-bottom: 1px solid var(--border-color, #2d2d44);
}

.lab-title {
  margin: 0;
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 22px;
  font-weight: 600;
  color: var(--text-color, #ffffff);
}

.lab-body {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 0;
}

.lab-body-fill {
  align-items: stretch;
  justify-content: stretch;
  overflow: hidden;
}

.lab-empty {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', SimHei, Arial, Helvetica, sans-serif;
  font-size: 14px;
  color: var(--label-color, #6e6e73);
  opacity: 0.8;
}
</style>