<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { BlockTextures } from '../utils/tauri.ts'

export interface Voxel {
  x: number
  y: number
  z: number
  color: number
  block: number
}

const props = defineProps<{
  voxels: Voxel[]
  size: [number, number, number]
  palette: string[]
  textures: Record<string, BlockTextures>
}>()

const host = ref<HTMLDivElement | null>(null)
let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let controls: OrbitControls | null = null
let meshes: THREE.InstancedMesh[] = []
let geometries: THREE.BoxGeometry[] = []
let materials: THREE.Material[] = []
let textures: THREE.Texture[] = []
let frame = 0
let observer: ResizeObserver | null = null
const loader = new THREE.TextureLoader()

function colorFromArgb(value: number): THREE.Color {
  const v = value >>> 0
  return new THREE.Color(((v >>> 16) & 255) / 255, ((v >>> 8) & 255) / 255, (v & 255) / 255)
}

function loadTexture(url: string): THREE.Texture | null {
  if (!url) return null
  const texture = loader.load(url)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.magFilter = THREE.NearestFilter
  texture.minFilter = THREE.NearestMipmapLinearFilter
  texture.anisotropy = 4
  textures.push(texture)
  return texture
}

function makeMaterial(texture: THREE.Texture | null, fallback: number): THREE.MeshLambertMaterial {
  if (texture) {
    return new THREE.MeshLambertMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.05,
      side: THREE.FrontSide,
    })
  }
  return new THREE.MeshLambertMaterial({ color: colorFromArgb(fallback) })
}

function clearMeshes() {
  if (scene) {
    for (const mesh of meshes) scene.remove(mesh)
  }
  for (const mesh of meshes) mesh.dispose()
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) material.dispose()
  for (const texture of textures) texture.dispose()
  meshes = []
  geometries = []
  materials = []
  textures = []
}

function rebuild() {
  if (!scene || !camera || !controls) return
  clearMeshes()
  const { voxels, size, palette, textures: textureMap } = props
  if (!voxels.length) {
    controls.target.set(0, 0, 0)
    camera.position.set(18, 16, 22)
    controls.update()
    return
  }

  const byBlock = new Map<number, Voxel[]>()
  for (const voxel of voxels) {
    const list = byBlock.get(voxel.block)
    if (list) list.push(voxel)
    else byBlock.set(voxel.block, [voxel])
  }

  const sx = Math.max(1, size[0])
  const sz = Math.max(1, size[2])
  const matrix = new THREE.Matrix4()

  for (const [blockIndex, list] of byBlock) {
    const blockName = palette[blockIndex] ?? ''
    const textureSet = textureMap[blockName]
    const geometry = new THREE.BoxGeometry(0.96, 0.96, 0.96)
    geometries.push(geometry)

    let material: THREE.Material | THREE.Material[]
    if (textureSet && (textureSet.side || textureSet.top || textureSet.bottom)) {
      const sideTex = loadTexture(textureSet.side || textureSet.top || textureSet.bottom)
      const topTex = loadTexture(textureSet.top || textureSet.side || textureSet.bottom)
      const bottomTex = loadTexture(textureSet.bottom || textureSet.side || textureSet.top)
      const side = makeMaterial(sideTex, list[0].color)
      const top = makeMaterial(topTex, list[0].color)
      const bottom = makeMaterial(bottomTex, list[0].color)
      materials.push(side, top, bottom)
      // BoxGeometry groups: +X, -X, +Y, -Y, +Z, -Z
      material = [side, side, top, bottom, side, side]
    } else {
      const fallback = makeMaterial(null, list[0].color)
      materials.push(fallback)
      material = fallback
    }

    const mesh = new THREE.InstancedMesh(geometry, material, list.length)
    for (let i = 0; i < list.length; i++) {
      const v = list[i]
      matrix.makeTranslation(v.x - sx / 2 + 0.5, v.y + 0.5, v.z - sz / 2 + 0.5)
      mesh.setMatrixAt(i, matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
    meshes.push(mesh)
    scene.add(mesh)
  }

  const box = new THREE.Box3()
  for (const mesh of meshes) box.expandByObject(mesh)
  const center = box.getCenter(new THREE.Vector3())
  const dims = box.getSize(new THREE.Vector3())
  const maxDim = Math.max(dims.x, dims.y, dims.z, 1)
  const distance = (maxDim / (2 * Math.tan((camera.fov * Math.PI) / 360))) * 1.55
  controls.target.copy(center)
  camera.position.set(center.x + distance * 0.72, center.y + distance * 0.62, center.z + distance)
  camera.near = Math.max(0.05, distance / 100)
  camera.far = distance * 20
  camera.updateProjectionMatrix()
  controls.minDistance = Math.max(2, maxDim * 0.45)
  controls.maxDistance = Math.max(30, maxDim * 8)
  controls.update()
}

function init() {
  if (!host.value) return
  const el = host.value
  scene = new THREE.Scene()
  scene.background = null

  camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2000)
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setClearColor(0x000000, 0)
  el.appendChild(renderer.domElement)

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8193a2, 1.55))
  const key = new THREE.DirectionalLight(0xffffff, 1.45)
  key.position.set(1.4, 2.2, 1.6)
  scene.add(key)
  const fill = new THREE.DirectionalLight(0xdfeaf2, 0.5)
  fill.position.set(-1.5, 0.8, -1.2)
  scene.add(fill)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.enablePan = true
  controls.target.set(0, 0, 0)

  const resize = () => {
    if (!renderer || !camera || !host.value) return
    const w = Math.max(1, host.value.clientWidth)
    const h = Math.max(1, host.value.clientHeight)
    renderer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  observer = new ResizeObserver(resize)
  observer.observe(el)
  resize()
  rebuild()

  const tick = () => {
    frame = requestAnimationFrame(tick)
    controls?.update()
    if (renderer && scene && camera) renderer.render(scene, camera)
  }
  tick()
}

watch(() => [props.voxels, props.palette, props.textures], rebuild, { deep: false })
onMounted(init)
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  observer?.disconnect()
  clearMeshes()
  controls?.dispose()
  renderer?.dispose()
  renderer?.domElement.remove()
  renderer = null
  scene = null
  camera = null
  controls = null
})
</script>

<template>
  <div ref="host" class="litematica-3d" role="img" aria-label="Minecraft schematic 3D preview"></div>
</template>

<style scoped>
.litematica-3d {
  width: 100%;
  height: 100%;
  min-height: 320px;
  overflow: hidden;
}
</style>
