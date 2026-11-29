<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { SkinViewer } from 'skinview3d'
import * as THREE from 'three'

const props = withDefaults(defineProps<{
  src: string
  size?: number
}>(), {
  size: 90,
})

const canvas = ref<HTMLCanvasElement | null>(null)
let viewer: SkinViewer | null = null
let loadSeq = 0

function applyHeadOnlyLayout() {
  if (!viewer) return
  const skin = viewer.playerObject.skin
  // 只保留头部（含 3D 外层帽子）；身体、手臂、腿、披风都不参与渲染。
  skin.body.visible = false
  skin.rightArm.visible = false
  skin.leftArm.visible = false
  skin.rightLeg.visible = false
  skin.leftLeg.visible = false
  skin.head.visible = true
  viewer.playerObject.cape.visible = false
  viewer.playerObject.elytra.visible = false
  viewer.playerObject.ears.visible = false

  // 用头部包围盒算中心和距离，避免不同模型/帽子层把画面顶出画布。
  viewer.camera.fov = 38
  const box = new THREE.Box3().setFromObject(skin.head)
  const center = box.getCenter(new THREE.Vector3())
  const dims = box.getSize(new THREE.Vector3())
  const dist = ((dims.y / 2) / Math.tan((38 / 180 * Math.PI) / 2)) * 1.12
  viewer.controls.target.copy(center)
  viewer.camera.position.set(center.x, center.y, center.z + dist)
  viewer.controls.update()
  viewer.camera.lookAt(center)
  viewer.autoRotate = false
  viewer.controls.enabled = false
  viewer.render()
}

function loadSkin(src: string) {
  if (!viewer || !src) return
  const seq = ++loadSeq
  // 用 <img> 自己加载，再把 HTMLImageElement 交给 skinview3d。
  // 这样不依赖 TextureLoader 的 CORS 处理，asset:// 本地皮肤也能正常用。
  const img = new Image()
  img.onload = () => {
    if (seq !== loadSeq || !viewer) return
    viewer.loadSkin(img)
    applyHeadOnlyLayout()
  }
  img.onerror = () => {
    // 皮肤加载失败时保持透明画布，不阻塞主页
  }
  img.src = src
}

function createViewer() {
  if (!canvas.value) return
  viewer = new SkinViewer({
    canvas: canvas.value,
    width: props.size,
    height: props.size,
    enableControls: false,
  })
  viewer.background = null
  viewer.autoRotate = false
  viewer.controls.enabled = false
  loadSkin(props.src)
}

onMounted(createViewer)

watch(() => props.src, (src) => {
  loadSkin(src)
})

watch(() => props.size, (size) => {
  if (!viewer) return
  viewer.width = size
  viewer.height = size
  applyHeadOnlyLayout()
})

onBeforeUnmount(() => {
  viewer?.dispose()
  viewer = null
})
</script>

<template>
  <canvas ref="canvas" class="skin-head" role="img" aria-label="Minecraft skin head"></canvas>
</template>

<style scoped>
.skin-head {
  display: block;
  border-radius: 12px;
  image-rendering: pixelated;
  background: var(--button-bg);
}
</style>
