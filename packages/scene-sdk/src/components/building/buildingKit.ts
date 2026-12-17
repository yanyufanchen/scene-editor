/**
 * 建筑构件几何工具库。
 *
 * 建筑体量由大量轴对齐的箱体（柱、线脚、压顶、屋面）与单面立面片组成，
 * 逐个提交会产生数百次 draw call。这里按材质分桶收集几何体，
 * 最终合并为每个材质一个网格，兼顾可编辑性与渲染性能。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type BuildingBucketKey = 'facade' | 'structure' | 'accent' | 'glass' | 'lobby' | 'plant';

export type BuildingBuckets = Record<BuildingBucketKey, THREE.BufferGeometry[]>;

export type BuildingMaterials = Record<BuildingBucketKey, THREE.Material>;

export type Vec3 = [number, number, number];

export interface FacadePatch {
  /** 面片世界宽度。 */
  width: number;
  /** 面片世界高度。 */
  height: number;
  /** 面片中心世界坐标。 */
  x: number;
  y: number;
  z: number;
  /** 绕 Y 轴旋转：0 朝 +Z，PI 朝 -Z，±PI/2 朝 ±X。 */
  rotationY?: number;
  /** UV 横向平铺次数。 */
  uRepeat?: number;
  /** UV 纵向平铺次数。 */
  vRepeat?: number;
}

export interface MassShell {
  x: number;
  z: number;
  width: number;
  depth: number;
  /** 体量底面高度。 */
  bottom: number;
  /** 体量高度。 */
  height: number;
  /** 需要生成立面的朝向，缺省为四向全生成。 */
  faces?: Partial<Record<'front' | 'back' | 'left' | 'right', boolean>>;
}

export function createBuildingBuckets(): BuildingBuckets {
  return {
    facade: [],
    structure: [],
    accent: [],
    glass: [],
    lobby: [],
    plant: [],
  };
}

/** 追加一个轴对齐箱体。 */
export function pushBox(bucket: THREE.BufferGeometry[], size: Vec3, center: Vec3): void {
  const geometry = new THREE.BoxGeometry(size[0], size[1], size[2]);
  geometry.translate(center[0], center[1], center[2]);
  bucket.push(geometry);
}

/** 追加一个单面立面片，UV 按平铺次数缩放以配合 RepeatWrapping。 */
export function pushFacade(bucket: THREE.BufferGeometry[], patch: FacadePatch): void {
  const geometry = new THREE.PlaneGeometry(patch.width, patch.height);
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  const uRepeat = patch.uRepeat ?? 1;
  const vRepeat = patch.vRepeat ?? 1;
  if (uRepeat !== 1 || vRepeat !== 1) {
    for (let index = 0; index < uv.count; index += 1) {
      uv.setXY(index, uv.getX(index) * uRepeat, uv.getY(index) * vRepeat);
    }
    uv.needsUpdate = true;
  }
  geometry.rotateY(patch.rotationY ?? 0);
  geometry.translate(patch.x, patch.y, patch.z);
  bucket.push(geometry);
}

/** 追加一个矩形体量的四个（或指定）立面。 */
export function pushMassShell(bucket: THREE.BufferGeometry[], mass: MassShell, uRepeatOf: (width: number) => number, vRepeatOf: (height: number) => number): void {
  const faces = {
    front: true,
    back: true,
    left: true,
    right: true,
    ...mass.faces,
  };
  const centerY = mass.bottom + mass.height / 2;
  const halfWidth = mass.width / 2;
  const halfDepth = mass.depth / 2;
  const vRepeat = vRepeatOf(mass.height);

  if (faces.front) {
    pushFacade(bucket, {
      width: mass.width,
      height: mass.height,
      x: mass.x,
      y: centerY,
      z: mass.z + halfDepth,
      rotationY: 0,
      uRepeat: uRepeatOf(mass.width),
      vRepeat,
    });
  }
  if (faces.back) {
    pushFacade(bucket, {
      width: mass.width,
      height: mass.height,
      x: mass.x,
      y: centerY,
      z: mass.z - halfDepth,
      rotationY: Math.PI,
      uRepeat: uRepeatOf(mass.width),
      vRepeat,
    });
  }
  if (faces.left) {
    pushFacade(bucket, {
      width: mass.depth,
      height: mass.height,
      x: mass.x - halfWidth,
      y: centerY,
      z: mass.z,
      rotationY: -Math.PI / 2,
      uRepeat: uRepeatOf(mass.depth),
      vRepeat,
    });
  }
  if (faces.right) {
    pushFacade(bucket, {
      width: mass.depth,
      height: mass.height,
      x: mass.x + halfWidth,
      y: centerY,
      z: mass.z,
      rotationY: Math.PI / 2,
      uRepeat: uRepeatOf(mass.depth),
      vRepeat,
    });
  }
}

/**
 * 按材质分桶合并几何体并组装为建筑 Group。
 * 合并失败的桶会被跳过，避免整栋建筑因单个几何异常而丢失。
 */
export function assembleBuilding(buckets: BuildingBuckets, materials: BuildingMaterials): THREE.Group {
  const group = new THREE.Group();
  (Object.keys(buckets) as BuildingBucketKey[]).forEach((key) => {
    const geometries = buckets[key];
    if (geometries.length === 0) {
      return;
    }
    const merged = mergeGeometries(geometries, false);
    geometries.forEach((geometry) => geometry.dispose());
    if (!merged) {
      return;
    }
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, materials[key]);
    mesh.name = key;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  });
  return group;
}