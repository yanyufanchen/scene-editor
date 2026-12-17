/**
 * ez-tree 共享构建构件。
 *
 * 乔木 / 灌木都基于 @dgreenheck/ez-tree 生成程序化植被：
 * ez-tree 负责枝干递归生长与枝梢叶片布点，产出「枝干 / 叶片」两组原始顶点数据。
 * 这里把这些原始数组重建为 BufferGeometry（索引自动选用 32 位，叶片再多也不会溢出），
 * 换成场景统一的 PBR 材质与色调，并按可选的目标高度归一化整树尺寸，
 * 让参数面板里的高度直接以「米」为单位生效。
 */
import * as THREE from 'three';
import { Tree, TreePreset } from '@dgreenheck/ez-tree';

/** ez-tree 生成结果的原始顶点数组。 */
export interface EzTreeMeshData {
  verts: number[];
  normals: number[];
  indices: number[];
  uvs: number[];
}

/** ez-tree 预设选项类型（TreePreset 未作为具名类型导出，从 Tree 实例推导）。 */
export type EzTreeOptions = InstanceType<typeof Tree>['options'];

/** ez-tree 的树皮材质额外挂了粗糙度贴图（Phong 材质本身不声明该字段）。 */
type BarkSourceMaterial = THREE.MeshPhongMaterial & {
  roughnessMap?: THREE.Texture | null;
};

/** 资源未指定树种时的兜底预设。 */
const DEFAULT_PRESET = 'Oak Large';

/** 取预设的深拷贝，避免运行时修改污染 TreePreset 常量。 */
export function clonePreset(name: string): EzTreeOptions {
  const keys = Object.keys(TreePreset) as Array<keyof typeof TreePreset>;
  const key = keys.find((item) => item.toLowerCase() === name.toLowerCase()) ?? DEFAULT_PRESET;
  const preset = TreePreset[key] ?? TreePreset[DEFAULT_PRESET];
  return JSON.parse(JSON.stringify(preset)) as EzTreeOptions;
}

/** 把 ez-tree 的原始数组重建为几何；索引自动选用 32 位，避免叶片过多时溢出。 */
export function toGeometry(data: EzTreeMeshData, withNormals: boolean): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.verts, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(data.uvs, 2));
  if (withNormals) {
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(data.normals, 3));
  }
  geometry.setIndex(data.indices);
  if (!withNormals) geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** 叶色色调：把模型主色调亮成乘性色调，避免与叶片贴图相乘后整体发黑。 */
export function leafTint(color: string): THREE.Color {
  const tint = new THREE.Color(color);
  const hsl = { h: 0, s: 0, l: 0 };
  tint.getHSL(hsl);
  return tint.setHSL(hsl.h, Math.min(hsl.s, 0.55), 0.78);
}

/** 植被外观参数：颜色 / 粗糙度 / 金属度 / 目标高度 / 倾斜。 */
export interface EzTreeBuildOptions {
  color: string;
  roughness?: number;
  metalness?: number;
  /** 目标整树高度（米）；省略时保持预设原始尺寸。 */
  height?: number;
  /** 整树绕 Z 轴倾斜（弧度）。 */
  lean?: number;
}

/**
 * 用预设选项生成一棵完整的 ez-tree 植被对象。
 *
 * 返回的 Group 含「bark / leaves」两个网格，各自持有场景统一的 PBR 材质；
 * ez-tree 的贴图为库级单例，不随对象释放，因此新材质只标记 `__owned` 而不登记贴图。
 */
export function buildEzTree(options: EzTreeOptions, build: EzTreeBuildOptions): THREE.Group {
  const tree = new Tree(options);
  tree.generate();

  const barkSource = tree.branchesMesh.material as BarkSourceMaterial;
  const leafSource = tree.leavesMesh.material as THREE.MeshPhongMaterial;
  const barkMaps = {
    map: barkSource.map,
    normalMap: barkSource.normalMap,
    roughnessMap: barkSource.roughnessMap ?? null,
  };
  const leafMap = leafSource.map;

  const bark = toGeometry(tree.branches as EzTreeMeshData, true);
  const leaf = toGeometry(tree.leaves as EzTreeMeshData, false);

  tree.branchesMesh.geometry.dispose();
  tree.leavesMesh.geometry.dispose();
  barkSource.dispose();
  leafSource.dispose();

  const box = new THREE.Box3();
  if (bark.boundingBox) box.union(bark.boundingBox);
  if (leaf.boundingBox) box.union(leaf.boundingBox);
  const rawHeight = Math.max(0.001, box.max.y - Math.min(0, box.min.y));
  if (build.height !== undefined) {
    const scale = Math.max(0.1, build.height) / rawHeight;
    bark.scale(scale, scale, scale);
    leaf.scale(scale, scale, scale);
  }

  const lean = build.lean ?? 0;
  if (lean !== 0) {
    bark.rotateZ(lean);
    leaf.rotateZ(lean);
  }

  const roughness = build.roughness ?? 0.95;
  const metalness = build.metalness ?? 0;
  const barkMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options.bark.tint),
    map: barkMaps.map,
    normalMap: barkMaps.normalMap,
    roughnessMap: barkMaps.roughnessMap,
    roughness,
    metalness,
  });
  const leafMaterial = new THREE.MeshStandardMaterial({
    color: leafTint(build.color),
    map: leafMap,
    alphaTest: options.leaves.alphaTest,
    side: THREE.DoubleSide,
    roughness,
    metalness,
    dithering: true,
  });
  barkMaterial.userData.__owned = true;
  leafMaterial.userData.__owned = true;

  const group = new THREE.Group();
  const barkMesh = new THREE.Mesh(bark, barkMaterial);
  barkMesh.name = 'bark';
  barkMesh.castShadow = true;
  barkMesh.receiveShadow = true;
  const leafMesh = new THREE.Mesh(leaf, leafMaterial);
  leafMesh.name = 'leaves';
  leafMesh.castShadow = true;
  leafMesh.receiveShadow = true;
  group.add(barkMesh, leafMesh);
  return group;
}