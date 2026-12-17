import type {
  EditorToolId,
  ModelType,
  PlotDrawMode,
  QualityLevel,
  Transform,
} from './types/scene';

export interface ModelParamDefinition {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
}

export interface ModelTypeDefinition {
  type: ModelType;
  /** 是否从资源库中隐藏（仅保留给历史场景渲染兼容）。 */
  hidden?: boolean;
  label: string;
  hint: string;
  needsAsset: boolean;
  params: ModelParamDefinition[];
  defaults: Record<string, number>;
  transform: Transform;
  material: {
    color: string;
    roughness: number;
    metalness: number;
  };
}

const flatTransform = (y = 0): Transform => ({
  position: { x: 0, y, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
  scale: { x: 1, y: 1, z: 1 },
});

export const MODEL_TYPE_DEFINITIONS: ModelTypeDefinition[] = [
  {
    type: 'box',
    label: '立方体',
    hint: '基础几何体，可拉伸为墙面、平台等结构',
    needsAsset: false,
    params: [
      { key: 'width', label: '宽度', min: 0.1, max: 60, step: 0.1 },
      { key: 'height', label: '高度', min: 0.1, max: 60, step: 0.1 },
      { key: 'depth', label: '深度', min: 0.1, max: 60, step: 0.1 },
    ],
    defaults: { width: 2, height: 2, depth: 2 },
    transform: flatTransform(1),
    material: { color: '#c9d1d9', roughness: 0.55, metalness: 0.05 },
  },
  {
    type: 'sphere',
    label: '球体',
    hint: '球体几何，适合石块、装饰物',
    needsAsset: false,
    params: [
      { key: 'radius', label: '半径', min: 0.05, max: 30, step: 0.05 },
      { key: 'segments', label: '分段', min: 8, max: 64, step: 1 },
    ],
    defaults: { radius: 1.2, segments: 32 },
    transform: flatTransform(1.2),
    material: { color: '#b6c2cf', roughness: 0.6, metalness: 0.05 },
  },
  {
    type: 'cylinder',
    label: '圆柱体',
    hint: '柱体几何，适合立柱、树干、管道',
    needsAsset: false,
    params: [
      { key: 'radius', label: '半径', min: 0.05, max: 30, step: 0.05 },
      { key: 'height', label: '高度', min: 0.1, max: 60, step: 0.1 },
      { key: 'segments', label: '分段', min: 8, max: 64, step: 1 },
    ],
    defaults: { radius: 1, height: 2.4, segments: 24 },
    transform: flatTransform(1.2),
    material: { color: '#a9b4bf', roughness: 0.65, metalness: 0.1 },
  },
  {
    type: 'cone',
    label: '圆锥体',
    hint: '锥体几何，适合树冠、屋顶',
    needsAsset: false,
    params: [
      { key: 'radius', label: '半径', min: 0.05, max: 30, step: 0.05 },
      { key: 'height', label: '高度', min: 0.1, max: 60, step: 0.1 },
      { key: 'segments', label: '分段', min: 8, max: 64, step: 1 },
    ],
    defaults: { radius: 1.2, height: 2.6, segments: 24 },
    transform: flatTransform(1.3),
    material: { color: '#5f8f52', roughness: 0.85, metalness: 0 },
  },
  {
    type: 'plane',
    label: '平面',
    hidden: true,
    hint: '水平面片，适合地面、水面、贴花载体',
    needsAsset: false,
    params: [
      { key: 'width', label: '宽度', min: 0.1, max: 200, step: 0.1 },
      { key: 'depth', label: '深度', min: 0.1, max: 200, step: 0.1 },
    ],
    defaults: { width: 6, depth: 6 },
    transform: flatTransform(0.02),
    material: { color: '#8d949c', roughness: 0.9, metalness: 0 },
  },
  {
    type: 'tree',
    label: '树木',
    hidden: true,
    hint: '程序化树木，由树干与多层树冠组合',
    needsAsset: false,
    params: [
      { key: 'trunkHeight', label: '树干高度', min: 0.5, max: 20, step: 0.1 },
      { key: 'crownRadius', label: '树冠半径', min: 0.2, max: 12, step: 0.1 },
      { key: 'layers', label: '树冠层数', min: 1, max: 5, step: 1 },
    ],
    defaults: { trunkHeight: 2.4, crownRadius: 1.3, layers: 3 },
    transform: flatTransform(0),
    material: { color: '#4e8a46', roughness: 0.9, metalness: 0 },
  },
  {
    type: 'road',
    label: '道路',
    hidden: true,
    hint: '沿绘制路径生成的道路面片，自动贴合地形并带车道标线',
    needsAsset: false,
    params: [
      { key: 'width', label: '路宽', min: 1, max: 40, step: 0.1 },
      { key: 'lanes', label: '车道数', min: 1, max: 8, step: 1 },
    ],
    defaults: { width: 8, lanes: 2 },
    transform: flatTransform(0),
    material: { color: '#43484e', roughness: 0.95, metalness: 0 },
  },
  {
    type: 'water',
    label: '水体',
    hidden: true,
    hint: '半透明水面，用于湖泊、河道',
    needsAsset: false,
    params: [
      { key: 'width', label: '宽度', min: 0.5, max: 200, step: 0.5 },
      { key: 'depth', label: '深度', min: 0.5, max: 200, step: 0.5 },
      { key: 'segments', label: '细分', min: 1, max: 128, step: 1 },
    ],
    defaults: { width: 14, depth: 14, segments: 32 },
    transform: flatTransform(0.05),
    material: { color: '#3d7fa6', roughness: 0.12, metalness: 0.4 },
  },
  {
    type: 'sidewalk',
    label: '人行道',
    hidden: true,
    hint: '沿绘制路径生成的抬升人行道，带花岗岩路缘石并贴合地形',
    needsAsset: false,
    params: [
      { key: 'width', label: '路宽', min: 0.5, max: 30, step: 0.1 },
      { key: 'height', label: '抬升高度', min: 0.02, max: 3, step: 0.01 },
      { key: 'curbWidth', label: '路缘宽度', min: 0.02, max: 1, step: 0.01 },
    ],
    defaults: { width: 3, height: 0.15, curbWidth: 0.13 },
    transform: flatTransform(0),
    material: { color: '#b9b7b1', roughness: 0.9, metalness: 0 },
  },
  {
    type: 'fence',
    label: '电子围栏',
    hint: '基于点列生成的半透明渐变围栏，用于区域警戒',
    needsAsset: false,
    params: [{ key: 'height', label: '围栏高度', min: 0.2, max: 20, step: 0.1 }],
    defaults: { height: 2.4 },
    transform: flatTransform(0),
    material: { color: '#ff8c42', roughness: 0.6, metalness: 0 },
  },
  {
    type: 'pipe',
    label: '管道',
    hint: '基于点列与纹理生成的管线，用于管线路径示意',
    needsAsset: false,
    params: [{ key: 'radius', label: '管道半径', min: 0.05, max: 6, step: 0.05 }],
    defaults: { radius: 0.45 },
    transform: flatTransform(0),
    material: { color: '#7f9bb3', roughness: 0.4, metalness: 0.5 },
  },
  {
    type: 'flowLine',
    label: '流光路引',
    hint: '基于样条曲线生成的带流光纹理宽曲线面片，用于路线引导',
    needsAsset: false,
    params: [{ key: 'width', label: '路引宽度', min: 0.2, max: 30, step: 0.1 }],
    defaults: { width: 1.6 },
    transform: flatTransform(0.05),
    material: { color: '#4fd1ff', roughness: 0.35, metalness: 0 },
  },
  {
    type: 'residential',
    label: '高层住宅',
    hint: '现代简约风格板式高层住宅：双色外墙、横向线条、高窗墙比、顶部退台收分',
    needsAsset: false,
    params: [
      { key: 'width', label: '面宽', min: 12, max: 90, step: 0.5 },
      { key: 'depth', label: '进深', min: 8, max: 40, step: 0.5 },
      { key: 'floors', label: '标准层数', min: 4, max: 60, step: 1 },
      { key: 'floorHeight', label: '层高', min: 2.4, max: 4.5, step: 0.1 },
      { key: 'podiumFloors', label: '架空层数', min: 0, max: 4, step: 1 },
      { key: 'setbackFloors', label: '退台层数', min: 0, max: 12, step: 1 },
      { key: 'bayWidth', label: '开间宽', min: 2.4, max: 8, step: 0.1 },
      { key: 'windowRatio', label: '窗墙比', min: 0.4, max: 0.95, step: 0.01 },
    ],
    defaults: {
      width: 46,
      depth: 16,
      floors: 26,
      floorHeight: 3.1,
      podiumFloors: 2,
      setbackFloors: 4,
      bayWidth: 4.2,
      windowRatio: 0.78,
    },
    transform: flatTransform(0),
    material: { color: '#d6d8db', roughness: 0.85, metalness: 0.08 },
  },
  {
    type: 'neoClassicalResidential',
    label: '新古典住宅',
    hint: '简化新古典主义高层住宅：三段式构图、竖向壁柱线条、深色基座与米色主体',
    needsAsset: false,
    params: [
      { key: 'width', label: '面宽', min: 12, max: 90, step: 0.5 },
      { key: 'depth', label: '进深', min: 8, max: 40, step: 0.5 },
      { key: 'floors', label: '标准层数', min: 4, max: 60, step: 1 },
      { key: 'floorHeight', label: '层高', min: 2.4, max: 4.5, step: 0.1 },
      { key: 'podiumFloors', label: '基座层数', min: 0, max: 4, step: 1 },
      { key: 'bayWidth', label: '开间宽', min: 2.4, max: 8, step: 0.1 },
      { key: 'windowRatio', label: '窗墙比', min: 0.4, max: 0.95, step: 0.01 },
    ],
    defaults: {
      width: 40,
      depth: 18,
      floors: 28,
      floorHeight: 3.1,
      podiumFloors: 2,
      bayWidth: 4.0,
      windowRatio: 0.62,
    },
    transform: flatTransform(0),
    material: { color: '#e6d9b8', roughness: 0.88, metalness: 0.04 },
  },
  {
    type: 'commercialComplex',
    label: '商业综合体',
    hint: '现代多层商业 MALL（最高五层）：体块穿插咬合、通高玻璃主入口、浅金饰面板与银灰波纹金属立面分区、弧形幕墙、退台屋顶绿化、LED 屏与雕塑',
    needsAsset: false,
    params: [
      { key: 'width', label: '面宽', min: 16, max: 90, step: 0.5 },
      { key: 'depth', label: '进深', min: 10, max: 50, step: 0.5 },
      { key: 'floors', label: '总层数', min: 3, max: 5, step: 1 },
      { key: 'floorHeight', label: '层高', min: 2.8, max: 5.2, step: 0.1 },
      { key: 'podiumFloors', label: '裙房层数', min: 1, max: 4, step: 1 },
      { key: 'setbackFloors', label: '顶部退台层数', min: 0, max: 6, step: 1 },
      { key: 'bayWidth', label: '开间宽', min: 2.4, max: 8, step: 0.1 },
      { key: 'windowRatio', label: '窗墙比', min: 0.4, max: 0.95, step: 0.01 },
    ],
    defaults: {
      width: 44,
      depth: 26,
      floors: 5,
      floorHeight: 4.2,
      podiumFloors: 2,
      setbackFloors: 3,
      bayWidth: 4.4,
      windowRatio: 0.78,
    },
    transform: flatTransform(0),
    material: { color: '#9fa6ad', roughness: 0.42, metalness: 0.72 },
  },
  {
    type: 'mixedUseOffice',
    label: '商办综合体',
    hint: '现代多层商办综合体：体块穿插堆叠、退台露台与架空灰空间、竖向玻璃幕墙与银灰金属单板对比、檐口线性灯带、底层商业橱窗、屋顶绿化与场地景观',
    needsAsset: false,
    params: [
      { key: 'width', label: '面宽', min: 18, max: 90, step: 0.5 },
      { key: 'depth', label: '进深', min: 14, max: 50, step: 0.5 },
      { key: 'floors', label: '总层数', min: 4, max: 16, step: 1 },
      { key: 'floorHeight', label: '层高', min: 2.8, max: 5.2, step: 0.1 },
      { key: 'podiumFloors', label: '裙房层数', min: 1, max: 3, step: 1 },
      { key: 'setbackFloors', label: '顶部退台层数', min: 0, max: 6, step: 1 },
      { key: 'bayWidth', label: '开间宽', min: 2.4, max: 8, step: 0.1 },
      { key: 'windowRatio', label: '窗墙比', min: 0.4, max: 0.95, step: 0.01 },
    ],
    defaults: {
      width: 46,
      depth: 24,
      floors: 9,
      floorHeight: 3.9,
      podiumFloors: 2,
      setbackFloors: 3,
      bayWidth: 4.2,
      windowRatio: 0.82,
    },
    transform: flatTransform(0),
    material: { color: '#b9c0c6', roughness: 0.4, metalness: 0.55 },
  },
  {
    type: 'vegetationTree',
    label: '乔木',
    hidden: true,
    hint: '程序化乔木：基于 ez-tree 递归生长枝干与枝梢叶片，形态由树种预设与尺寸参数驱动',
    needsAsset: false,
    params: [
      { key: 'trunkHeight', label: '树高', min: 0.8, max: 16, step: 0.1 },
      { key: 'girth', label: '主干粗细', min: 0.2, max: 2.5, step: 0.01 },
      { key: 'levels', label: '枝干层级', min: 1, max: 3, step: 1 },
      { key: 'children', label: '主枝数量', min: 2, max: 24, step: 1 },
      { key: 'angle', label: '分枝角度', min: 5, max: 140, step: 1 },
      { key: 'leafSize', label: '叶片尺寸', min: 0.5, max: 12, step: 0.1 },
      { key: 'leafCount', label: '叶片密度', min: 1, max: 40, step: 1 },
      { key: 'seed', label: '随机种子', min: 1, max: 999, step: 1 },
      { key: 'lean', label: '倾斜角度', min: -0.5, max: 0.5, step: 0.01 },
    ],
    defaults: {
      trunkHeight: 4.2,
      girth: 1,
      levels: 3,
      children: 9,
      angle: 54,
      leafSize: 4.5,
      leafCount: 10,
      seed: 7,
      lean: 0,
    },
    transform: flatTransform(0),
    material: { color: '#4e8a46', roughness: 0.9, metalness: 0 },
  },
  {
    type: 'vegetationShrub',
    label: '灌木',
    hidden: true,
    hint: '程序化灌木：多团叶簇球 + 叶片卡片，按簇数量随机布点形成自然灌木丛',
    needsAsset: false,
    params: [
      { key: 'radius', label: '单株半径', min: 0.12, max: 3, step: 0.01 },
      { key: 'count', label: '簇数量', min: 1, max: 12, step: 1 },
      { key: 'spread', label: '簇分布半径', min: 0, max: 6, step: 0.05 },
      { key: 'cards', label: '叶片卡片', min: 0, max: 40, step: 1 },
      { key: 'seed', label: '随机种子', min: 1, max: 999, step: 1 },
    ],
    defaults: { radius: 0.5, count: 3, spread: 0.7, cards: 8, seed: 3 },
    transform: flatTransform(0),
    material: { color: '#5d8f4e', roughness: 0.92, metalness: 0 },
  },
  {
    type: 'vegetationGrass',
    label: '草坪',
    hidden: true,
    hint: '程序化草坪：草地贴图铺装 + 交叉草簇，尺寸与草簇密度可调',
    needsAsset: false,
    params: [
      { key: 'width', label: '宽度', min: 0.4, max: 60, step: 0.1 },
      { key: 'depth', label: '深度', min: 0.4, max: 60, step: 0.1 },
      { key: 'thickness', label: '草皮厚度', min: 0.02, max: 0.4, step: 0.01 },
      { key: 'tuftCount', label: '草簇数量', min: 0, max: 400, step: 1 },
      { key: 'tuftSize', label: '草簇尺寸', min: 0.1, max: 1.2, step: 0.01 },
      { key: 'seed', label: '随机种子', min: 1, max: 999, step: 1 },
    ],
    defaults: { width: 6, depth: 6, thickness: 0.08, tuftCount: 48, tuftSize: 0.34, seed: 11 },
    transform: flatTransform(0),
    material: { color: '#6a9b52', roughness: 0.95, metalness: 0 },
  },
  {
    type: 'loungeChair',
    label: '躺椅',
    hidden: true,
    hint: '程序化躺椅：可调靠背倾角的休闲椅，适合室内休息区与屋顶露台',
    needsAsset: false,
    params: [
      { key: 'width', label: '宽度', min: 0.5, max: 3, step: 0.05 },
      { key: 'depth', label: '进深', min: 0.4, max: 2.5, step: 0.05 },
      { key: 'height', label: '高度', min: 0.3, max: 1.6, step: 0.05 },
    ],
    defaults: { width: 1.9, depth: 0.72, height: 0.9 },
    transform: flatTransform(0),
    material: { color: '#c8a15c', roughness: 0.72, metalness: 0.05 },
  },
  {
    type: 'counter',
    label: '柜台',
    hidden: true,
    hint: '程序化柜台：柜台体 + 台面板 + 背板灯带 + 陈列品，适合商业橱窗与室内',
    needsAsset: false,
    params: [
      { key: 'width', label: '宽度', min: 0.6, max: 8, step: 0.1 },
      { key: 'height', label: '高度', min: 0.4, max: 2, step: 0.05 },
      { key: 'depth', label: '进深', min: 0.3, max: 2, step: 0.05 },
    ],
    defaults: { width: 2.4, height: 1.0, depth: 0.8 },
    transform: flatTransform(0),
    material: { color: '#e8e2d6', roughness: 0.5, metalness: 0.05 },
  },
  {
    type: 'car',
    label: '汽车',
    hidden: true,
    hint: '程序化汽车：一体化车身 + 玻璃座舱 + 贯穿灯组 + 四轮轮毂，支持轿车 / 跑车 / SUV 三款',
    needsAsset: false,
    params: [
      { key: 'style', label: '款式', min: 0, max: 2, step: 1 },
      { key: 'scale', label: '尺寸', min: 0.4, max: 2, step: 0.05 },
      { key: 'variant', label: '配色', min: 0, max: 2, step: 1 },
    ],
    defaults: { style: 0, scale: 1, variant: 0 },
    transform: flatTransform(0),
    material: { color: '#c0392b', roughness: 0.32, metalness: 0.62 },
  },
  {
    type: 'hydrant',
    label: '消防栓',
    hidden: true,
    hint: '程序化消防栓：铸铁桶身 + 圆顶阀帽 + 侧出水口与泵口，适合街道与园区配景',
    needsAsset: false,
    params: [
      { key: 'radius', label: '桶身半径', min: 0.08, max: 0.5, step: 0.01 },
      { key: 'height', label: '桶身高度', min: 0.3, max: 1.2, step: 0.05 },
    ],
    defaults: { radius: 0.13, height: 0.55 },
    transform: flatTransform(0),
    material: { color: '#a63c2e', roughness: 0.6, metalness: 0.3 },
  },
  {
    type: 'streetlight',
    label: '路灯',
    hidden: true,
    hint: '程序化路灯：锥形灯杆 + 弧形挑臂 + 暖光灯具，适合道路与广场照明',
    needsAsset: false,
    params: [
      { key: 'height', label: '灯杆高度', min: 2, max: 15, step: 0.1 },
      { key: 'reach', label: '灯臂挑长', min: 0.5, max: 6, step: 0.1 },
      { key: 'radius', label: '灯杆半径', min: 0.04, max: 0.3, step: 0.01 },
    ],
    defaults: { height: 9, reach: 2.4, radius: 0.1 },
    transform: flatTransform(0),
    material: { color: '#40433d', roughness: 0.5, metalness: 0.7 },
  },
  {
    type: 'trafficlight',
    label: '信号灯',
    hidden: true,
    hint: '程序化信号灯：圆杆 + 横臂 + 三色信号灯头，适合路口与车行场景配景',
    needsAsset: false,
    params: [
      { key: 'height', label: '灯杆高度', min: 3, max: 10, step: 0.1 },
      { key: 'reach', label: '横臂挑长', min: 2, max: 10, step: 0.1 },
      { key: 'radius', label: '灯杆半径', min: 0.06, max: 0.4, step: 0.01 },
    ],
    defaults: { height: 6.5, reach: 5.5, radius: 0.14 },
    transform: flatTransform(0),
    material: { color: '#233029', roughness: 0.5, metalness: 0.7 },
  },
  {
    type: 'person',
    label: '行人',
    hidden: true,
    hint: '程序化行人：低多边形行人，支持行走 / 站立姿态，服装与肤色随机分配',
    needsAsset: false,
    params: [
      { key: 'height', label: '身高', min: 0.8, max: 2.2, step: 0.05 },
    ],
    defaults: { height: 1.75 },
    transform: flatTransform(0),
    material: { color: '#c68863', roughness: 0.8, metalness: 0 },
  },
  {
    type: 'trashcan',
    label: '垃圾桶',
    hidden: true,
    hint: '程序化垃圾桶：网格编织桶身 + 顶部压环 + 桶内垃圾堆，适合街道配景',
    needsAsset: false,
    params: [
      { key: 'radius', label: '桶身半径', min: 0.15, max: 0.8, step: 0.01 },
      { key: 'height', label: '桶身高度', min: 0.4, max: 1.6, step: 0.05 },
    ],
    defaults: { radius: 0.28, height: 0.8 },
    transform: flatTransform(0),
    material: { color: '#39543a', roughness: 0.55, metalness: 0.5 },
  },
  {
    type: 'model',
    label: '模型资源',
    hint: '来自资源库的三维模型文件（glb / gltf / obj）',
    needsAsset: true,
    params: [],
    defaults: {},
    transform: flatTransform(0),
    material: { color: '#ffffff', roughness: 0.6, metalness: 0.05 },
  },
];

/** 参数化建筑模型类型：由建筑组件按资源 config 生成，不进基础几何体库。 */
export const BUILDING_MODEL_TYPES: ModelType[] = [
  'residential',
  'neoClassicalResidential',
  'commercialComplex',
  'mixedUseOffice',
];

/** 判断模型类型是否由参数化建筑组件构建。 */
export function isBuildingModelType(type: ModelType): boolean {
  return BUILDING_MODEL_TYPES.includes(type);
}

/** 植被模型类型：由植被组件按资源 config 生成。 */
export const VEGETATION_MODEL_TYPES: ModelType[] = [
  'vegetationTree',
  'vegetationShrub',
  'vegetationGrass',
];

/** 判断模型类型是否由植被组件构建。 */
export function isVegetationModelType(type: ModelType): boolean {
  return VEGETATION_MODEL_TYPES.includes(type);
}

/** 家具模型类型：由家具组件按资源 config 生成。 */
export const FURNITURE_MODEL_TYPES: ModelType[] = [
  'loungeChair',
  'counter',
  'car',
  'hydrant',
  'streetlight',
  'trafficlight',
  'person',
  'trashcan',
];

/** 判断模型类型是否由家具组件构建。 */
export function isFurnitureModelType(type: ModelType): boolean {
  return FURNITURE_MODEL_TYPES.includes(type);
}

/** 标绘类模型类型：由点列 / 样条路径驱动生成的线状模型。 */
export const PLOT_MODEL_TYPES: ModelType[] = [
  'fence',
  'pipe',
  'flowLine',
  'road',
  'sidewalk',
];

/** 判断模型类型是否由标绘（路径）组件构建。 */
export function isPlotModelType(type: ModelType): boolean {
  return PLOT_MODEL_TYPES.includes(type);
}

/** 标绘类模型（电子围栏 / 管道 / 流光路引 / 道路 / 人行道）的默认采样点列。 */
export function defaultPlotPoints(type: ModelType): { x: number; z: number }[] {
  if (type === 'fence') {
    return [
      { x: -5, z: -5 },
      { x: 5, z: -5 },
      { x: 5, z: 5 },
      { x: -5, z: 5 },
      { x: -5, z: -5 },
    ];
  }
  if (type === 'pipe') {
    return [
      { x: -6, z: 0 },
      { x: -2, z: 3 },
      { x: 2, z: -2 },
      { x: 6, z: 2 },
    ];
  }
  if (type === 'road') {
    return [
      { x: -10, z: 0 },
      { x: 0, z: 0 },
      { x: 10, z: 0 },
    ];
  }
  if (type === 'sidewalk') {
    return [
      { x: -10, z: 4 },
      { x: 0, z: 4 },
      { x: 10, z: 4 },
    ];
  }
  // flowLine：默认使用一条带弧度的样条曲线
  return [
    { x: -6, z: 0 },
    { x: -3, z: 4 },
    { x: 1, z: -3 },
    { x: 5, z: 1 },
    { x: 6, z: 0 },
  ];
}

export function modelTypeDefinition(type: ModelType): ModelTypeDefinition {
  return MODEL_TYPE_DEFINITIONS.find((item) => item.type === type) ?? MODEL_TYPE_DEFINITIONS[0];
}

export interface EditorToolDefinition {
  id: EditorToolId;
  label: string;
  shortcut: string;
  hint: string;
}

export const EDITOR_TOOL_DEFINITIONS: EditorToolDefinition[] = [
  { id: 'select', label: '选择', shortcut: 'Q', hint: '点选场景中的模型' },
  { id: 'translate', label: '移动', shortcut: 'W', hint: '沿轴向平移选中模型' },
  { id: 'rotate', label: '旋转', shortcut: 'E', hint: '绕轴旋转选中模型' },
  { id: 'scale', label: '缩放', shortcut: 'R', hint: '缩放选中模型' },
];

/** 画布右侧绘制工具定义：每个工具对应一种标绘模型类型，新增绘制类型只需在此追加。 */
export interface DrawToolDefinition {
  id: string;
  modelType: ModelType;
  label: string;
  hint: string;
  /** 默认路宽（米）。 */
  width: number;
  /** 默认绘制模式（直线 / 曲线）。 */
  mode: PlotDrawMode;
  /** 工具条图标 id，编辑器映射为矢量图标。 */
  icon: string;
}

export const DRAW_TOOL_DEFINITIONS: DrawToolDefinition[] = [
  {
    id: 'draw-road',
    modelType: 'road',
    label: '道路绘制',
    hint: '统一路网：公路与人行道共用节点，自动生成路口与斑马线',
    width: 8,
    mode: 'line',
    icon: 'road',
  },
];

export const QUALITY_PRESETS: Record<
  QualityLevel,
  { label: string; pixelRatio: number; shadowMapSize: number; antialias: boolean }
> = {
  high: { label: '高', pixelRatio: 2, shadowMapSize: 2048, antialias: true },
  medium: { label: '中', pixelRatio: 1.5, shadowMapSize: 1024, antialias: true },
  low: { label: '低', pixelRatio: 1, shadowMapSize: 512, antialias: false },
};

export const LIMITS = {
  maxModels: 4000,
  maxMaterials: 500,
  maxHistory: 120,
  minCameraDistance: 0.5,
  maxCameraDistance: 2000,
  minFov: 20,
  maxFov: 110,
  minSunElevation: 1,
  maxSunElevation: 89,
};

export const SNAP_STEP = 0.25;

export const DEFAULT_MODEL_NAME = '新对象';
export const DEFAULT_MATERIAL_NAME = '新材质';

/** 场景树中地形节点的保留 id：地形不是模型，用固定 id 参与选中与属性面板联动。 */
export const TERRAIN_NODE_ID = 'terrain';
export const TERRAIN_NODE_NAME = '地形';