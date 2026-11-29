<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { SkinViewer } from 'skinview3d'

const props = withDefaults(defineProps<{
  src: string
  width?: number
  height?: number
  showOuter?: boolean
  paintMode?: boolean
  faceMode?: boolean
  layer?: 'inner' | 'outer'
  paintColor?: string
  paintAlpha?: number
  paintErase?: boolean
}>(), {
  width: 240,
  height: 320,
  showOuter: true,
  paintMode: false,
  faceMode: false,
  layer: 'inner',
  paintColor: '#000000',
  paintAlpha: 255,
  paintErase: false,
})

const emit = defineEmits<{
  (e: 'paint', x: number, y: number): void
  (e: 'paint-start'): void
  (e: 'paint-end'): void
  (e: 'picked', face: string, rect: { x: number; y: number; w: number; h: number }): void
}>()

const canvas = ref<HTMLCanvasElement | null>(null)
let viewer: SkinViewer | null = null
let frame = 0
let seq = 0
let observer: ResizeObserver | null = null
let painting = false
let lastPaint: { x: number; y: number } | null = null
const raycaster = new THREE.Raycaster()

function loadSkin(src: string) {
  if (!viewer || !src) return
  const current = ++seq
  const img = new Image()
  img.onload = () => {
    if (!viewer || current !== seq) return
    viewer.loadSkin(img)
    viewer.playerObject.skin.setOuterLayerVisible(props.showOuter !== false)
    viewer.render()
  }
  img.src = src
}

function setInteraction() {
  if (!viewer) return
  const drawing = props.paintMode || props.faceMode
  viewer.controls.enabled = true
  viewer.controls.enablePan = false
  if (drawing) {
    // Left paints, right button orbits.
    viewer.controls.mouseButtons = {
      LEFT: undefined,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    }
  } else {
    viewer.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    }
  }
}

function hitFromEvent(event: PointerEvent) {
  if (!viewer || !canvas.value) return null
  const rect = canvas.value.getBoundingClientRect()
  const pointer = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  )
  raycaster.setFromCamera(pointer, viewer.camera as any)
  const hits = raycaster.intersectObject(viewer.playerObject as any, true)
  const valid = hits.filter((h) => h.uv && h.face)
  if (!valid.length) return null
  const layerOf = (object: any): string => {
    let current = object
    while (current && current !== viewer?.playerObject) {
      if (current.name === 'inner' || current.name === 'outer') return current.name
      current = current.parent
    }
    return ''
  }
  return valid.find((h) => layerOf(h.object) === props.layer) || valid[0]
}

function faceRect(hit: any): { x: number; y: number; w: number; h: number } {
  const geometry = hit.object.geometry
  const uv = geometry?.attributes?.uv
  const index = geometry?.index
  if (!uv) return { x: 0, y: 0, w: 8, h: 8 }
  const triangleStart = (hit.faceIndex ?? 0) * 3
  let start = triangleStart
  let count = 3
  const groups = geometry.groups || []
  for (const group of groups) {
    if (triangleStart >= group.start && triangleStart < group.start + group.count) {
      start = group.start
      count = group.count
      break
    }
  }
  let minU = 1, maxU = 0, minV = 1, maxV = 0
  const total = index ? Math.min(index.count, start + count) : start + count
  for (let i = start; i < total; i++) {
    const vertex = index ? index.getX(i) : i
    const u = uv.getX(vertex)
    const v = uv.getY(vertex)
    minU = Math.min(minU, u); maxU = Math.max(maxU, u)
    minV = Math.min(minV, v); maxV = Math.max(maxV, v)
  }
  const x = Math.max(0, Math.min(63, Math.round(minU * 64)))
  const y = Math.max(0, Math.min(63, Math.round((1 - maxV) * 64)))
  const w = Math.max(1, Math.min(64 - x, Math.round((maxU - minU) * 64)))
  const h = Math.max(1, Math.min(64 - y, Math.round((maxV - minV) * 64)))
  return { x, y, w, h }
}

function onPointerDown(event: PointerEvent) {
  if ((!props.paintMode && !props.faceMode) || event.button !== 0) return
  const hit = hitFromEvent(event)
  if (!hit || !hit.uv || !viewer) return
  event.preventDefault()
  if (props.faceMode) {
    const normal = hit.face!.normal.clone().transformDirection(hit.object.matrixWorld) as unknown as { x: number; y: number; z: number }
    const point = hit.point as unknown as { x: number; y: number; z: number }
    const dx = viewer.camera.position.x - point.x
    const dy = viewer.camera.position.y - point.y
    const dz = viewer.camera.position.z - point.z
    const distance = Math.max(1, Math.sqrt(dx * dx + dy * dy + dz * dz))
    viewer.camera.position.set(
      point.x + normal.x * distance,
      point.y + normal.y * distance,
      point.z + normal.z * distance,
    )
    viewer.controls.target.set(point.x, point.y, point.z)
    viewer.camera.lookAt(point.x, point.y, point.z)
    viewer.controls.update()
    const axes: Array<[string, number, number, number]> = [
      ['east', 1, 0, 0],
      ['west', -1, 0, 0],
      ['up', 0, 1, 0],
      ['down', 0, -1, 0],
      ['south', 0, 0, 1],
      ['north', 0, 0, -1],
    ]
    let best = 'east'
    let score = -Infinity
    for (const [name, x, y, z] of axes) {
      const s = normal.x * x + normal.y * y + normal.z * z
      if (s > score) { score = s; best = name }
    }
    emit('picked', best, faceRect(hit))
    return
  }
  painting = true
  lastPaint = null
  canvas.value?.setPointerCapture(event.pointerId)
  emit('paint-start')
  paintAt(hit.uv)
}

