/**
 * 现代多层商办综合体。
 *
 * 造型要点（对应方案描述）：
 *  - 框架结构，体块穿插堆叠：左右两翼塔楼上下错动、进深前后错位，
 *    中间一个体量横跨两翼形成架空门洞（灰空间），上部再退台收分；
 *  - 立面两种材质对比：竖向划分的透明玻璃幕墙（竖梃 + 层间横梃 + 深色室内背衬）
 *    与平整银灰金属单板（模块化分格），按体量分区使用；
 *  - 檐口、板块边缘设置线性照明灯带，适配夜景；
 *  - 底层为通透商业橱窗：玻璃内侧可见地坪、陈列柜台与背板灯带；
 *  - 屋顶与退台露台设置绿化（女儿墙、种植池、绿篱、灌木与小树）；
 *  - 场地配套：沿街乔木绿化、景观雕塑、人行铺装与车行道路、停车位划线。
 *
 * 参数化建模思路：标准体块单元 → 单元偏移量与高差 → 退台露台与架空层挖空
 * → 按固定模数生成竖向幕墙分格 → 叠加灯带与景观配景。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ParametricBuildContext } from '../parametric/ParametricComponent';
import { facadeTextureSet } from '../utils/facadeTextures';
import {
  createFoliageMaterials,
  pushShrub,
  type FoliageMaterials,
  type FoliageTarget,
} from '../utils/foliage';
import { buildGrassField } from '../vegetation/grassKit';
import { TreeComponent } from '../vegetation/TreeComponent';
import { LoungeChairComponent } from '../furniture/LoungeChairComponent';
import {
  BuildingComponent,
  type BuildingParams,
  type FacadePatchInput,
} from './BuildingComponent';
import {
  pushBox,
  pushFacade,
  type BuildingMaterials,
  type Vec3,
} from './buildingKit';

/** 塔楼立面做法：平整银灰金属单板 / 竖向划分的透明玻璃幕墙。 */
type TowerSkin = 'panel' | 'curtain';

/** 一个标准体块单元。 */
interface TowerBlockConfig {
  x: number;
  z: number;
  width: number;
  depth: number;
  /** 体块底面高度。 */
  bottom: number;
  /** 体块层数。 */
  floors: number;
  skin: TowerSkin;
  /** 架空层数：该层段不放幕墙，改为柱廊 + 内退背衬，形成灰空间。 */
  openBaseFloors?: number;
  /** 顶部是否做绿化露台（否则只做女儿墙压顶）。 */
  terrace?: boolean;
  /** 金属单板立面上是否叠加竖向灯带。 */
  lightJoints?: boolean;
}

/** 底层商业橱窗。 */
interface ShopFrontConfig {
  x: number;
  z: number;
  width: number;
  depth: number;
  bottom: number;
  height: number;
}

export class MixedUseOfficeComponent extends BuildingComponent {
  readonly type = 'MixedUseOffice' as const;
  readonly modelType = 'mixedUseOffice' as const;
  readonly style = '现代商办综合体';
  readonly facadeBays = 1;

  private panelMaterial!: THREE.MeshStandardMaterial;
  private trimMaterial!: THREE.MeshStandardMaterial;
  private glassMaterial!: THREE.MeshStandardMaterial;
  private lightMaterial!: THREE.MeshStandardMaterial;
  private interiorFloorMaterial!: THREE.MeshStandardMaterial;
  private pavingMaterial!: THREE.MeshStandardMaterial;
  private roadMaterial!: THREE.MeshStandardMaterial;
  /** 写实灌木材质：深浅树冠 / 叶片卡片。 */
  private foliage!: FoliageMaterials;

  private lightGeometries: THREE.BufferGeometry[] = [];
  private interiorFloorGeometries: THREE.BufferGeometry[] = [];
  private pavingGeometries: THREE.BufferGeometry[] = [];
  private roadGeometries: THREE.BufferGeometry[] = [];
  private canopyDarkGeometries: THREE.BufferGeometry[] = [];
  private canopyLightGeometries: THREE.BufferGeometry[] = [];
  private leafGeometries: THREE.BufferGeometry[] = [];
  /** ez-tree 生成的装饰乔木，构建时直接挂到建筑组上。 */
  private treeObjects: THREE.Object3D[] = [];
  /** 实例化草叶草地，构建时直接挂到建筑组上。 */
  private grassFields: THREE.Object3D[] = [];
  private treeComponent = new TreeComponent();
  /** 露台躺椅装饰，构建时直接挂到建筑组上。 */
  private loungeChairs: THREE.Object3D[] = [];
  private loungeChairComponent = new LoungeChairComponent();

