<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { BlockModel, BlockTextures } from '../utils/tauri.ts'

export interface Voxel {
  x: number
  y: number
  z: number
  color: number
  block: number
}

interface Part {
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
}

interface FaceBuilder {
  positions: number[]
  normals: number[]
  uvs: number[]
  indices: number[]
}

const props = defineProps<{
  voxels: Voxel[]
  size: [number, number, number]
  palette: string[]
  paletteProperties: Array<Record<string, string>>
  textures: Record<string, BlockTextures>
  models: Array<BlockModel | null>
}>()

const host = ref<HTMLDivElement | null>(null)
let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let controls: OrbitControls | null = null
let objects: THREE.Object3D[] = []
let geometries: THREE.BufferGeometry[] = []
let materials: THREE.Material[] = []
let textureList: THREE.Texture[] = []
let frame = 0
let observer: ResizeObserver | null = null
const loader = new THREE.TextureLoader()

function colorFromArgb(value: number): THREE.Color {
  const v = value >>> 0
  return new THREE.Color(((v >>> 16) & 255) / 255, ((v >>> 8) & 255) / 255, (v & 255) / 255)
}

function fullPart(): Part[] {
  return [{ x: 0, y: 0, z: 0, w: 1, h: 1, d: 1 }]
}

function slabPart(props: Record<string, string>): Part[] {
  const type = props.type || props.half || 'bottom'
  if (type === 'double') return fullPart()
  return [{ x: 0, y: type === 'top' ? 0.5 : 0, z: 0, w: 1, h: 0.5, d: 1 }]
}

function stairsParts(props: Record<string, string>): Part[] {
  const facing = props.facing || 'north'
  const top = (props.half || 'bottom') === 'top'
  const baseY = top ? 0.5 : 0
  const stepY = top ? 0 : 0.5
  const step = { x: 0, y: stepY, z: 0, w: 1, h: 0.5, d: 0.5 }
  if (facing === 'south') step.z = 0.5
  if (facing === 'east') {
    step.x = 0.5
    step.w = 0.5
    step.d = 1
  }
  if (facing === 'west') {
    step.w = 0.5
    step.d = 1
  }
  return [
    { x: 0, y: baseY, z: 0, w: 1, h: 0.5, d: 1 },
    step,
  ]
}

function thinBox(y: number, h: number): Part[] {
  return [{ x: 0, y, z: 0, w: 1, h, d: 1 }]
}