function drawPixel(x: number, y: number) {
  if (viewer) {
    const context = viewer.skinCanvas.getContext('2d')
    if (context) {
      if (props.paintErase) {
        context.clearRect(x, y, 1, 1)
      } else {
        const c = props.paintColor.replace('#', '')
        const r = parseInt(c.slice(0, 2), 16) || 0
        const g = parseInt(c.slice(2, 4), 16) || 0
        const b = parseInt(c.slice(4, 6), 16) || 0
        context.fillStyle = `rgba(${r}, ${g}, ${b}, ${((props.paintAlpha ?? 255) / 255).toFixed(3)})`
        context.fillRect(x, y, 1, 1)
      }
      const texture = (viewer as any).skinTexture
      if (texture) texture.needsUpdate = true
      viewer.render()
    }
  }
  emit('paint', x, y)
}

function paintAt(uv: THREE.Vector2) {
  const x = Math.max(0, Math.min(63, Math.floor(uv.x * 64)))
  const y = Math.max(0, Math.min(63, Math.floor((1 - uv.y) * 64)))
  if (lastPaint && (lastPaint.x !== x || lastPaint.y !== y)) {
    let x0 = lastPaint.x
    let y0 = lastPaint.y
    const dx = Math.abs(x - x0)
    const dy = -Math.abs(y - y0)
    const sx = x0 < x ? 1 : -1
    const sy = y0 < y ? 1 : -1
    let err = dx + dy
    while (x0 !== x || y0 !== y) {
      const e2 = 2 * err
      if (e2 >= dy) { err += dy; x0 += sx }
      if (e2 <= dx) { err += dx; y0 += sy }
      drawPixel(x0, y0)
    }
  } else {
    drawPixel(x, y)
  }
  lastPaint = { x, y }
}
function onPointerMove(event: PointerEvent) {
  if (!painting || !props.paintMode) return
  if ((event.buttons & 1) === 0) {
    painting = false
    lastPaint = null
    return
  }
  const hit = hitFromEvent(event)
  if (!hit || !hit.uv) return
  event.preventDefault()
  paintAt(hit.uv)
}

function onPointerUp(event: PointerEvent) {
  if (!painting) return
  painting = false
  lastPaint = null
  canvas.value?.releasePointerCapture(event.pointerId)
  emit('paint-end')
}

function create() {
  if (!canvas.value) return
  viewer = new SkinViewer({
    canvas: canvas.value,
    width: props.width,
    height: props.height,
    enableControls: true,
    zoom: 0.88,
  })
  viewer.background = null
  viewer.autoRotate = false
  viewer.playerObject.skin.setOuterLayerVisible(props.showOuter !== false)
  setInteraction()
  loadSkin(props.src)
  canvas.value.addEventListener('pointerdown', onPointerDown, true)
  canvas.value.addEventListener('pointermove', onPointerMove, true)
  canvas.value.addEventListener('pointerup', onPointerUp, true)
  canvas.value.addEventListener('pointercancel', onPointerUp, true)
  canvas.value.addEventListener('contextmenu', (e) => e.preventDefault())

  const tick = () => {
    frame = requestAnimationFrame(tick)
    if (viewer) {
      viewer.controls.update()
      viewer.render()
    }
  }
  tick()

  const host = canvas.value.parentElement
  if (host) {
    observer = new ResizeObserver(() => {
      if (!viewer || !host) return
      const w = Math.max(120, host.clientWidth)
      const h = Math.max(180, host.clientHeight)
      viewer.width = w
      viewer.height = h
      viewer.render()
    })
    observer.observe(host)
  }
}

watch(() => props.src, loadSkin)
watch(() => props.showOuter, (value) => {
  viewer?.playerObject.skin.setOuterLayerVisible(value !== false)
  viewer?.render()
})
watch(() => [props.paintMode, props.faceMode], setInteraction)
onMounted(create)
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  observer?.disconnect()
  if (canvas.value) {
    canvas.value.removeEventListener('pointerdown', onPointerDown, true)
    canvas.value.removeEventListener('pointermove', onPointerMove, true)
    canvas.value.removeEventListener('pointerup', onPointerUp, true)
    canvas.value.removeEventListener('pointercancel', onPointerUp, true)
  }
  viewer?.dispose()
  viewer = null
})
</script>

<template>
  <canvas ref="canvas" class="skin-preview-3d" aria-label="3D skin preview"></canvas>
</template>

<style scoped>
.skin-preview-3d {
  display: block;
  width: 100%;
  height: 100%;
  min-height: 220px;
  cursor: grab;
  touch-action: none;
}
.skin-preview-3d:active { cursor: grabbing; }
</style>
