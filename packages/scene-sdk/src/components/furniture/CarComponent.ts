/**
 * 汽车组件：基于 three.js 内置的 CarGenerator 程序化生成器构建。
 *
 * CarGenerator 使用放样几何（LoftGeometry）构建车身，并通过实例化网格
 * （InstancedMesh）一次绘制渲染整车——车漆 / 玻璃 / 轮胎 / 灯组由 baked
 * partId 与局部遮罩在单个着色器内区分。其「canonical model」以轮胎贴地
 * （y=0）、车身沿 +Z 构建；组件内旋转 -90°，使车头朝向 +X，与项目其余
 * 组件的约定保持一致。
 */
import * as THREE from 'three';
import { CarGenerator } from 'three/examples/jsm/generators/city/CarGenerator.js';
import type { ParametricComponentType } from '@scene/shared';
import type { ParametricBuildContext } from '../parametric/ParametricComponent';
import { ParametricComponent } from '../parametric/ParametricComponent';

/** 三种车漆配色（银白 / 曜石黑 / 香槟金）。 */
const PAINT_COLORS = ['#e8eaec', '#16181c', '#a98552'];

/**
 * 资源 style 参数 → CarGenerator 车身类型。
 * CarGenerator 仅内置 sedan / suv 两种车身，跑车造型以低趴的 sedan 近似。
 */
const BODY_BY_STYLE = ['sedan', 'sedan', 'suv'] as const;

type CarBody = (typeof BODY_BY_STYLE)[number];

/**
 * 调用 CarGenerator 生成单个车身网格。
 *
 * CarGenerator 对 `cars[0]` 恒分配 SUV（出租黄除外），因此生成 sedan 时需
 * 借一个远置的占位项，把目标车推到 sedan 桶后，再从中取出真实实例。
 */
function buildCarMesh(body: CarBody, paintHex: number): THREE.InstancedMesh {
  const generator = new CarGenerator();
  const identity = new THREE.Matrix4();

  if (body === 'suv') {
    const group = generator.build([{ matrix: identity, color: paintHex }]);
    return extractInstance(group, identity);
  }

  const offscreen = new THREE.Matrix4().makeTranslation(0, -1e4, 0);
  const group = generator.build([
    { matrix: offscreen, color: paintHex },
    { matrix: identity, color: paintHex },
  ]);
  return extractInstance(group, identity);
}

/** 从生成器结果组中取出匹配指定矩阵的实例网格，并完整释放其余网格。 */
function extractInstance(group: THREE.Group, matrix: THREE.Matrix4): THREE.InstancedMesh {
  let kept: THREE.InstancedMesh | null = null;
  const instanceMatrix = new THREE.Matrix4();
  for (const child of [...group.children]) {
    const mesh = child as THREE.InstancedMesh;
    if (!mesh.isInstancedMesh) continue;
    if (mesh.count >= 1 && mesh.getMatrixAt(0, instanceMatrix).equals(matrix)) {
      kept = mesh;
    } else {
      group.remove(mesh);
      disposeInstancedMesh(mesh);
    }
  }
  if (!kept) throw new Error('CarGenerator 未能生成预期的车身网格');
  group.remove(kept);
  return kept;
}

/** 完整释放一个 InstancedMesh（实例矩阵 / 实例色 / 几何 / 材质）。 */
function disposeInstancedMesh(mesh: THREE.InstancedMesh): void {
  mesh.dispose();
  mesh.geometry.dispose();
  const material = mesh.material as THREE.Material | THREE.Material[];
  if (Array.isArray(material)) material.forEach((item) => item.dispose());
  else material.dispose();
}

export class CarComponent extends ParametricComponent {
  readonly type: ParametricComponentType = 'Car';
  readonly modelType = 'car' as const;

  build(context: ParametricBuildContext): THREE.Object3D {
    const styleIndex = Math.round(this.num(context, 'style', 0));
    const scale = this.num(context, 'scale', 1);
    const variantIndex = Math.round(this.num(context, 'variant', 0));
    const body = BODY_BY_STYLE[Math.min(BODY_BY_STYLE.length - 1, Math.max(0, styleIndex))];
    const paint =
      PAINT_COLORS[((variantIndex % PAINT_COLORS.length) + PAINT_COLORS.length) % PAINT_COLORS.length];
    const paintHex = new THREE.Color(paint).getHex();

    const mesh = buildCarMesh(body, paintHex);
    mesh.name = 'car-body';
    // 标记材质由场景统一释放，避免节点材质在对象销毁后残留 GPU 资源。
    const material = mesh.material as THREE.Material;
    material.userData.__owned = true;

    const group = new THREE.Group();
    group.name = 'car';
    group.add(mesh);
    // CarGenerator 车头朝 +Z，转为项目约定车头朝 +X。
    group.rotation.y = Math.PI / 2;
    group.scale.setScalar(scale);
    return group;
  }
}