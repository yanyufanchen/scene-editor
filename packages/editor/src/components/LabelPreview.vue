<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { Label } from '@scene/sdk/view';

const props = defineProps<{ label: Label }>();

const host = ref<HTMLDivElement | null>(null);
const hint = '拖拽旋转 · 滚轮缩放';

let renderer: WebGPURenderer | null = null;
let labelRenderer: CSS2DRenderer | null = null;
let labelObject: ReturnType<Label['createCSS2DObject']> | null = null;
let controls: OrbitControls | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let frame = 0;
let disposed = false;

onMounted(async () => {
  if (!host.value) return;
  const width = host.value.clientWidth || 1;
  const height = host.value.clientHeight || 1;

  scene = new THREE.Scene();
  scene.background = new THREE.Color('#151519');

  camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
  camera.position.set(5, 4, 6);

  renderer = new WebGPURenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(width, height);
  host.value.appendChild(renderer.domElement);

  labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(width, height);
  const labelDom = labelRenderer.domElement;
  labelDom.style.position = 'absolute';
  labelDom.style.top = '0';
  labelDom.style.left = '0';
  labelDom.style.pointerEvents = 'none';
  host.value.appendChild(labelDom);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.target.set(0, 0.5, 0);

  const grid = new THREE.GridHelper(20, 20, 0x3a3f4a, 0x23262d);
  scene.add(grid);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x1c1c24, 0.9);
  scene.add(hemi);

  const anchor = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 16, 16),
    new THREE.MeshBasicMaterial({ color: props.label.color }),
  );
  anchor.position.set(0, 0, 0);
  scene.add(anchor);

  labelObject = props.label.createCSS2DObject({ x: 0, y: 0, z: 0 });
  scene.add(labelObject);

  await renderer.init();
  if (disposed) return;

  const loop = () => {
    frame = requestAnimationFrame(loop);
    controls?.update();
    if (renderer && scene && camera) renderer.render(scene, camera);
    if (labelRenderer && scene && camera) labelRenderer.render(scene, camera);
  };
  loop();
});

onBeforeUnmount(() => {
  disposed = true;
  cancelAnimationFrame(frame);
  controls?.dispose();
  renderer?.dispose();
  renderer?.domElement.remove();
  labelRenderer?.domElement.remove();
  labelObject?.element.remove();
});
</script>

<template>
  <div class="label-preview">
    <div ref="host" class="label-preview__canvas" />
    <div class="label-preview__hint">{{ hint }}</div>
  </div>
</template>

<style scoped>
.label-preview {
  position: relative;
  width: 100%;
  height: 460px;
  overflow: hidden;
  border-radius: 8px;
  background: #151519;
}

.label-preview__canvas {
  position: absolute;
  inset: 0;
}

.label-preview__hint {
  position: absolute;
  left: 12px;
  bottom: 10px;
  padding: 2px 8px;
  font-size: 11px;
  color: #7d838d;
  background: rgba(24, 24, 28, 0.7);
  border-radius: 10px;
}
</style>