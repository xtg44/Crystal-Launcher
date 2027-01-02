<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { seedMapVolume } from '../utils/tauri.ts'
import type { SeedVolume } from '../utils/tauri.ts'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  seed: string
  version: string
  dimension: number
}>()

const { t } = useI18n()

const host = ref<HTMLDivElement | null>(null)
const loading = ref(false)
const error = ref('')

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let controls: OrbitControls | null = null
let mesh: THREE.InstancedMesh | null = null
let geometry: THREE.BoxGeometry | null = null
let material: THREE.Material | null = null
let observer: ResizeObserver | null = null
let frame = 0

onMounted(() => {
  init()
  load()
})

onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  observer?.disconnect()
  disposeMesh()
  controls?.dispose()
  renderer?.dispose()
  renderer?.domElement.remove()
  renderer = null
  scene = null
  camera = null
  controls = null
})

watch(() => [props.seed, props.version, props.dimension], load)

async function load() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const vol = await seedMapVolume({
      seed: props.seed,
      version: props.version,
      dimension: props.dimension,
      centerX: 0,
      centerZ: 0,
      size: 96,
      step: 4,
    })
    build(vol)
  } catch (e: any) {
    error.value = typeof e === 'string' ? e : (e?.message || String(e))
  } finally {
    loading.value = false
  }
}

function disposeMesh() {
  if (mesh && scene) scene.remove(mesh)
  mesh?.dispose()
  geometry?.dispose()
  material?.dispose()
  mesh = null
  geometry = null
  material = null
}

function build(vol: SeedVolume) {
  if (!scene) return
  disposeMesh()

  const { width: w, depth: d, layers } = vol
  const stride = w * d
  // 只画「上下层群系不同」的位置，看起来是体素外壳而不是一坨实心方块
  const picks: number[] = []
  for (let layer = 0; layer < layers; layer++) {
    for (let i = 0; i < stride; i++) {
      const idx = layer * stride + i
      const below = idx + stride
      if (below >= vol.biomes.length || vol.biomes[below] !== vol.biomes[idx]) {
        picks.push(layer * stride + i)
      }
    }
  }

  geometry = new THREE.BoxGeometry(0.92, 0.62, 0.92)
  material = new THREE.MeshLambertMaterial({
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  })
  mesh = new THREE.InstancedMesh(geometry, material, picks.length)
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage)

  const matrix = new THREE.Matrix4()
  const color = new THREE.Color()
  const gap = 0.72

  picks.forEach((idx, n) => {
    const layer = Math.floor(idx / stride)
    const rest = idx - layer * stride
    const ix = rest % w
    const iz = Math.floor(rest / w)
    matrix.makeTranslation(
      ix - w / 2 + 0.5,
      (layer - layers / 2 + 0.5) * gap,
      iz - d / 2 + 0.5,
    )
    mesh!.setMatrixAt(n, matrix)
    const id = vol.biomes[idx]
    const rgb = id >= 0 ? vol.palette[id] : null
    color.setRGB(
      (rgb?.[0] ?? 40) / 255,
      (rgb?.[1] ?? 40) / 255,
      (rgb?.[2] ?? 40) / 255,
    )
    mesh!.setColorAt(n, color)
  })
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  scene.add(mesh)
  fitCamera(w, d, layers, gap)
}

function fitCamera(w: number, d: number, layers: number, gap: number) {
  if (!camera || !controls) return
  const size = Math.max(w, d, layers * gap)
  const distance = size * 1.6
  camera.position.set(size * 0.9, size * 1.1, size * 1.35)
  camera.near = Math.max(0.1, distance / 100)
  camera.far = distance * 10
  camera.updateProjectionMatrix()
  controls.target.set(0, 0, 0)
  controls.minDistance = size * 0.4
  controls.maxDistance = size * 6
  controls.update()
}

function init() {
  const el = host.value
  if (!el) return
  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(45, 1, 0.1, 5000)
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setClearColor(0x0f1115, 1)
  el.appendChild(renderer.domElement)

  scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7380, 1.6))
  const key = new THREE.DirectionalLight(0xffffff, 1.2)
  key.position.set(1.2, 2, 1.4)
  scene.add(key)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08

  const resize = () => {
    if (!renderer || !camera || !host.value) return
    const cw = Math.max(1, host.value.clientWidth)
    const ch = Math.max(1, host.value.clientHeight)
    renderer.setSize(cw, ch)
    camera.aspect = cw / ch
    camera.updateProjectionMatrix()
  }
  observer = new ResizeObserver(resize)
  observer.observe(el)
  resize()

  const tick = () => {
    frame = requestAnimationFrame(tick)
    controls?.update()
    if (renderer && scene && camera) renderer.render(scene, camera)
  }
  tick()
}
</script>

<template>
  <div class="seed-3d">
    <div ref="host" class="seed-3d-canvas" />
    <div v-if="loading" class="seed-3d-overlay">{{ t('app.seedMap.generating3d') }}</div>
    <div v-else-if="error" class="seed-3d-overlay error">{{ error }}</div>
    <div v-else class="seed-3d-tip">{{ t('app.seedMap.view3dHint') }}</div>
  </div>
</template>

<style scoped>
.seed-3d {
  position: absolute;
  inset: 0;
}

.seed-3d-canvas {
  width: 100%;
  height: 100%;
}

.seed-3d-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 17, 21, 0.72);
  color: var(--label-color, #9a9aa2);
  font-size: 12px;
}

.seed-3d-overlay.error {
  color: #e0736a;
}

.seed-3d-tip {
  position: absolute;
  left: 10px;
  bottom: 8px;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.5);
  pointer-events: none;
}
</style>
