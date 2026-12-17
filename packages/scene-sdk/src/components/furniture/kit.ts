/**
 * 家具组件共享构件。
 *
 * 家具组件（躺椅 / 柜台 / 汽车）返回独立 Group，材质由组件自建并标记
 * `__owned`，随场景对象释放（`disposeModelObject` 会遍历释放）。
 * 通过 `createOwnedMaterial` / `createPhysicalMaterial` 可挂接程序化
 * PBR 贴图三件套（map / roughnessMap / normalMap），贴图登记到
 * `__textures` 随材质一并释放。
 */
import * as THREE from 'three';
import type { FurnitureTextureSet } from './textures';

/** 将贴图套件写入材质参数，并返回需登记的贴图数组。 */
function applyTextureSet(
  options: THREE.MeshStandardMaterialParameters,
  textureSet?: FurnitureTextureSet,
): THREE.Texture[] {
  if (!textureSet) return [];
  options.map = textureSet.map;
  options.roughnessMap = textureSet.roughnessMap;
  options.normalMap = textureSet.normalMap;
  return [textureSet.map, textureSet.roughnessMap, textureSet.normalMap];
}

/** 创建家具自有标准材质：标记 `__owned`，可选挂接 PBR 贴图。 */
export function createOwnedMaterial(
  options: THREE.MeshStandardMaterialParameters,
  textureSet?: FurnitureTextureSet,
): THREE.MeshStandardMaterial {
  const textures = applyTextureSet(options, textureSet);
  const material = new THREE.MeshStandardMaterial(options);
  material.userData.__owned = true;
  if (textures.length > 0) material.userData.__textures = textures;
  return material;
}

/** 创建家具自有物理材质：支持 clearcoat 车漆等高级 PBR 效果。 */
export function createPhysicalMaterial(
  options: THREE.MeshPhysicalMaterialParameters,
  textureSet?: FurnitureTextureSet,
): THREE.MeshPhysicalMaterial {
  const textures = applyTextureSet(options, textureSet);
  const material = new THREE.MeshPhysicalMaterial(options);
  material.userData.__owned = true;
  if (textures.length > 0) material.userData.__textures = textures;
  return material;
}

/** 用几何与材质创建网格并挂到家具组上。 */
export function addMesh(
  group: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

/** three.js city 系列实例化生成器的统一构建接口。 */
export interface CityInstancedGenerator {
  build(placements: THREE.Matrix4[]): THREE.InstancedMesh;
  dispose(): void;
}

/**
 * 用 city 系列实例化生成器构建单个配景，返回挂在 Group 下的实例网格。
 *
 * 生成器按单个单位矩阵放置生成 `count = 1` 的实例；其节点材质标记
 * `__owned` 后交由 `disposeModelObject` 统一释放。
 */
export function buildInstancedProp(
  generator: CityInstancedGenerator,
  name: string,
): THREE.Group {
  const mesh = generator.build([new THREE.Matrix4()]);
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  materials.forEach((material) => {
    material.userData.__owned = true;
  });
  const group = new THREE.Group();
  group.name = name;
  group.add(mesh);
  return group;
}

/** 遍历标记对象下所有网格材质为自有，随场景对象统一释放。 */
export function markMaterialsOwned(object: THREE.Object3D): void {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.material) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach((material) => {
      material.userData.__owned = true;
    });
  });
}

/**
 * 圆角盒体：将细分立方体顶点沿法向圆滑，形成带弧度的边缘。
 * 分段越多边缘越圆润，是家具「曲线感」的基础几何。
 */
export function roundedBox(
  width: number,
  height: number,
  depth: number,
  radius: number,
  segments = 3,
): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(width, height, depth, segments, segments, segments);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const half = new THREE.Vector3(width / 2, height / 2, depth / 2);
  const clamp = new THREE.Vector3(
    Math.max(0.001, half.x - radius),
    Math.max(0.001, half.y - radius),
    Math.max(0.001, half.z - radius),
  );
  const temp = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    temp.set(position.getX(i), position.getY(i), position.getZ(i));
    const dx = Math.max(0, Math.abs(temp.x) - clamp.x);
    const dy = Math.max(0, Math.abs(temp.y) - clamp.y);
    const dz = Math.max(0, Math.abs(temp.z) - clamp.z);
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (length > 0.0001) {
      const factor = radius / length;
      const sx = temp.x >= 0 ? 1 : -1;
      const sy = temp.y >= 0 ? 1 : -1;
      const sz = temp.z >= 0 ? 1 : -1;
      position.setXYZ(
        i,
        sx * (clamp.x + dx * factor),
        sy * (clamp.y + dy * factor),
        sz * (clamp.z + dz * factor),
      );
    }
  }
  geometry.computeVertexNormals();
  return geometry;
}