  override build(context: ParametricBuildContext): THREE.Object3D {
    this.lightGeometries = [];
    this.interiorFloorGeometries = [];
    this.pavingGeometries = [];
    this.roadGeometries = [];
    this.canopyDarkGeometries = [];
    this.canopyLightGeometries = [];
    this.leafGeometries = [];
    this.treeObjects = [];
    this.grassFields = [];
    this.loungeChairs = [];

    const group = super.build(context) as THREE.Group;

    group.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      if ((mesh.material as THREE.Material) === this.glassMaterial) {
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.renderOrder = 2;
      }
    });

    this.attachMerged(group, this.lightMaterial, this.lightGeometries, 'light-strips', false);
    this.attachMerged(
      group,
      this.interiorFloorMaterial,
      this.interiorFloorGeometries,
      'interior-floor',
      false,
    );
    // 大面积水平铺装不投射阴影，并整体向后偏移深度：
    // 避免大平面自阴影（shadow acne）与掠射角深度争夺造成的闪烁。
    this.attachMerged(group, this.pavingMaterial, this.pavingGeometries, 'site-paving', false);
    this.attachMerged(group, this.roadMaterial, this.roadGeometries, 'site-road', false);

    // 写实绿化：灌木体块与叶片卡片分别合并，草坪与草簇改为实例化草叶。
    // 灌木体块正常投影以保留落影，叶片卡片不投影。
    this.attachMerged(group, this.foliage.canopyDark, this.canopyDarkGeometries, 'foliage-dark');
    this.attachMerged(group, this.foliage.canopyLight, this.canopyLightGeometries, 'foliage-light');
    this.attachMerged(group, this.foliage.leaf, this.leafGeometries, 'foliage-leaf', false);
    // 装饰乔木：直接使用绿植组件（ez-tree）生成的整棵树，枝干与叶片随树一起挂载。
    this.treeObjects.forEach((tree) => group.add(tree));
    // 草坪：直接挂载实例化草叶草地（垫层 + 草叶实例）。
    this.grassFields.forEach((grass) => group.add(grass));
    // 躺椅装饰：直接挂载家具组件构建的整把躺椅。
    this.loungeChairs.forEach((chair) => group.add(chair));

    return group;
  }

  protected createMaterials(
    params: BuildingParams,
    context: ParametricBuildContext,
  ): BuildingMaterials {
    // 平整银灰金属单板：细窄条形窗 + 模块化板缝。
    const panel = facadeTextureSet({
      wallColor: params.wallColor,
      accentColor: params.accentColor,
      glassColor: params.glassColor,
      frameColor: params.accentColor,
      bays: this.facadeBays,
      floors: 1,
      windowRatio: params.windowRatio,
      pattern: 'metalPanel',
    });

    this.panelMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: panel.map,
      roughnessMap: panel.roughnessMap,
      normalMap: panel.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 1,
      metalness: 0.4,
      envMapIntensity: 1.1,
    });
    this.panelMaterial.userData.__owned = true;
    this.panelMaterial.userData.__textures = [panel.map, panel.roughnessMap, panel.normalMap];

    const structure = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#9aa1a8'),
      roughness: context.roughness ?? 0.8,
      metalness: 0.08,
    });
    structure.userData.__owned = true;

    // 深色金属收边：幕墙竖梃、横梃、女儿墙、雨棚。不用 polygonOffset 抢深度。
    this.trimMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.accentColor),
      roughness: 0.42,
      metalness: 0.35,
    });
    this.trimMaterial.userData.__owned = true;

    this.glassMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.glassColor),
      roughness: 0.16,
      metalness: 0.08,
      transparent: true,
      opacity: 0.24,
      envMapIntensity: 1.4,
      depthWrite: false,
    });
    this.glassMaterial.userData.__owned = true;

    // 线性灯带：檐口、板块边缘、雨棚与门洞过梁的夜景照明。
    this.lightMaterial = new THREE.MeshStandardMaterial({
      color: 0xfff4e4,
      emissive: new THREE.Color(0xffd9a8),
      emissiveIntensity: 1.6,
      roughness: 0.4,
      metalness: 0,
    });
    this.lightMaterial.userData.__owned = true;

    const lobby = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.lobbyColor),
      roughness: 0.62,
      metalness: 0.04,
      envMapIntensity: 0.8,
    });
    lobby.userData.__owned = true;

    const plant = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#4f7f47'),
      roughness: 0.95,
      metalness: 0.02,
    });
    plant.userData.__owned = true;

    // 室内地坪 / 场地铺装：漫反射为主，抑制大平面高光扫掠闪烁。
    this.interiorFloorMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.lobbyColor),
      roughness: 0.72,
      metalness: 0.02,
      envMapIntensity: 0.5,
    });
    this.interiorFloorMaterial.userData.__owned = true;

    this.pavingMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#cfcdc6'),
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.4,
      polygonOffset: true,
      polygonOffsetFactor: 4,
      polygonOffsetUnits: 4,
    });
    this.pavingMaterial.userData.__owned = true;

    this.roadMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#3d4247'),
      roughness: 0.94,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: 3,
      polygonOffsetUnits: 3,
    });
    this.roadMaterial.userData.__owned = true;

    this.foliage = createFoliageMaterials();

    return {
      facade: this.panelMaterial,
      structure,
      accent: this.trimMaterial,
      glass: this.glassMaterial,
      lobby,
      plant,
    };
  }

  protected buildMassing(): void {
    const p = this.p;
    const width = Math.max(18, p.width);
    const depth = Math.max(14, p.depth);
    const floorHeight = p.floorHeight;
    // 商办综合体为多层：4~16 层。
    const floors = Math.min(16, Math.max(4, Math.round(p.floors)));
    const podiumFloors = Math.min(3, Math.max(1, Math.round(p.podiumFloors)));
    const podiumHeight = floorHeight * 1.3 * podiumFloors;
    const towerFloors = Math.max(2, floors - podiumFloors);

    this.buildSite(width, depth);
    this.buildPodium(width, depth, podiumHeight, floorHeight);
    this.buildTowers(width, depth, podiumHeight, floorHeight, towerFloors);
    this.buildLandscape(width, depth);
  }

  /** 场地：铺装基座、人行道、车行道、路缘、停车位划线、入口台阶。 */
  private buildSite(width: number, depth: number): void {
    const siteZ = depth * 0.16;
    const siteDepth = depth + 20;

    // 铺装基座整体沉入地面，顶面低于建筑地坪，避免深度争夺。
    this.addPavingBox([width + 12, 0.14, siteDepth], [0, -0.01, siteZ]);

    const frontEdge = depth / 2 + 0.9;
    // 人行空间：铺装带 + 分缝条。
    const walkDepth = 5.2;
    const walkZ = frontEdge + walkDepth / 2;
    this.addPavingBox([width + 10, 0.2, walkDepth], [0, 0.1, walkZ]);
    const jointCount = Math.max(4, Math.round((width + 10) / 2.4));
    for (let i = 1; i < jointCount; i += 1) {
      const jx = -(width + 10) / 2 + (width + 10) * (i / jointCount);
      this.addBox('accent', [0.07, 0.03, walkDepth - 0.3], [jx, 0.21, walkZ]);
    }

    // 车行空间：沥青路面 + 停车位划线。
    const roadDepth = 7.2;
    const roadZ = walkZ + walkDepth / 2 + 0.6 + roadDepth / 2;
    this.addRoadBox([width + 14, 0.18, roadDepth], [0, 0.09, roadZ]);
    const bayCount = Math.max(3, Math.round((width + 8) / 3.2));
    for (let i = 0; i < bayCount; i += 1) {
      const bx = -(width + 6) / 2 + (width + 6) * ((i + 0.5) / bayCount);
      this.addBox('lobby', [0.09, 0.04, 2.6], [bx, 0.19, roadZ - 1.6]);
    }
    for (const side of [-1, 1] as const) {
      this.addBox('lobby', [0.09, 0.04, 5.2], [
        side * ((width + 6) / 2 - 0.4),
        0.19,
        roadZ - 0.2,
      ]);
    }

    // 路缘石：人行道与车行道之间。
    this.addBox('accent', [width + 10, 0.26, 0.3], [0, 0.13, walkZ + walkDepth / 2 + 0.15]);

    // 入口台阶：由广场铺装逐级抬升至人行步道。
    for (let i = 0; i < 2; i += 1) {
      const stepH = 0.1 + i * 0.1;
      const stepZ = frontEdge - 1.05 + i * 0.7;
      this.addPavingBox([width * 0.3 - (1 - i) * 1.6, stepH, 0.7], [0, stepH / 2, stepZ]);
    }
  }

  /** 商业裙房：两翼体量 + 中间架空门洞 + 底层通透商业橱窗。 */
  private buildPodium(
    width: number,
    depth: number,
    podiumHeight: number,
    floorHeight: number,
  ): void {
    const gapWidth = width * 0.24;
    const wingWidth = (width - gapWidth) / 2;
    const podiumDepth = depth * 0.9;
    const podiumZ = -depth * 0.03;
    const shopHeight = floorHeight * 1.3;
    const podiumFront = podiumZ + podiumDepth / 2;
    // 底层商业空间净深：橱窗玻璃到室内背衬。
    const shopDepth = 2.9;

    for (const side of [-1, 1] as const) {
      const wingX = side * (gapWidth / 2 + wingWidth / 2);

      // 裙房实体（框架结构）：橱窗以上为实体，底层内退形成可透视的商业空间。
      this.addBox('structure', [wingWidth, podiumHeight - shopHeight, podiumDepth], [
        wingX,
        (shopHeight + podiumHeight) / 2,
        podiumZ,
      ]);
      // 底层后部实体：顶面向上嵌入上部箱体 0.4m。
      // 若两块箱体顶/底面在 shopHeight 处严格共面，合并后会出现二阶楼板
      // 深度争夺导致的黑色闪烁，因此必须用体积穿插而非贴合。
      const backFillTop = shopHeight + 0.4;
      this.addBox('structure', [wingWidth, backFillTop, podiumDepth - shopDepth], [
        wingX,
        backFillTop / 2,
        podiumZ - shopDepth / 2,
      ]);
      // 底层两侧封墙，避免斜视穿透；顶部嵌入上部箱体，避免与二层楼板面共面。
      const sideWallH = shopHeight + 0.4;
      for (const dir of [-1, 1] as const) {
        this.addBox('structure', [0.3, sideWallH, shopDepth], [
          wingX + dir * (wingWidth / 2 - 0.15),
          sideWallH / 2,
          podiumFront - shopDepth / 2,
        ]);
      }

      // 橱窗以上的裙房立面：平整银灰金属单板。
      const cladBottom = shopHeight;
      const cladHeight = podiumHeight - cladBottom;
      const cladY = cladBottom + cladHeight / 2;
      this.addFacade({
        width: wingWidth,
        height: cladHeight,
        x: wingX,
        y: cladY,
        z: podiumZ + podiumDepth / 2 + 0.03,
      });
      this.addFacade({
        width: wingWidth,
        height: cladHeight,
        x: wingX,
        y: cladY,
        z: podiumZ - podiumDepth / 2 - 0.03,
        rotationY: Math.PI,
      });
      for (const dir of [-1, 1] as const) {
        this.addFacade({
          width: podiumDepth,
          height: podiumHeight,
          x: wingX + dir * (wingWidth / 2 + 0.03),
          y: podiumHeight / 2,
          z: podiumZ,
          rotationY: dir > 0 ? Math.PI / 2 : -Math.PI / 2,
        });
      }

      // 底层通透商业橱窗。
      this.buildShopFront({
        x: wingX,
        z: podiumZ,
        width: wingWidth,
        depth: podiumDepth,
        bottom: 0,
        height: shopHeight,
      });

      // 雨棚：出挑 1.8m，外缘线性灯带。
      const canopyZ = podiumZ + podiumDepth / 2 + 0.9;
      this.addBox('accent', [wingWidth * 0.94, 0.24, 2.0], [wingX, shopHeight + 0.14, canopyZ]);
      this.addLightStrip([wingWidth * 0.9, 0.06, 0.07], [
        wingX,
        shopHeight + 0.02,
        canopyZ + 1.0,
      ]);

      // 裙房檐口灯带。
      this.addLightStrip([wingWidth - 0.5, 0.07, 0.1], [
        wingX,
        podiumHeight - 0.16,
        podiumZ + podiumDepth / 2 + 0.16,
      ]);
    }

    // 架空门洞：过梁跨接两翼，梁下设置灯带，形成灰空间门洞。
    // 过梁顶面下沉 0.06m，避免与裙房体块顶面（同为 podiumHeight）共面闪烁。
    const gapZ = podiumZ + podiumDepth / 2;
    this.addBox('accent', [gapWidth + 0.6, 0.5, podiumDepth * 0.94], [
      0,
      podiumHeight - 0.31,
      podiumZ,
    ]);
    this.addLightStrip([gapWidth - 0.4, 0.06, 0.08], [
      0,
      podiumHeight - 0.62,
      podiumZ + podiumDepth * 0.47 + 0.06,
    ]);
    // 门洞两侧通高框架柱：柱顶嵌入过梁内部，避免与梁面共面。
    for (const side of [-1, 1] as const) {
      const colH = podiumHeight - 0.12;
      this.addBox('structure', [0.7, colH, 0.7], [
        side * (gapWidth / 2 - 0.2),
        colH / 2,
        gapZ - 0.35,
      ]);
    }
    // 门洞内两侧墙面灯带，强化架空进深。
    for (const side of [-1, 1] as const) {
      this.addLightStrip([0.06, podiumHeight * 0.42, 0.06], [
        side * (gapWidth / 2 - 0.08),
        podiumHeight * 0.32,
        gapZ,
      ]);
    }
  }

  /** 底层商业橱窗：玻璃 + 竖梃 + 室内背衬 + 陈列柜台 + 背板灯带。 */
  private buildShopFront(config: ShopFrontConfig): void {
    const { x, z, width, depth, bottom, height } = config;
    const front = z + depth / 2;
    const glassBottom = bottom + 0.24;
    const glassTop = bottom + height - 0.05;
    const glassHeight = Math.max(1.2, glassTop - glassBottom);
    const glassY = (glassBottom + glassTop) / 2;

    // 室内地坪（底面沉入基座，避免与场地铺装共面）。
    this.addInteriorFloorBox([width - 0.8, 0.26, depth - 0.8], [x, 0.07, z]);

    // 室内背衬墙面：内退 2.6m，形成真实进深，同时避免透过玻璃看到天空。
    this.addPanel('accent', {
      width: width - 1.4,
      height: glassHeight - 0.15,
      x,
      y: glassY,
      z: front - 2.6,
    });

    // 橱窗玻璃。
    this.addPanel('glass', {
      width: width - 0.5,
      height: glassHeight,
      x,
      y: glassY,
      z: front + 0.02,
    });

    // 陈列柜台：柜台体 + 台面板 + 背板灯带。
    const counterCount = Math.max(2, Math.round(width / 4.6));
    const span = (width - 2.6) / counterCount;
    for (let i = 0; i < counterCount; i += 1) {
      const cx = x - width / 2 + 1.3 + span * (i + 0.5);
      const counterTop = bottom + 1.05;
      this.addBox('lobby', [span * 0.62, 1.0, 0.8], [cx, counterTop - 0.5, front - 1.75]);
      this.addBox('accent', [span * 0.64, 0.09, 0.9], [cx, counterTop + 0.02, front - 1.75]);
      this.addLightStrip([span * 0.5, 0.26, 0.05], [cx, counterTop + 0.5, front - 2.12]);
      // 陈列商品：轻质展台，底部嵌入台面板，避免悬空。
      this.addBox('lobby', [span * 0.22, 0.34, 0.4], [cx, counterTop + 0.19, front - 1.75]);
    }

    // 竖梃：按 1.7m 模数加密。
    const bays = Math.max(3, Math.round(width / 1.7));
    for (let i = 1; i < bays; i += 1) {
      const mx = x - width / 2 + (width * i) / bays;
      this.addBox('accent', [0.09, glassHeight, 0.18], [mx, glassY, front + 0.06]);
    }
    // 上下横梃与门槛。
    this.addBox('accent', [width - 0.4, 0.16, 0.24], [x, glassTop + 0.08, front + 0.06]);
    this.addBox('accent', [width - 0.4, 0.22, 0.3], [x, glassBottom - 0.11, front + 0.06]);
  }

  /** 塔楼体块群：两翼错动 + 中间跨接体量 + 上部退台。 */
  private buildTowers(
    width: number,
    depth: number,
    podiumHeight: number,
    floorHeight: number,
    towerFloors: number,
  ): void {
    const gapWidth = width * 0.24;
    const wingWidth = (width - gapWidth) / 2;
    const podiumZ = -depth * 0.03;

    // 左翼：下部平整金属单板 + 上部退台玻璃幕墙体量（向前出挑）。
    const leftX = -width / 2 + wingWidth * 0.5 - 1.0;
    const leftWidth = wingWidth * 0.92;
    const leftDepth = depth * 0.78;
    const leftZ = podiumZ + depth * 0.04;
    const leftLowFloors = Math.max(3, towerFloors - 3);
    const leftUpFloors = Math.max(1, towerFloors - leftLowFloors);

    this.addTowerBlock({
      x: leftX,
      z: leftZ,
      width: leftWidth,
      depth: leftDepth,
      bottom: podiumHeight,
      floors: leftLowFloors,
      skin: 'panel',
      terrace: true,
      lightJoints: true,
    });
    this.addTowerBlock({
      x: leftX - leftWidth * 0.07,
      z: leftZ + depth * 0.06,
      width: leftWidth * 0.74,
      depth: leftDepth * 0.82,
      bottom: podiumHeight + leftLowFloors * floorHeight,
      floors: leftUpFloors,
      skin: 'curtain',
      terrace: true,
    });

    // 右翼：下部金属单板 + 上部退台玻璃幕墙（后退收分）。
    const rightX = width / 2 - wingWidth * 0.5 + 0.8;
    const rightWidth = wingWidth * 0.88;
    const rightDepth = depth * 0.72;
    const rightZ = podiumZ - depth * 0.05;
    const rightLowFloors = Math.max(2, towerFloors - 4);
    const rightUpFloors = Math.max(1, towerFloors - rightLowFloors);

    this.addTowerBlock({
      x: rightX,
      z: rightZ,
      width: rightWidth,
      depth: rightDepth,
      bottom: podiumHeight,
      floors: rightLowFloors,
      skin: 'panel',
      terrace: true,
      lightJoints: true,
    });
    this.addTowerBlock({
      x: rightX + rightWidth * 0.05,
      z: rightZ - depth * 0.05,
      width: rightWidth * 0.72,
      depth: rightDepth * 0.8,
      bottom: podiumHeight + rightLowFloors * floorHeight,
      floors: rightUpFloors,
      skin: 'curtain',
      terrace: true,
    });

    // 中间体量：横跨两翼并后退，首层架空（柱廊灰空间）。
    const bridgeWidth = gapWidth + wingWidth * 0.42;
    const bridgeDepth = depth * 0.66;
    const bridgeZ = podiumZ - depth * 0.1;
    const bridgeFloors = Math.max(2, towerFloors - 2);

    this.addTowerBlock({
      x: 0,
      z: bridgeZ,
      width: bridgeWidth,
      depth: bridgeDepth,
      bottom: podiumHeight,
      floors: bridgeFloors,
      skin: 'curtain',
      openBaseFloors: 1,
      terrace: true,
    });
  }

  /** 单个体块单元：核心实体 + 立面做法 + 层间分格 + 檐口灯带 + 顶部退台。 */
  private addTowerBlock(config: TowerBlockConfig): void {
    const floorHeight = this.p.floorHeight;
    const { x, z, width, depth, bottom, floors } = config;
    const height = floors * floorHeight;
    const top = bottom + height;
    const front = z + depth / 2;
    const back = z - depth / 2;
    const centerY = bottom + height / 2;
    const openHeight = (config.openBaseFloors ?? 0) * floorHeight;

    // 按固定模数划分竖向分格。
    const moduleWidth = Math.max(2.2, this.p.bayWidth * 0.8);
    const bays = Math.max(2, Math.round(width / moduleWidth));
    const bay = width / bays;

    // 框架结构核心体：架空层段留空，形成通透灰空间。
    // 底部下沉 0.35m 嵌入下方体量（裙房顶面或下一段体块顶面），
    // 避免顶/底面严格共面造成的深度争夺闪烁。
    const coreSink = 0.35;
    const coreBottom = bottom + openHeight;
    const coreHeight = Math.max(0.2, height - openHeight);
    this.addBox('structure', [width, coreHeight + coreSink, depth], [
      x,
      coreBottom + coreHeight / 2 - coreSink / 2,
      z,
    ]);

    if (config.skin === 'panel') {
      // 平整银灰金属单板：四面覆板，留 3cm 缝隙避免共面。
      this.addFacade({ width, height, x, y: centerY, z: front + 0.03 });
      this.addFacade({
        width,
        height,
        x,
        y: centerY,
        z: back - 0.03,
        rotationY: Math.PI,
      });
      this.addFacade({
        width: depth,
        height,
        x: x - width / 2 - 0.03,
        y: centerY,
        z,
        rotationY: -Math.PI / 2,
      });
      this.addFacade({
        width: depth,
        height,
        x: x + width / 2 + 0.03,
        y: centerY,
        z,
        rotationY: Math.PI / 2,
      });

      // 板块边缘竖向灯带：每隔一个开间一道。
      if (config.lightJoints) {
        for (let i = 1; i < bays; i += 2) {
          const lx = x - width / 2 + bay * i;
          this.addLightStrip([0.07, height * 0.94, 0.05], [lx, centerY, front + 0.08]);
        }
      }
    } else {
      // 竖向划分的透明玻璃幕墙。
      const glassBottom = bottom + openHeight;
      const glassTop = top - 0.32;
      const glassHeight = Math.max(1.2, glassTop - glassBottom);
      const glassY = (glassBottom + glassTop) / 2;

      // 室内背衬墙面：内退 0.85m，形成进深并遮挡天空。
      this.addPanel('accent', {
        width: width - 1.2,
        height: glassHeight - 0.1,
        x,
        y: glassY,
        z: front - 0.85,
      });
      this.addPanel('accent', {
        width: width - 1.2,
        height: glassHeight - 0.1,
        x,
        y: glassY,
        z: back + 0.85,
        rotationY: Math.PI,
      });
      this.addPanel('accent', {
        width: depth - 1.2,
        height: glassHeight - 0.1,
        x: x - width / 2 + 0.85,
        y: glassY,
        z,
        rotationY: -Math.PI / 2,
      });
      this.addPanel('accent', {
        width: depth - 1.2,
        height: glassHeight - 0.1,
        x: x + width / 2 - 0.85,
        y: glassY,
        z,
        rotationY: Math.PI / 2,
      });

      // 四面透明玻璃幕墙：与结构面错开 6cm，避免共面闪烁。
      this.addPanel('glass', {
        width: width - 0.1,
        height: glassHeight,
        x,
        y: glassY,
        z: front + 0.06,
      });
      this.addPanel('glass', {
        width: width - 0.1,
        height: glassHeight,
        x,
        y: glassY,
        z: back - 0.06,
        rotationY: Math.PI,
      });
      this.addPanel('glass', {
        width: depth - 0.1,
        height: glassHeight,
        x: x - width / 2 - 0.06,
        y: glassY,
        z,
        rotationY: -Math.PI / 2,
      });
      this.addPanel('glass', {
        width: depth - 0.1,
        height: glassHeight,
        x: x + width / 2 + 0.06,
        y: glassY,
        z,
        rotationY: Math.PI / 2,
      });

      // 层间横梃：每层一道，强化水平分格。
      for (let floor = 0; floor <= floors; floor += 1) {
        const fy = Math.min(glassBottom + floor * floorHeight, glassTop);
        this.addBox('accent', [width + 0.16, 0.1, 0.18], [x, fy, front + 0.06]);
        this.addBox('accent', [width + 0.16, 0.1, 0.18], [x, fy, back - 0.06]);
        this.addBox('accent', [0.18, 0.1, depth + 0.16], [x - width / 2 - 0.06, fy, z]);
        this.addBox('accent', [0.18, 0.1, depth + 0.16], [x + width / 2 + 0.06, fy, z]);
      }

      // 竖向竖梃：按固定模数生成，形成竖向划分的幕墙分格。
      for (let i = 0; i <= bays; i += 1) {
        const mx = x - width / 2 + bay * i;
        this.addBox('accent', [0.09, glassHeight, 0.18], [mx, glassY, front + 0.06]);
        this.addBox('accent', [0.09, glassHeight, 0.18], [mx, glassY, back - 0.06]);
      }
      const sideBays = Math.max(2, Math.round(depth / moduleWidth));
      const sideBay = depth / sideBays;
      for (let i = 0; i <= sideBays; i += 1) {
        const mz = z - depth / 2 + sideBay * i;
        this.addBox('accent', [0.18, glassHeight, 0.09], [x - width / 2 - 0.06, glassY, mz]);
        this.addBox('accent', [0.18, glassHeight, 0.09], [x + width / 2 + 0.06, glassY, mz]);
      }

      // 架空层柱廊：结构柱 + 顶部楼板 + 梁下灯带，形成灰空间。
      if (openHeight > 0) {
        // 柱底下沉 0.15m 埋入下方体量，柱顶收进上部楼板内 0.1m。
        const colH = openHeight + 0.05;
        for (let i = 0; i <= bays; i += 1) {
          const cx = x - width / 2 + bay * i;
          this.addBox('structure', [0.5, colH, 0.5], [cx, bottom + colH / 2 - 0.15, front - 0.3]);
          this.addBox('structure', [0.5, colH, 0.5], [cx, bottom + colH / 2 - 0.15, back + 0.3]);
        }
        // 架空层顶板：与核心体底面错开，避免共面。
        this.addBox('accent', [width + 0.3, 0.2, depth + 0.3], [x, bottom + openHeight - 0.1, z]);
        this.addLightStrip([width - 0.6, 0.05, 0.06], [
          x,
          bottom + openHeight - 0.26,
          front - 0.32,
        ]);
        this.addLightStrip([width - 0.6, 0.05, 0.06], [
          x,
          bottom + openHeight - 0.26,
          back + 0.32,
        ]);
      }
    }

    // 顶部檐口收边：封住幕墙顶部与压顶之间的结构带（略高于屋面板，避免共面）。
    this.addBox('accent', [width + 0.2, 0.4, 0.26], [x, top - 0.19, front + 0.04]);
    this.addBox('accent', [width + 0.2, 0.4, 0.26], [x, top - 0.19, back - 0.04]);
    this.addBox('accent', [0.26, 0.4, depth + 0.2], [x - width / 2 - 0.04, top - 0.19, z]);
    this.addBox('accent', [0.26, 0.4, depth + 0.2], [x + width / 2 + 0.04, top - 0.19, z]);

    // 顶部女儿墙压顶：底面下沉 0.1m 嵌入屋面板，避免与体块顶面共面闪烁。
    const parapetH = 0.52;
    const parapetT = 0.22;
    const parapetSink = 0.1;
    const parapetHH = parapetH + parapetSink;
    const parapetY = top + parapetH / 2 - parapetSink / 2;
    this.addBox('accent', [width + 0.16, parapetHH, parapetT], [x, parapetY, front + 0.02]);
    this.addBox('accent', [width + 0.16, parapetHH, parapetT], [x, parapetY, back - 0.02]);
    this.addBox('accent', [parapetT, parapetHH, depth + 0.16], [x - width / 2 - 0.02, parapetY, z]);
    this.addBox('accent', [parapetT, parapetHH, depth + 0.16], [x + width / 2 + 0.02, parapetY, z]);

    // 檐口线性灯带：四面环绕，嵌在收边板外侧，适配夜景。
    this.addLightStrip([width - 0.3, 0.07, 0.08], [x, top - 0.12, front + 0.19]);
    this.addLightStrip([width - 0.3, 0.07, 0.08], [x, top - 0.12, back - 0.19]);
    this.addLightStrip([0.08, 0.07, depth - 0.3], [x - width / 2 - 0.19, top - 0.12, z]);
    this.addLightStrip([0.08, 0.07, depth - 0.3], [x + width / 2 + 0.19, top - 0.12, z]);

    // 退台露台绿化。
    if (config.terrace) {
      this.addRoofTerrace(x, z, width - 0.7, depth - 0.7, top);
    }
  }

  /** 退台露台绿化：草坪 + 金属种植池 + 绿篱 + 灌木簇 + 小树。 */
  private addRoofTerrace(
    x: number,
    z: number,
    width: number,
    depth: number,
    y: number,
  ): void {
    // 草坪：实例化草叶草地，垫层下沉嵌入屋面板，草叶从露台面向上生长。
    this.addGrass(x, z, width, depth, y + 0.08, 2101 + Math.round(x + z), 0.14);

    // 前后两排种植池 + 连续绿篱。
    // 种植池底面抬到草坪顶面之下 0.05m，避免同时与屋面板、草坪顶面共面。
    const planterH = 0.42;
    const planterD = 0.5;
    const stripW = width * 0.62;
    for (const side of [-1, 1] as const) {
      const pz = z + side * (depth / 2 - 0.45 - planterD / 2);
      const planterH2 = planterH - 0.05;
      this.addBox('accent', [stripW, planterH2, planterD], [
        x,
        y + 0.05 + planterH2 / 2,
        pz,
      ]);
      // 绿篱改为多簇写实灌木：叶团高低错落 + 叶片卡片，不再是光滑圆球。
      const hedgeCount = Math.max(4, Math.round(stripW / 0.6));
      for (let i = 0; i < hedgeCount; i += 1) {
        const gx = x - stripW / 2 + stripW * ((i + 0.5) / hedgeCount);
        this.addShrub(gx, y + planterH - 0.08, pz, 0.32, 3000 + i * 7 + (side > 0 ? 500 : 0), 6);
      }
    }

    // 中央灌木簇：多簇写实灌木，大小错落。
    for (let i = 0; i < 3; i += 1) {
      const cx = x - width * 0.26 + width * 0.52 * ((i + 0.5) / 3);
      const cz = z + (i % 2 === 0 ? -depth * 0.14 : depth * 0.16);
      this.addShrub(cx, y + 0.05, cz, 0.46 + (i % 2 === 0 ? 0.1 : 0), 4200 + i * 11);
    }

    // 小树：程序化乔木，尺度收小以适配屋顶露台，避免树冠越出女儿墙。
    for (const tx of [x - width * 0.3, x + width * 0.3] as const) {
      const tz = z - depth * 0.18;
      this.addTree(tx, y + 0.05, tz, 0.58, 5100 + Math.round(tx * 3 + tz));
    }

    // 躺椅装饰：露台前侧两张朝外的躺椅，供休憩观景。
    this.addLoungeChair(x - width * 0.22, y + 0.08, z + depth * 0.2, 0, 1);
    this.addLoungeChair(x + width * 0.22, y + 0.08, z + depth * 0.2, 0, 1);
  }

  /** 场地景观：沿街乔木、草坪带、绿化池、景观雕塑与广场灯柱。 */
  private buildLandscape(width: number, depth: number): void {
    const frontEdge = depth / 2 + 0.9;
    const walkZ = frontEdge + 5.2 / 2;

    // 建筑与步行道之间的草坪带：中间留出入口通道，两侧铺写实草坪。
    const lawnDepth = 2.3;
    const lawnZ = frontEdge - lawnDepth / 2 - 0.1;
    const gapHalf = width * 0.2;
    const segW = (width + 6) / 2 - gapHalf;
    for (const side of [-1, 1] as const) {
      const cx = side * (gapHalf + segW / 2);
      // 草坪底面落到场地基座内部，避免与基座顶面共面。
      this.addGrass(cx, lawnZ, segW, lawnDepth, 0.16, 6100 + (side > 0 ? 1 : 0), 0.16);
    }

    // 沿街乔木：种在人行道靠路缘一侧，与建筑立面留足净距，树冠不会插进幕墙。
    const treeSpan = width + 8;
    const treeCount = Math.max(3, Math.round(treeSpan / 5.2));
    const treeZ = frontEdge + 4.0;
    // 雕塑占地位置，乔木要绕开，避免树干穿过雕塑基座。
    const sculptureX = -width * 0.28;
    for (let i = 0; i < treeCount; i += 1) {
      const tx = -treeSpan / 2 + treeSpan * ((i + 0.5) / treeCount);
      if (Math.abs(tx) < gapHalf + 1.2) continue;
      if (Math.abs(tx - sculptureX) < 2.8) continue;
      // 树池：铺装上的方形草坪，把树干根部收口。
      this.addGrass(tx, treeZ, 1.5, 1.5, 0.26, 7100 + i * 37, 0.12);
      const scale = 0.82 + (i % 3) * 0.07;
      this.addTree(tx, 0.1, treeZ, scale, 7100 + i * 37, (i % 2 === 0 ? 1 : -1) * 0.14);
    }

    // 建筑两侧绿化池 + 写实灌木丛。
    for (const side of [-1, 1] as const) {
      const px = side * (width / 2 + 2.2);
      const pz = frontEdge + 1.4;
      this.addBox('accent', [1.6, 0.5, 2.4], [px, 0.25, pz]);
      this.addShrub(px, 0.42, pz - 0.62, 0.44, 8200 + (side > 0 ? 1 : 0));
      this.addShrub(px, 0.42, pz + 0.6, 0.38, 8300 + (side > 0 ? 1 : 0));
    }

    // 景观雕塑：基座 + 扭转叠合金属片 + 立环。
    const sx = sculptureX;
    const sz = walkZ + 0.6;
    this.addBox('accent', [1.9, 0.3, 1.9], [sx, 0.25, sz]);
    for (let i = 0; i < 5; i += 1) {
      const blade = new THREE.BoxGeometry(1.35, 0.14, 0.36);
      blade.rotateY(i * 0.44);
      blade.rotateZ(0.1);
      blade.translate(sx, 0.55 + i * 0.3, sz);
      this.addGeometry('accent', blade);
    }
    const ring = new THREE.TorusGeometry(0.95, 0.12, 10, 36);
    ring.translate(sx, 1.7, sz);
    this.addGeometry('accent', ring);

    // 广场灯柱：柱身 + 发光灯头。
    for (const side of [-1, 1] as const) {
      for (let i = 0; i < 2; i += 1) {
        const lx = side * (width * 0.34 + i * 5.2);
        const lz = walkZ - 1.2;
        this.addBox('accent', [0.14, 3.0, 0.14], [lx, 1.5, lz]);
        this.addLightStrip([0.42, 0.1, 0.42], [lx, 3.02, lz]);
      }
    }
  }

  private addLightStrip(size: Vec3, center: Vec3): void {
    pushBox(this.lightGeometries, size, center);
  }

  private addInteriorFloorBox(size: Vec3, center: Vec3): void {
    pushBox(this.interiorFloorGeometries, size, center);
  }

  private addPavingBox(size: Vec3, center: Vec3): void {
    pushBox(this.pavingGeometries, size, center);
  }

  private addRoadBox(size: Vec3, center: Vec3): void {
    pushBox(this.roadGeometries, size, center);
  }

  /** 绿化几何目标：深浅树冠 / 叶片卡片各自对应的分桶。 */
  private foliageTarget(): FoliageTarget {
    return {
      canopyDark: this.canopyDarkGeometries,
      canopyLight: this.canopyLightGeometries,
      leaf: this.leafGeometries,
    };
  }

  /**
   * 草地：实例化草叶（垫层 + 草叶实例），`y` 为草面标高（草根所在水平面）。
   * 顶面落到基座 / 屋面板上时，用 `bedThickness` 让垫层向下填充以遮住底部。
   */
  private addGrass(
    x: number,
    z: number,
    width: number,
    depth: number,
    y: number,
    seed: number,
    bedThickness = 0.1,
  ): void {
    this.grassFields.push(
      buildGrassField({
        x,
        z,
        width,
        depth,
        y,
        seed,
        bedThickness,
        height: 0.32,
        density: 200,
        bladeWidth: 0.06,
      }),
    );
  }

  /** 装饰乔木：复用绿植组件（ez-tree 的 Oak 预设），尺度随参数收小。 */
  private addTree(
    x: number,
    y: number,
    z: number,
    scale: number,
    seed: number,
    lean = 0,
  ): void {
    const tree = this.treeComponent.build({
      params: {
        preset: 'Oak Large',
        trunkHeight: 4.5 * scale,
        // 组件面板的种子范围是 1~999，把建筑侧的种子折叠进该区间以保持姿态差异。
        seed: 1 + (Math.abs(Math.round(seed)) % 998),
        lean,
        color: '#4e8a46',
        roughness: 0.95,
        metalness: 0,
      },
      points: [],
      color: '#4e8a46',
      texture: null,
    });
    tree.position.set(x, y, z);
    this.treeObjects.push(tree);
  }

  /** 装饰躺椅：复用家具组件（庭院躺椅预设），尺度与朝向随参数控制。 */
  private addLoungeChair(
    x: number,
    y: number,
    z: number,
    rotationY: number,
    scale: number,
  ): void {
    const chair = this.loungeChairComponent.build({
      params: {
        width: 1.9 * scale,
        depth: 0.72 * scale,
        height: 0.9 * scale,
        color: '#c8a15c',
        legColor: '#4e4438',
        roughness: 0.72,
        metalness: 0.05,
      },
      points: [],
      color: '#c8a15c',
      texture: null,
    });
    chair.position.set(x, y, z);
    chair.rotation.y = rotationY;
    this.loungeChairs.push(chair);
  }

  private addShrub(
    x: number,
    y: number,
    z: number,
    radius: number,
    seed: number,
    cards?: number,
  ): void {
    pushShrub(this.foliageTarget(), { x, y, z, radius, seed, cards });
  }

  /** 将材质专属几何体合并为单个网格并挂到建筑组上。 */
  private attachMerged(
    group: THREE.Group,
    material: THREE.Material,
    geometries: THREE.BufferGeometry[],
    name: string,
    castShadow = true,
  ): void {
    if (geometries.length === 0) {
      return;
    }
    const merged = mergeGeometries(geometries, false);
    geometries.forEach((geometry) => geometry.dispose());
    if (!merged) {
      return;
    }
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}