function shapeParts(name: string, props: Record<string, string>): Part[] {
  const n = name.replace(/^minecraft:/, '')
  if (n.endsWith('_slab')) return slabPart(props)
  if (n.endsWith('_stairs')) return stairsParts(props)
  if (n === 'snow') {
    const layers = Math.max(1, Math.min(8, Number(props.layers || 1)))
    return thinBox(0, layers / 8)
  }
  if (n.endsWith('_carpet')) return thinBox(0, 0.0625)
  if (n.endsWith('_pressure_plate')) return [{ x: 0.0625, y: 0, z: 0.0625, w: 0.875, h: 0.0625, d: 0.875 }]
  if (n.endsWith('_trapdoor')) return thinBox((props.half || 'bottom') === 'top' ? 0.8125 : 0, 0.1875)
  if (n.endsWith('_door')) {
    const eastWest = (props.facing || 'north') === 'east' || (props.facing || 'north') === 'west'
    const open = props.open === 'true'
    if (eastWest) return [{ x: open ? 0 : 0.375, y: 0, z: 0, w: 0.25, h: 1, d: 1 }]
    return [{ x: 0, y: 0, z: open ? 0 : 0.375, w: 1, h: 1, d: 0.25 }]
  }
  if (n.endsWith('_button')) return [{ x: 0.3125, y: 0.375, z: 0.3125, w: 0.375, h: 0.25, d: 0.375 }]
  if (n.endsWith('_fence') || n.endsWith('_wall') || n.endsWith('_fence_gate')) {
    return [{ x: 0.375, y: 0, z: 0.375, w: 0.25, h: 1, d: 0.25 }]
  }
  if (n === 'redstone_wire') {
    const parts: Part[] = [{ x: 0.375, y: 0, z: 0.375, w: 0.25, h: 0.0625, d: 0.25 }]
    if (props.east && props.east !== 'none') parts.push({ x: 0.5, y: 0, z: 0.375, w: 0.5, h: 0.0625, d: 0.25 })
    if (props.west && props.west !== 'none') parts.push({ x: 0, y: 0, z: 0.375, w: 0.5, h: 0.0625, d: 0.25 })
    if (props.south && props.south !== 'none') parts.push({ x: 0.375, y: 0, z: 0.5, w: 0.25, h: 0.0625, d: 0.5 })
    if (props.north && props.north !== 'none') parts.push({ x: 0.375, y: 0, z: 0, w: 0.25, h: 0.0625, d: 0.5 })
    return parts
  }
  if (n === 'redstone_torch' || n === 'redstone_wall_torch') {
    return [
      { x: 0.4375, y: 0, z: 0.4375, w: 0.125, h: 0.625, d: 0.125 },
      { x: 0.375, y: 0.5625, z: 0.375, w: 0.25, h: 0.25, d: 0.25 },
    ]
  }
  if (n === 'torch' || n === 'wall_torch' || n === 'soul_torch' || n === 'soul_wall_torch') {
    return [
      { x: 0.4375, y: 0, z: 0.4375, w: 0.125, h: 0.625, d: 0.125 },
      { x: 0.375, y: 0.5625, z: 0.375, w: 0.25, h: 0.25, d: 0.25 },
    ]
  }
  if (n === 'repeater' || n === 'comparator') {
    return [
      { x: 0, y: 0, z: 0, w: 1, h: 0.125, d: 1 },
      { x: 0.375, y: 0.125, z: 0.1875, w: 0.25, h: 0.25, d: 0.125 },
      { x: 0.375, y: 0.125, z: 0.6875, w: 0.25, h: 0.25, d: 0.125 },
    ]
  }
  if (n.endsWith('_bed')) {
    return [
      { x: 0, y: 0, z: 0, w: 1, h: 0.5625, d: 1 },
      { x: 0.0625, y: 0.5625, z: 0.0625, w: 0.875, h: 0.0625, d: 0.875 },
    ]
  }
  if (n === 'hopper') {
    return [
      { x: 0, y: 0, z: 0, w: 0.25, h: 0.625, d: 0.25 },
      { x: 0.1875, y: 0.625, z: 0.1875, w: 0.625, h: 0.375, d: 0.625 },
      { x: 0.3125, y: 0.9375, z: 0.3125, w: 0.375, h: 0.0625, d: 0.375 },
    ]
  }
  if (n === 'chest' || n.endsWith('_chest')) {
    return [{ x: 0.0625, y: 0, z: 0.0625, w: 0.875, h: 0.875, d: 0.875 }]
  }
  if (n === 'lever') {
    return [
      { x: 0.3125, y: 0, z: 0.3125, w: 0.375, h: 0.125, d: 0.375 },
      { x: 0.4375, y: 0.125, z: 0.4375, w: 0.125, h: 0.5, d: 0.125 },
    ]
  }
  if (n === 'lightning_rod') {
    return [{ x: 0.375, y: 0, z: 0.375, w: 0.25, h: 1, d: 0.25 }]
  }
  if (n.endsWith('_wall_sign') || n === 'oak_sign' || n.endsWith('_sign')) {
    return [{ x: 0, y: 0.375, z: 0.4375, w: 1, h: 0.5, d: 0.125 }]
  }
  if (n === 'rail' || n.endsWith('_rail') || n.endsWith('_rails')) return thinBox(0, 0.0625)
  if (n === 'ladder' || n === 'chain') return [{ x: 0.4375, y: 0, z: 0.4375, w: 0.125, h: 1, d: 0.125 }]
  return fullPart()
}

function isFullCube(name: string, props: Record<string, string>): boolean {
  if (name.endsWith('_slab') || name.endsWith('_stairs') || name === 'snow') return false
  if (name.endsWith('_carpet') || name.endsWith('_pressure_plate') || name.endsWith('_trapdoor')) return false
  if (name.endsWith('_door') || name.endsWith('_button') || name.endsWith('_fence') || name.endsWith('_wall')) return false
  if (name.endsWith('_fence_gate') || name === 'redstone_wire' || name === 'redstone_torch') return false
  if (name === 'redstone_wall_torch' || name === 'torch' || name === 'wall_torch') return false
  if (name === 'soul_torch' || name === 'soul_wall_torch' || name === 'repeater' || name === 'comparator') return false
  if (name === 'rail' || name.endsWith('_rail') || name === 'ladder' || name === 'chain') return false
  if (name.endsWith('_bed') || name === 'hopper' || name === 'chest' || name.endsWith('_chest')) return false
  if (name === 'lever' || name === 'lightning_rod' || name.endsWith('_sign')) return false
  return shapeParts(name, props).length === 1
}

function blockTint(name: string, face: 'top' | 'side' | 'bottom'): number | null {
  const n = name.replace(/^minecraft:/, '')
  if (n === 'redstone_wire') return 0xff2a00
  if (n === 'water') return 0x3f76e4
  if (n === 'grass_block' && face === 'top') return 0x79b74a
  if (n.endsWith('_leaves') || n === 'vine' || n === 'lily_pad') return 0x5a9e42
  return null
}

