<script setup lang="ts">
import { ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { cleanSvg } from '../utils/svg.ts'
import type { ModpackRemoteRequest } from '../utils/tauri.ts'
import GameVersionView from './GameVersionView.vue'
import ModView from './ModView.vue'
import ModpackView from './ModpackView.vue'
import ResourcePackView from './ResourcePackView.vue'
import ShaderPackView from './ShaderPackView.vue'
import MapView from './MapView.vue'
import minecraftRaw from '../assets/icons/minecraft.svg?raw'
import modRaw from '../assets/icons/mod.svg?raw'
import modpackRaw from '../assets/icons/modpack.svg?raw'
import resourcepacksRaw from '../assets/icons/resourcepacks.svg?raw'
import shaderpackRaw from '../assets/icons/shaderpack.svg?raw'
import mapRaw from '../assets/icons/map.svg?raw'

const { t } = useI18n()

const minecraftSvg = cleanSvg(minecraftRaw)
const modSvg = cleanSvg(modRaw)
const modpackSvg = cleanSvg(modpackRaw)
const resourcepacksSvg = cleanSvg(resourcepacksRaw)
const shaderpackSvg = cleanSvg(shaderpackRaw)
const mapSvg = cleanSvg(mapRaw)

const emit = defineEmits<{
  (event: 'download-request', version: string): void
  (event: 'install-modpack', payload: string | ModpackRemoteRequest): void
}>()

const activeSection = ref<'game' | 'mod' | 'modpack' | 'resourcePack' | 'shaderPack' | 'map'>('game')

const activeIndex = computed(() => {
  switch (activeSection.value) {
    case 'game': return 0
    case 'mod': return 1
    case 'modpack': return 2
    case 'resourcePack': return 3
    case 'shaderPack': return 4
    default: return 5
  }
})
</script>

<template>
  <div class="download-layout">
    <aside class="section-nav">
      <div class="section-indicator" :style="{ transform: `translateY(${activeIndex * 62 + 9}px)` }"></div>
      <button
        class="section-item"
        :class="{ active: activeSection === 'game' }"
        @click="activeSection = 'game'"
      >
        <span class="section-icon" v-html="minecraftSvg"></span>
        <span class="section-label">{{ t('download.sectionGame') }}</span>
      </button>
      <button
        class="section-item"
        :class="{ active: activeSection === 'mod' }"
        @click="activeSection = 'mod'"
      >
        <span class="section-icon" v-html="modSvg"></span>
        <span class="section-label">{{ t('download.sectionMod') }}</span>
      </button>
      <button
        class="section-item"
        :class="{ active: activeSection === 'modpack' }"
        @click="activeSection = 'modpack'"
      >
        <span class="section-icon" v-html="modpackSvg"></span>
        <span class="section-label">{{ t('download.sectionModpack') }}</span>
      </button>
      <button
        class="section-item"
        :class="{ active: activeSection === 'resourcePack' }"
        @click="activeSection = 'resourcePack'"
      >
        <span class="section-icon" v-html="resourcepacksSvg"></span>
        <span class="section-label">{{ t('download.sectionResourcePack') }}</span>
      </button>
      <button
        class="section-item"
        :class="{ active: activeSection === 'shaderPack' }"
        @click="activeSection = 'shaderPack'"
      >
        <span class="section-icon" v-html="shaderpackSvg"></span>
        <span class="section-label">{{ t('download.sectionShaderPack') }}</span>
      </button>
      <button
        class="section-item"
        :class="{ active: activeSection === 'map' }"
        @click="activeSection = 'map'"
      >
        <span class="section-icon" v-html="mapSvg"></span>
        <span class="section-label">{{ t('download.sectionMap') }}</span>
      </button>
    </aside>

    <div v-if="activeSection === 'game'" class="mod-section">
      <GameVersionView @download-request="emit('download-request', $event)" />
    </div>
    <div v-else-if="activeSection === 'mod'" class="mod-section">
      <ModView @install-modpack="emit('install-modpack', $event)" />
    </div>
    <div v-else-if="activeSection === 'modpack'" class="mod-section">
      <ModpackView @install-modpack="$emit('install-modpack', $event)" />
    </div>
    <div v-else-if="activeSection === 'resourcePack'" class="mod-section">
      <ResourcePackView />
    </div>
    <div v-else-if="activeSection === 'shaderPack'" class="mod-section">
      <ShaderPackView />
    </div>
    <div v-else class="mod-section">
      <MapView />
    </div>
  </div>
</template>

<style scoped>
.download-layout {
  width: 100%;
  height: 100%;
  display: flex;
  overflow: hidden;
}

/* ===== 分类导航（保持原来的图标栏风格） ===== */
.section-nav {
  width: 60px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 8px 0 0;
  border-right: 1px solid var(--border-color);
  box-sizing: border-box;
  position: relative;
}
.section-indicator {
  position: absolute;
  top: 0;
  left: 5px;
  width: 50px;
  height: 50px;
  border-radius: 10px;
  background: var(--indicator-bg);
  transition: transform 260ms cubic-bezier(0.2, 0.8, 0.2, 1);
  pointer-events: none;
}
.section-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 50px;
  height: 58px;
  margin-bottom: 4px;
  padding: 0;
  border: none;
  border-radius: 10px;
  background: none;
  cursor: pointer;
  position: relative;
  z-index: 1;
  color: var(--text-color);
  transition: transform 120ms ease, background-color 140ms ease;
}
.section-item:hover {
  background: var(--row-hover);
}
.section-item:active {
  transform: scale(0.96);
}
.section-item:focus-visible {
  outline: 2px solid var(--accent-color);
  outline-offset: -2px;
}
.section-icon {
  width: 24px;
  height: 24px;
  display: block;
  color: var(--text-color);
}
.section-icon svg {
  width: 100%;
  height: 100%;
  display: block;
}
.section-label {
  font-family: Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 10px;
  line-height: 13px;
  color: var(--text-color);
  opacity: 0.68;
  white-space: nowrap;
  margin-top: 2px;
}
.section-item.active .section-label {
  opacity: 1;
  font-weight: 500;
}

.mod-section {
  flex: 1 1 0;
  width: 0;
  min-width: 0;
  display: flex;
  padding: 10px 17px;
  box-sizing: border-box;
}

@media (prefers-reduced-motion: reduce) {
  .section-indicator {
    transition: none;
  }
  .section-item:active {
    transform: none;
  }
}
</style>