function loadTexture(url: string): THREE.Texture | null {
  if (!url) return null
  const texture = loader.load(url)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.magFilter = THREE.NearestFilter
  texture.minFilter = THREE.NearestFilter
  texture.generateMipmaps = false
  textureList.push(texture)
  return texture
}

function materialFrom(
  texture: THREE.Texture | null,
  fallback: number,
  tint: number | null = null,
): THREE.MeshLambertMaterial {
  if (texture) {
    const material = new THREE.MeshLambertMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.05,
      side: THREE.FrontSide,
    })
    if (tint !== null) material.color.setHex(tint)
    return material
  }
  return new THREE.MeshLambertMaterial({ color: colorFromArgb(fallback) })
}

function faceBuilder(): FaceBuilder {
  return { positions: [], normals: [], uvs: [], indices: [] }
}

function pushFace(
  builder: FaceBuilder,
  x: number,
  y: number,
  z: number,
  dir: number,
) {
  // Cube spans [x, x+1] × [y, y+1] × [z, z+1].
  const q = [
    [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], // +X
    [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]], // -X
    [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]], // +Y
    [[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]], // -Y
    [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]], // +Z
    [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], // -Z
  ][dir]
  const n = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]][dir]
  const base = builder.positions.length / 3
  for (let i = 0; i < 4; i++) {
    builder.positions.push(x + q[i][0], y + q[i][1], z + q[i][2])
    builder.normals.push(n[0], n[1], n[2])
    builder.uvs.push(i === 0 || i === 3 ? 0 : 1, i < 2 ? 1 : 0)
  }
  builder.indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
}

function buildGeometry(builder: FaceBuilder): THREE.BufferGeometry | null {
  if (!builder.indices.length) return null
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(builder.positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(builder.normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(builder.uvs, 2))
  geometry.setIndex(builder.indices)
  geometry.computeBoundingSphere()
  geometries.push(geometry)
  return geometry
}

function clearMeshes() {
  if (scene) {
    for (const object of objects) scene.remove(object)
  }
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) material.dispose()
  for (const texture of textureList) texture.dispose()
  objects = []
  geometries = []
  materials = []
  textureList = []
}

function addMergedCube(
  name: string,
  list: Voxel[],
  occupancy: Set<string>,
  sx: number,
  sz: number,
  textureSet: BlockTextures | undefined,
  color: number,
) {
  const topBuilder = faceBuilder()
  const sideBuilder = faceBuilder()
  const bottomBuilder = faceBuilder()
  const dirs: Array<[number, number, number, number, 'top' | 'side' | 'bottom']> = [
    [1, 0, 0, 0, 'side'],
    [-1, 0, 0, 1, 'side'],
    [0, 1, 0, 2, 'top'],
    [0, -1, 0, 3, 'bottom'],
    [0, 0, 1, 4, 'side'],
    [0, 0, -1, 5, 'side'],
  ]
  for (const v of list) {
    for (const [dx, dy, dz, dir, kind] of dirs) {
      if (occupancy.has(`${v.x + dx},${v.y + dy},${v.z + dz}`)) continue
      const builder = kind === 'top' ? topBuilder : kind === 'bottom' ? bottomBuilder : sideBuilder
      pushFace(builder, v.x - sx / 2, v.y, v.z - sz / 2, dir)
    }
  }
  const specs: Array<[FaceBuilder, 'top' | 'side' | 'bottom']> = [
    [sideBuilder, 'side'],
    [topBuilder, 'top'],
    [bottomBuilder, 'bottom'],
  ]
  for (const [builder, kind] of specs) {
    const geometry = buildGeometry(builder)
    if (!geometry) continue
    const url = textureSet ? textureSet[kind] || textureSet.side || textureSet.top || textureSet.bottom : ''
    const material = materialFrom(loadTexture(url), color, blockTint(name, kind))
    materials.push(material)
    const mesh = new THREE.Mesh(geometry, material)
    objects.push(mesh)
    scene?.add(mesh)
  }
}

function addInstancedParts(
  name: string,
  list: Voxel[],
  parts: Part[],
  textureSet: BlockTextures | undefined,
  color: number,
  sx: number,
  sz: number,
) {
  for (const part of parts) {
    const geometry = new THREE.BoxGeometry(part.w, part.h, part.d)
    geometries.push(geometry)
    let material: THREE.Material | THREE.Material[]
    if (textureSet && (textureSet.side || textureSet.top || textureSet.bottom)) {
      const side = materialFrom(loadTexture(textureSet.side || textureSet.top || textureSet.bottom), color, blockTint(name, 'side'))
      const top = materialFrom(loadTexture(textureSet.top || textureSet.side || textureSet.bottom), color, blockTint(name, 'top'))
      const bottom = materialFrom(loadTexture(textureSet.bottom || textureSet.side || textureSet.top), color, blockTint(name, 'bottom'))
      materials.push(side, top, bottom)
      material = [side, side, top, bottom, side, side]
    } else {
      const fallback = materialFrom(null, color)
      materials.push(fallback)
      material = fallback
    }
    const mesh = new THREE.InstancedMesh(geometry, material, list.length)
    const matrix = new THREE.Matrix4()
    for (let i = 0; i < list.length; i++) {
      const v = list[i]
      matrix.makeTranslation(
        v.x - sx / 2 + 0.5 + (part.x + part.w / 2 - 0.5),
        v.y + 0.5 + (part.y + part.h / 2 - 0.5),
        v.z - sz / 2 + 0.5 + (part.z + part.d / 2 - 0.5),
      )
      mesh.setMatrixAt(i, matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
    objects.push(mesh)
    scene?.add(mesh)
  }
}

function addModel(
  name: string,
  list: Voxel[],
  model: BlockModel,
  textureSet: BlockTextures | undefined,
  color: number,
  sx: number,
  sz: number,
) {
  for (const element of model.elements) {
    const [fx, fy, fz] = element.from
    const [tx, ty, tz] = element.to
    const w = Math.max(0.0001, (tx - fx) / 16)
    const h = Math.max(0.0001, (ty - fy) / 16)
    const d = Math.max(0.0001, (tz - fz) / 16)
    const geometry = new THREE.BoxGeometry(w, h, d)
    geometries.push(geometry)
    const faceNames = ['east', 'west', 'up', 'down', 'south', 'north']
    const mats = faceNames.map((face) => {
      const url = element.faces[face]?.texture
      const kind = face === 'up' ? 'top' : face === 'down' ? 'bottom' : 'side'
      return materialFrom(
        loadTexture(url || textureSet?.[kind] || textureSet?.side || textureSet?.top || ''),
        color,
        blockTint(name, kind),
      )
    })
    materials.push(...mats)
    const mesh = new THREE.InstancedMesh(geometry, mats, list.length)
    const matrix = new THREE.Matrix4()
    for (let i = 0; i < list.length; i++) {
      const v = list[i]
      matrix.makeTranslation(
        v.x - sx / 2 + fx / 16 + w / 2,
        v.y + fy / 16 + h / 2,
        v.z - sz / 2 + fz / 16 + d / 2,
      )
      mesh.setMatrixAt(i, matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
    objects.push(mesh)
    scene?.add(mesh)
  }
}

function isFullModel(model: BlockModel): boolean {
  if (model.elements.length !== 1) return false
  const e = model.elements[0]
  return e.from[0] === 0 && e.from[1] === 0 && e.from[2] === 0
    && e.to[0] === 16 && e.to[1] === 16 && e.to[2] === 16
}

function rebuild() {
  if (!scene || !camera || !controls) return
  clearMeshes()
  const { voxels, size, palette, paletteProperties, textures: textureMap, models } = props
  if (!voxels.length) {
    controls.target.set(0, 0, 0)
    camera.position.set(18, 16, 22)
    controls.update()
    return
  }

  const byBlock = new Map<number, Voxel[]>()
  const occupancy = new Set<string>()
  for (const voxel of voxels) {
    occupancy.add(`${voxel.x},${voxel.y},${voxel.z}`)
    const list = byBlock.get(voxel.block)
    if (list) list.push(voxel)
    else byBlock.set(voxel.block, [voxel])
  }

  const sx = Math.max(1, size[0])
  const sz = Math.max(1, size[2])

  for (const [blockIndex, list] of byBlock) {
    const blockName = palette[blockIndex] ?? ''
    const propsForBlock = paletteProperties[blockIndex] || {}
    const textureSet = textureMap[blockName]
    const color = list[0].color
    const model = models[blockIndex] || null
    if (model && isFullModel(model)) {
      addMergedCube(blockName, list, occupancy, sx, sz, textureSet, color)
    } else if (model) {
      addModel(blockName, list, model, textureSet, color, sx, sz)
    } else if (isFullCube(blockName, propsForBlock)) {
      addMergedCube(blockName, list, occupancy, sx, sz, textureSet, color)
    } else {
      addInstancedParts(blockName, list, shapeParts(blockName, propsForBlock), textureSet, color, sx, sz)
    }
  }

  const box = new THREE.Box3()
  for (const object of objects) box.expandByObject(object)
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

watch(() => [props.voxels, props.palette, props.paletteProperties, props.textures, props.models], rebuild, { deep: false })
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
