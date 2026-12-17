/**
 * 现代多层商业综合体（购物中心 MALL，最高五层）。
 *
 * 造型要点（对应方案效果图）：
 *  - 体块穿插咬合的非对称组合：左翼浅金色饰面板体量最高，
 *    右翼银灰波纹金属体量较低并在后部升起一个塔块，
 *    前部一块通透玻璃体量悬挑两层、横跨左右两翼并出挑于主入口之上；
 *  - 底层为通高通透玻璃幕墙：主入口大面落地玻璃，玻璃内侧可见
 *    中庭地坪、框架柱网、陈列柜台与背板灯箱，形成真实室内进深；
 *  - 立面材质分板块设计：浅金色模块化拼接饰面板 / 银灰竖向波纹金属板 /
 *    通透玻璃幕墙，三者按体块分区，层间用深色金属收边；
 *  - 左翼前角为四分之一圆弧曲面玻璃幕墙，带弧形竖梃与层间环带；
 *  - 多层退台：左翼屋顶花园、右翼屋顶绿化平台、玻璃体量屋顶绿化平台，
 *    均设女儿墙、种植池、绿篱与灌木；
 *  - 立面嵌入大型 LED 电子屏与商业标识位，广场设金属雕塑装置。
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
  type BuildingBucketKey,
  type BuildingMaterials,
  type MassShell,
  type Vec3,
} from './buildingKit';

/** 立面材质分区：浅金色饰面板 / 银灰波纹金属板。 */
type CladdingKind = 'gold' | 'metal';

/** 一块覆板体量的构造参数。 */
interface CladBlockConfig {
  x: number;
  z: number;
  width: number;
  depth: number;
  bottom: number;
  height: number;
  kind: CladdingKind;
  /** 需要覆板的朝向，缺省为四向全覆。 */
  faces?: MassShell['faces'];
}

export class CommercialComplexComponent extends BuildingComponent {
  readonly type = 'CommercialComplex' as const;
  readonly modelType = 'commercialComplex' as const;
  readonly style = '现代多层商业综合体';
  readonly facadeBays = 1;

  private goldMaterial!: THREE.MeshStandardMaterial;
  private metalMaterial!: THREE.MeshStandardMaterial;
  private signMaterial!: THREE.MeshStandardMaterial;
  private ledMaterial!: THREE.MeshStandardMaterial;
  private glassMaterial!: THREE.MeshStandardMaterial;

  private carPaintMaterials: THREE.MeshStandardMaterial[] = [];
  private carGlassMaterial!: THREE.MeshStandardMaterial;
  private carWheelMaterial!: THREE.MeshStandardMaterial;

  /** 大面积水平铺装（首层地坪 / 入口广场）独立材质：更粗糙、低金属度、不投影。 */
  private floorMaterial!: THREE.MeshStandardMaterial;
  /**
   * 场地基座铺装：哑光浅灰、深度向后偏移。
   * accent 是金属材质（无环境贴图时近乎纯黑），用它做整片基座会与地坪在掠射角抢深度，
   * 表现为「远处一片黑、推近变白」的闪面，故单独拆材质并强制向后偏移。
   */
  private pavingMaterial!: THREE.MeshStandardMaterial;
  /** 写实绿化材质：草坪贴图 / 深浅树冠 / 叶片卡片 / 草簇。 */
  private foliage!: FoliageMaterials;

  private goldGeometries: THREE.BufferGeometry[] = [];
  private metalGeometries: THREE.BufferGeometry[] = [];
  private signGeometries: THREE.BufferGeometry[] = [];
  private ledGeometries: THREE.BufferGeometry[] = [];
  private carBodyGeometries: THREE.BufferGeometry[][] = [];
  private carGlassGeometries: THREE.BufferGeometry[] = [];
  private carWheelGeometries: THREE.BufferGeometry[] = [];
  private floorGeometries: THREE.BufferGeometry[] = [];
  private pavingGeometries: THREE.BufferGeometry[] = [];
  private canopyDarkGeometries: THREE.BufferGeometry[] = [];
  private canopyLightGeometries: THREE.BufferGeometry[] = [];
  private leafGeometries: THREE.BufferGeometry[] = [];
  /** ez-tree 生成的装饰乔木，构建时直接挂到建筑组上。 */
  private treeObjects: THREE.Object3D[] = [];
  /** 实例化草叶草地，构建时直接挂到建筑组上。 */
  private grassFields: THREE.Object3D[] = [];
  private treeComponent = new TreeComponent();
  /** 室内 / 露台躺椅装饰，构建时直接挂到建筑组上。 */
  private loungeChairs: THREE.Object3D[] = [];
  private loungeChairComponent = new LoungeChairComponent();

  override build(context: ParametricBuildContext): THREE.Object3D {
    this.goldGeometries = [];
    this.metalGeometries = [];
    this.signGeometries = [];
    this.ledGeometries = [];
    this.carBodyGeometries = [];
    this.carGlassGeometries = [];
    this.carWheelGeometries = [];
    this.floorGeometries = [];
    this.pavingGeometries = [];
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

    this.attachMerged(group, this.goldMaterial, this.goldGeometries, 'cladding-gold');
    this.attachMerged(group, this.metalMaterial, this.metalGeometries, 'cladding-metal');
    this.attachMerged(group, this.signMaterial, this.signGeometries, 'signage');
    this.attachMerged(group, this.ledMaterial, this.ledGeometries, 'led-screen');
    this.carPaintMaterials.forEach((material, index) => {
      this.attachMerged(group, material, this.carBodyGeometries[index] ?? [], `car-body-${index}`);
    });
    this.attachMerged(group, this.carGlassMaterial, this.carGlassGeometries, 'car-glass');
    this.attachMerged(group, this.carWheelMaterial, this.carWheelGeometries, 'car-wheel');
    // 大面积水平铺装不投射阴影：消除自阴影（shadow acne）造成的成片白斑闪烁。
    this.attachMerged(group, this.floorMaterial, this.floorGeometries, 'lobby-floor', false);
    this.attachMerged(group, this.pavingMaterial, this.pavingGeometries, 'site-base', false);

    // 写实绿化：灌木体块与叶片卡片分别合并，草坪与草簇改为实例化草叶。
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
    const gold = facadeTextureSet({
      wallColor: '#d9c59d',
      accentColor: params.accentColor,
      glassColor: params.glassColor,
      frameColor: params.accentColor,
      bays: this.facadeBays,
      floors: 1,
      windowRatio: params.windowRatio,
      pattern: 'panelModule',
    });

    this.goldMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: gold.map,
      roughnessMap: gold.roughnessMap,
      normalMap: gold.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 1,
      metalness: 0.46,
      envMapIntensity: 1.1,
    });
    this.goldMaterial.userData.__owned = true;
    this.goldMaterial.userData.__textures = [gold.map, gold.roughnessMap, gold.normalMap];

    const metal = facadeTextureSet({
      wallColor: '#b7c0c8',
      accentColor: params.accentColor,
      glassColor: params.glassColor,
      frameColor: params.accentColor,
      bays: this.facadeBays,
      floors: 1,
      windowRatio: params.windowRatio,
      pattern: 'corrugatedMetal',
    });

    this.metalMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: metal.map,
      roughnessMap: metal.roughnessMap,
      normalMap: metal.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 1,
      metalness: 0.82,
      envMapIntensity: 1.25,
    });
    this.metalMaterial.userData.__owned = true;
    this.metalMaterial.userData.__textures = [metal.map, metal.roughnessMap, metal.normalMap];

    const structure = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#8d939a'),
      roughness: context.roughness ?? 0.78,
      metalness: context.metalness ?? 0.1,
    });
    structure.userData.__owned = true;

    const accent = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.accentColor),
      roughness: 0.34,
      metalness: 0.86,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    accent.userData.__owned = true;

    this.glassMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.glassColor),
      roughness: 0.22,
      metalness: 0.1,
      transparent: true,
      opacity: 0.22,
      envMapIntensity: 1.45,
      depthWrite: false,
    });
    this.glassMaterial.userData.__owned = true;

    const lobby = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.lobbyColor),
      roughness: 0.55,
      metalness: 0.06,
      envMapIntensity: 0.9,
    });
    lobby.userData.__owned = true;

    // 地坪/广场铺装：漫反射为主，避免大平面上出现随视角移动的高光扫掠闪烁。
    this.floorMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.lobbyColor),
      roughness: 0.72,
      metalness: 0.02,
      envMapIntensity: 0.55,
    });
    this.floorMaterial.userData.__owned = true;

    // 场地基座铺装：与地坪同色系、完全哑光，并整体向后偏移深度，
    // 保证任何视角下地坪都稳定压过基座顶面，不会出现深度翻转闪面。
    this.pavingMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.lobbyColor),
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.4,
      polygonOffset: true,
      polygonOffsetFactor: 4,
      polygonOffsetUnits: 4,
    });
    this.pavingMaterial.userData.__owned = true;

    const plant = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#4f7f47'),
      roughness: 0.95,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    plant.userData.__owned = true;

    this.signMaterial = new THREE.MeshStandardMaterial({
      color: 0xfff3e2,
      emissive: new THREE.Color(0xffd9a6),
      emissiveIntensity: 1.35,
      roughness: 0.36,
      metalness: 0,
    });
    this.signMaterial.userData.__owned = true;

    this.ledMaterial = new THREE.MeshStandardMaterial({
      color: 0x9fd0ff,
      emissive: new THREE.Color(0x2f7bff),
      emissiveIntensity: 1.6,
      roughness: 0.22,
      metalness: 0.1,
    });
    this.ledMaterial.userData.__owned = true;

    // 展厅展车材质：三种车漆 + 深色玻璃座舱 + 哑光轮胎。
    // 车漆保持金属漆质感，但适度提高粗糙度以抑制平面板件上的高光跳闪。
    this.carPaintMaterials = [
      { color: '#e8eaec', metalness: 0.42, roughness: 0.36 },
      { color: '#262c33', metalness: 0.5, roughness: 0.4 },
      { color: '#a98552', metalness: 0.46, roughness: 0.38 },
    ].map((spec) => {
      const paint = new THREE.MeshStandardMaterial({
        color: new THREE.Color(spec.color),
        roughness: spec.roughness,
        metalness: spec.metalness,
        envMapIntensity: 1.1,
      });
      paint.userData.__owned = true;
      return paint;
    });
    this.carBodyGeometries = this.carPaintMaterials.map(() => []);

    this.carGlassMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#14181d'),
      roughness: 0.24,
      metalness: 0.4,
      envMapIntensity: 1.7,
    });
    this.carGlassMaterial.userData.__owned = true;

    this.carWheelMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#17191c'),
      roughness: 0.86,
      metalness: 0.14,
    });
    this.carWheelMaterial.userData.__owned = true;

    this.foliage = createFoliageMaterials();

    return {
      facade: this.goldMaterial,
      structure,
      accent,
      glass: this.glassMaterial,
      lobby,
      plant,
    };
  }

  protected buildMassing(): void {
    const p = this.p;
    const width = p.width;
    const depth = p.depth;
    const floorHeight = p.floorHeight;
    // 商场 MALL：最多五层，底层为通高玻璃大堂（挑高控制在 1.15 层左右）。
    const floors = Math.min(5, Math.max(2, Math.round(p.floors)));
    const groundFloors = Math.min(2, Math.max(1, Math.round(p.podiumFloors)));
    const groundHeight = floorHeight * 1.15 * groundFloors;
    const upperFloors = Math.max(1, floors - groundFloors);

    // 场地基座与入口广场铺装：基座顶面压到 0.06（远低于室内地坪顶面 0.20），
    // 并把基座整体下移嵌入地面，彻底消除与地坪之间的掠射角深度争夺。
    this.addPavingBox([width + 2.4, 0.14, depth + 2.4], [0, -0.01, 0]);
    this.addFloorBox([width * 0.8, 0.19, 6], [0, 0.115, depth / 2 + 3]);

    this.buildGroundFloor(width, depth, groundHeight);
    this.buildInterior(width, depth, groundHeight, floorHeight);
    this.buildUpperMassing(width, depth, groundHeight, floorHeight, upperFloors);
    this.buildSculpture(width, depth);
    this.buildSiteGreen(width, depth);
  }

  /** 场地绿化：入口广场两侧草坪带 + 沿街乔木，补足室外绿量。 */
  private buildSiteGreen(width: number, depth: number): void {
    const plazaHalf = width * 0.4;
    const siteHalf = width / 2 + 1.2;
    const stripW = siteHalf - plazaHalf - 0.35;
    if (stripW < 1.2) return;

    const stripZ = depth / 2 + 3.1;
    const stripD = 5.4;
    for (const side of [-1, 1] as const) {
      const cx = side * (plazaHalf + 0.35 + stripW / 2);
      // 草坪底面落到场地基座内部，避免与基座顶面共面。
      this.addGrass(cx, stripZ, stripW, stripD, 0.16, 9000 + (side > 0 ? 1 : 0), 0.16);
      // 乔木：每侧一株，种在草坪带靠外一侧，树冠与玻璃幕墙留出净距。
      const tz = stripZ + 0.5;
      this.addTree(cx, 0.1, tz, 0.88, 9500 + (side > 0 ? 11 : 0), side * 0.1);
    }
  }

  /**
   * 底层通高玻璃幕墙：四面落地玻璃 + 玻璃内侧中庭。
   * 背立面为实体服务墙并覆波纹金属饰面，正面为通高主入口。
   */
  private buildGroundFloor(width: number, depth: number, height: number): void {
    const frontZ = depth / 2;
    const backZ = -depth / 2;
    const glassBottom = 0.34;
    const glassTop = height - 0.34;
    const glassHeight = Math.max(1.4, glassTop - glassBottom);
    const glassY = glassBottom + glassHeight / 2;

    // 室内地坪与首层顶板（地坪铺到玻璃根部，底面沉到地面以下，形成穿插避免共面闪烁）。
    this.addFloorBox([width - 0.6, 0.24, depth - 0.6], [0, 0.08, 0]);
    this.addBox('structure', [width - 1.2, 0.3, depth - 1.2], [0, height - 0.12, 0]);

    // 首层地砖分缝：细窄深色条带嵌入地坪，避免悬空与共面。
    const floorTiles = Math.max(3, Math.round(width / 3));
    for (let i = 1; i < floorTiles; i += 1) {
      const x = -width / 2 + 0.7 + (width - 1.4) * (i / floorTiles);
      this.addBox('accent', [0.06, 0.04, depth - 0.7], [x, 0.21, 0]);
    }

    // 背立面服务墙 + 波纹金属覆板。
    this.addBox('structure', [width - 1.6, height, 0.5], [0, height / 2, backZ + 0.25]);
    this.addCladFace('metal', {
      width: width - 1.6,
      height,
      x: 0,
      y: height / 2,
      z: backZ - 0.02,
      rotationY: Math.PI,
    });

    // 中庭背墙与灯箱带。
    this.addBox('lobby', [width - 3, height - 1.2, 0.3], [0, (height - 1.2) / 2 + 0.3, backZ + 1.6]);
    for (let i = 0; i < 5; i += 1) {
      const bx = -width * 0.34 + width * 0.17 * i;
      this.addSignBox([width * 0.1, 0.5, 0.1], [bx, height * 0.6, backZ + 1.44]);
    }

    // 框架柱网 + 柱脚柱头金属饰套。
    const columnXs = [-0.28, 0, 0.28].map((ratio) => ratio * width);
    const columnZs = [-0.18, 0.2].map((ratio) => ratio * depth);
    for (const columnX of columnXs) {
      for (const columnZ of columnZs) {
        this.addBox('structure', [0.8, height - 0.5, 0.8], [
          columnX,
          (height - 0.5) / 2 + 0.1,
          columnZ,
        ]);
        this.addBox('accent', [0.94, 0.16, 0.94], [columnX, 0.27, columnZ]);
        this.addBox('accent', [0.94, 0.16, 0.94], [columnX, height - 0.34, columnZ]);
      }
    }

    // 玻璃内侧陈列柜台与背板灯箱：透过落地玻璃清晰可见。
    const counterZ = frontZ - 2.4;
    const counterCount = 4;
    const counterSpan = (width - 6) / counterCount;
    for (let i = 0; i < counterCount; i += 1) {
      const cx = -width / 2 + 3 + counterSpan * (i + 0.5);
      this.addBox('lobby', [counterSpan * 0.7, 1.0, 0.7], [cx, 0.5, counterZ]);
      // 台面板嵌入柜台顶面，避免共面闪烁。
      this.addBox('accent', [counterSpan * 0.72, 0.08, 0.8], [cx, 1.02, counterZ]);
      this.addBox('lobby', [counterSpan * 0.7, 1.6, 0.4], [cx, 0.8, counterZ - 1.3]);
      this.addSignBox([counterSpan * 0.6, 0.42, 0.12], [cx, 1.9, counterZ - 1.1]);
    }

    // 四面落地玻璃幕墙。
    this.addPanel('glass', {
      width: width - 0.1,
      height: glassHeight,
      x: 0,
      y: glassY,
      z: frontZ,
    });
    this.addPanel('glass', {
      width: depth - 0.1,
      height: glassHeight,
      x: -width / 2,
      y: glassY,
      z: 0,
      rotationY: -Math.PI / 2,
    });
    this.addPanel('glass', {
      width: depth - 0.1,
      height: glassHeight,
      x: width / 2,
      y: glassY,
      z: 0,
      rotationY: Math.PI / 2,
    });

    // 玻璃幕墙竖梃与横梃：分格加密到 1.6m 左右，接近真实幕墙尺度。
    const mullionBay = Math.max(1.5, this.p.bayWidth * 0.5);
    const frontBays = Math.max(4, Math.round(width / mullionBay));
    for (let i = 1; i < frontBays; i += 1) {
      const x = -width / 2 + (width * i) / frontBays;
      this.addBox('accent', [0.1, glassHeight, 0.22], [x, glassY, frontZ + 0.07]);
    }
    this.addBox('accent', [width, 0.16, 0.26], [0, glassTop, frontZ + 0.06]);
    this.addBox('accent', [width, 0.16, 0.26], [0, glassBottom, frontZ + 0.06]);
    for (const ratio of [0.36, 0.68] as const) {
      this.addBox('accent', [width, 0.08, 0.16], [0, glassBottom + glassHeight * ratio, frontZ + 0.06]);
    }

    const sideBays = Math.max(3, Math.round(depth / mullionBay));
    for (const side of [-1, 1] as const) {
      const sx = (side * width) / 2;
      for (let i = 1; i < sideBays; i += 1) {
        const z = -depth / 2 + (depth * i) / sideBays;
        this.addBox('accent', [0.22, glassHeight, 0.1], [sx + side * 0.06, glassY, z]);
      }
      this.addBox('accent', [0.26, 0.16, depth], [sx + side * 0.06, glassTop, 0]);
      this.addBox('accent', [0.26, 0.16, depth], [sx + side * 0.06, glassBottom, 0]);
    }

    // 主入口：通高玻璃门扇 + 深色门框 + 门头横梁。
    const entranceWidth = Math.min(width * 0.34, 16);
    const doorCount = 6;
    for (let i = 1; i < doorCount; i += 1) {
      const x = -entranceWidth / 2 + (entranceWidth * i) / doorCount;
      this.addBox('accent', [0.12, glassHeight, 0.28], [x, glassY, frontZ + 0.1]);
    }
    for (const side of [-1, 1] as const) {
      this.addBox('accent', [0.3, glassHeight + 0.2, 0.4], [
        side * (entranceWidth / 2 + 0.15),
        glassY,
        frontZ + 0.12,
      ]);
    }
    this.addBox('accent', [entranceWidth + 0.7, 0.24, 0.44], [0, glassTop + 0.05, frontZ + 0.12]);

    // 入口两侧支撑悬挑玻璃体量的通高金属柱。
    for (const side of [-1, 1] as const) {
      const px = side * (entranceWidth / 2 + 1.6);
      this.addBox('structure', [0.55, height, 0.55], [px, height / 2, frontZ + 0.5]);
      this.addBox('accent', [0.7, 0.22, 0.7], [px, 0.33, frontZ + 0.5]);
    }
  }

  /**
   * 首层室内陈设：中庭展示台、休息区沙发茶几、靠墙货架、导视台、
   * 自动扶梯、吊灯阵列与绿植，透过通高玻璃幕墙形成真实商业氛围。
   */
  private buildInterior(
    width: number,
    depth: number,
    height: number,
    floorHeight: number,
  ): void {
    const frontZ = depth / 2;
    const backZ = -depth / 2;
    const innerHalfW = width / 2 - 1.2;
    const innerHalfD = depth / 2 - 1.4;
    const baseY = 0.2;

    // 中庭汽车展厅：三组发光展台 + 旋转展盘 + 展车 + 悬浮品牌灯箱。
    const carSpacing = width * 0.15;
    const platformWidth = Math.min(3.2, carSpacing * 0.62);
    const platformDepth = THREE.MathUtils.clamp((depth - 1.4) * 0.44, 3.9, 5.6);
    const carScale = THREE.MathUtils.clamp(platformDepth / 5.6, 0.74, 1);
    for (let i = 0; i < 3; i += 1) {
      const px = (i - 1) * carSpacing;
      const pz = depth * 0.14;
      this.buildCarShowcase(px, pz, platformWidth, platformDepth, baseY, height, i, carScale);
    }

    // 左右休息区：沙发 + 靠背 + 茶几 + 边几 + 躺椅 + 低矮灌木。
    for (const side of [-1, 1] as const) {
      const bx = side * width * 0.3;
      const bz = depth * 0.16;
      this.addBox('lobby', [2.6, 0.42, 1.1], [bx, baseY + 0.19, bz]);
      this.addBox('lobby', [2.6, 0.52, 0.28], [bx, baseY + 0.65, bz - 0.4]);
      this.addBox('accent', [2.5, 0.06, 0.9], [bx, baseY + 0.02, bz]);
      this.addBox('accent', [1.0, 0.34, 0.6], [bx, baseY + 0.16, bz + 1.1]);
      // 沙发旁：一张朝中庭的躺椅，后侧一簇低矮灌木点缀（替换原球形绿植）。
      this.addLoungeChair(bx + side * 1.95, baseY, bz + 0.1, -side * (Math.PI / 2), 1);
      this.addShrub(bx + side * 1.85, baseY + 0.02, bz - 0.5, 0.4, 9100 + side * 137, 4);
    }

    // 靠背墙的货架单元：层板 + 层板灯带。
    const shelfWidth = Math.min(width * 0.58, 22);
    this.addBox('lobby', [shelfWidth, 1.9, 0.36], [0, baseY + 0.93, backZ + 2.0]);
    for (const ratio of [0.28, 0.52, 0.76] as const) {
      this.addBox('accent', [shelfWidth * 0.98, 0.05, 0.44], [0, baseY + 1.9 * ratio, backZ + 2.0]);
    }
    for (let i = 0; i < 4; i += 1) {
      const sx = -shelfWidth / 2 + (shelfWidth * (i + 0.5)) / 4;
      this.addSignBox([shelfWidth * 0.16, 0.12, 0.06], [sx, baseY + 1.3, backZ + 1.8]);
    }

    // 入口内侧导视台。
    this.addBox('lobby', [3.2, 0.9, 0.8], [0, baseY + 0.43, frontZ - 4.2]);
    this.addBox('accent', [3.3, 0.06, 0.9], [0, baseY + 0.9, frontZ - 4.2]);
    this.addSignBox([2.6, 0.3, 0.1], [0, baseY + 1.1, frontZ - 4.6]);

    // 自动扶梯：通往二层楼面。
    this.buildEscalator(-width * 0.24, depth * 0.1, -depth * 0.16, baseY, height - 0.55);

    // 中庭吊灯阵列：吊杆 + 发光灯罩。
    const lampY = Math.max(2.4, Math.min(height - 0.9, floorHeight * 1.35));
    const lampCount = 6;
    for (let i = 0; i < lampCount; i += 1) {
      const lx = -width * 0.3 + width * 0.12 * i;
      const lz = depth * 0.02;
      this.addBox('accent', [0.05, height - lampY - 0.15, 0.05], [lx, (height + lampY) / 2 - 0.075, lz]);
      this.addSignBox([0.42, 0.14, 0.42], [lx, lampY, lz]);
    }

    // 室内角落低矮灌木：以写实灌木替换原球形绿植，尺度错落。
    this.addShrub(-innerHalfW + 1.2, baseY + 0.02, innerHalfD - 1.0, 0.5, 8101, 5);
    this.addShrub(innerHalfW - 1.2, baseY + 0.02, innerHalfD - 1.0, 0.55, 8102, 5);
    this.addShrub(-innerHalfW + 1.2, baseY + 0.02, -innerHalfD + 1.2, 0.42, 8103, 5);
    this.addShrub(innerHalfW - 1.2, baseY + 0.02, -innerHalfD + 1.2, 0.46, 8104, 5);
  }

  /** 自动扶梯：斜向梯身 + 两侧扶栏 + 梯级灯带。 */
  private buildEscalator(
    x: number,
    zFrom: number,
    zTo: number,
    yFrom: number,
    yTo: number,
  ): void {
    const run = Math.abs(zFrom - zTo);
    const rise = yTo - yFrom;
    const length = Math.hypot(run, rise);
    const angle = Math.atan2(rise, run);
    const midZ = (zFrom + zTo) / 2;
    const midY = (yFrom + yTo) / 2;

    const body = new THREE.BoxGeometry(2.2, 0.34, length);
    body.rotateX(angle);
    body.translate(x, midY, midZ);
    this.addGeometry('accent', body);

    for (const side of [-1, 1] as const) {
      const rail = new THREE.BoxGeometry(0.1, 0.86, length);
      rail.rotateX(angle);
      rail.translate(x + side * 1.12, midY + 0.6, midZ);
      this.addGeometry('accent', rail);
    }

    const stepCount = 10;
    for (let i = 0; i < stepCount; i += 1) {
      const t = (i + 0.5) / stepCount;
      const sz = zFrom + (zTo - zFrom) * t;
      const sy = yFrom + rise * t;
      this.addBox('lobby', [2.0, 0.1, 0.26], [x, sy + 0.21, sz]);
    }
  }

  /**
   * 展车展台：发光台基 + 旋转展盘 + 展车 + 悬浮品牌灯箱。
   * 三组展台位于中庭，透过通高玻璃幕墙形成汽车展厅氛围。
   */
  private buildCarShowcase(
    x: number,
    z: number,
    width: number,
    depth: number,
    baseY: number,
    height: number,
    variant: number,
    carScale: number,
  ): void {
    const podiumH = 0.24;
    // 台基底面下沉 2cm 嵌入地坪，避免与地坪顶面共面闪烁。
    const podiumTop = baseY + podiumH - 0.02;
    this.addBox('lobby', [width, podiumH, depth], [x, podiumTop - podiumH / 2, z]);
    // 台面板嵌入台基，避免与台基顶面共面。
    const panelTop = podiumTop + 0.05;
    this.addBox('accent', [width + 0.1, 0.07, depth + 0.1], [x, panelTop - 0.035, z]);

    // 台缘发光灯带：四周细窄灯条，弱化台体硬边。
    const stripY = podiumTop - podiumH * 0.45;
    this.addSignBox([width * 0.94, 0.05, 0.06], [x, stripY, z + depth / 2 + 0.06]);
    this.addSignBox([width * 0.94, 0.05, 0.06], [x, stripY, z - depth / 2 - 0.06]);
    this.addSignBox([0.06, 0.05, depth * 0.94], [x + width / 2 + 0.06, stripY, z]);
    this.addSignBox([0.06, 0.05, depth * 0.94], [x - width / 2 - 0.06, stripY, z]);

    // 旋转展盘：椭圆盘面完整承托展车四轮，盘底嵌入台面板。
    const discTop = panelTop + 0.09;
    const disc = new THREE.CylinderGeometry(1, 1, 0.1, 36);
    disc.scale(width * 0.46, 1, depth * 0.44);
    disc.translate(x, discTop - 0.05, z);
    this.addGeometry('accent', disc);

    // 环绕地灯：贴合台面板、环绕展盘的椭圆发光灯环。
    const halo = new THREE.TorusGeometry(1, 0.035, 6, 48);
    halo.rotateX(Math.PI / 2);
    halo.scale(width * 0.4, 1, depth * 0.38);
    halo.translate(x, panelTop + 0.02, z);
    this.signGeometries.push(halo);

    // 展车车轮略嵌入展盘顶面，避免轮底与盘面共面。
    this.buildCar(x, discTop - 0.01, z, -Math.PI / 2, variant, carScale);

    // 展车后方的品牌 LED 背景灯箱，强化展厅进深与品牌氛围。
    const backdropZ = z - depth / 2 - 0.9;
    const backdropH = Math.min(2.2, Math.max(1.4, height - 2.4));
    this.addLedScreen({
      width: width * 1.05,
      height: backdropH,
      x,
      y: baseY + backdropH / 2 + 1.0,
      z: backdropZ,
    });

    // 悬浮品牌灯箱：两根吊杆 + 发光标识牌。
    const signY = baseY + Math.min(3.9, height * 0.42);
    const signZ = z - depth * 0.32;
    const rodBottom = signY + 0.28;
    const rodLength = Math.max(0.3, height - rodBottom);
    for (const side of [-1, 1] as const) {
      this.addBox('accent', [0.05, rodLength, 0.05], [
        x + side * width * 0.28,
        rodBottom + rodLength / 2,
        signZ,
      ]);
    }
    this.addSignBox([width * 0.62, 0.52, 0.09], [x, signY, signZ]);
  }

  /**
   * 展车：低多边形车身 + 梯形玻璃座舱 + 四轮轮毂 + 灯组。
   * 局部坐标以车头朝 +X 构建，再按 angle 旋转并平移到展台。
   */
  private buildCar(
    x: number,
    y: number,
    z: number,
    angle: number,
    variant: number,
    scale: number,
  ): void {
    const bodyList = this.carBodyGeometries[variant % this.carBodyGeometries.length] ?? [];
    const place = (geometry: THREE.BufferGeometry): THREE.BufferGeometry => {
      geometry.rotateY(angle);
      geometry.translate(x, y, z);
      return geometry;
    };
    const paintBox = (size: Vec3, center: Vec3): void => {
      const geometry = new THREE.BoxGeometry(size[0] * scale, size[1] * scale, size[2] * scale);
      geometry.translate(center[0] * scale, center[1] * scale, center[2] * scale);
      bodyList.push(place(geometry));
    };
    const darkBox = (size: Vec3, center: Vec3): void => {
      const geometry = new THREE.BoxGeometry(size[0] * scale, size[1] * scale, size[2] * scale);
      geometry.translate(center[0] * scale, center[1] * scale, center[2] * scale);
      this.carWheelGeometries.push(place(geometry));
    };

    // 底盘与车身。
    darkBox([3.9, 0.24, 1.72], [0, 0.44, 0]);
    paintBox([4.5, 0.52, 1.94], [0, 0.7, 0]);
    paintBox([1.36, 0.06, 1.76], [1.46, 0.97, 0]);
    paintBox([1.5, 0.1, 1.5], [0, 1.5, 0]);
    for (const side of [-1, 1] as const) {
      paintBox([0.24, 0.1, 0.3], [0.55, 1.16, side * 1.02]);
    }

    // 车身腰线：两侧细窄金属饰条，拉出侧面层次。
    for (const side of [-1, 1] as const) {
      const beltline = new THREE.BoxGeometry(3.3 * scale, 0.04 * scale, 0.05 * scale);
      beltline.translate(0, 0.86 * scale, side * 0.98 * scale);
      this.addGeometry('accent', place(beltline));
    }

    // 轮眉：车轮上方的半环饰条，避免轮拱与车身直接相交。
    for (const sideX of [-1, 1] as const) {
      for (const sideZ of [-1, 1] as const) {
        const arch = new THREE.TorusGeometry(0.42 * scale, 0.05 * scale, 6, 12, Math.PI);
        arch.translate(sideX * 1.45 * scale, 0.37 * scale, sideZ * 0.98 * scale);
        bodyList.push(place(arch));
      }
    }

    // 车顶细部：后置天线 + 尾部扰流板。
    paintBox([0.1, 0.2, 0.1], [-1.6, 1.62, 0]);
    darkBox([0.36, 0.05, 1.42], [-2.16, 1.34, 0]);

    // 梯形玻璃座舱：顶面收进，形成前后风挡与侧窗斜面。
    const cabin = new THREE.BoxGeometry(2.55 * scale, 0.58 * scale, 1.8 * scale);
    const cabinPos = cabin.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cabinPos.count; i += 1) {
      if (cabinPos.getY(i) > 0) {
        cabinPos.setX(i, cabinPos.getX(i) * 0.62);
        cabinPos.setZ(i, cabinPos.getZ(i) * 0.86);
      }
    }
    cabinPos.needsUpdate = true;
    cabin.computeVertexNormals();
    cabin.translate(0, 1.2 * scale, 0);
    this.carGlassGeometries.push(place(cabin));

    // 四轮：哑光轮胎 + 金属轮毂。
    for (const sideX of [-1, 1] as const) {
      for (const sideZ of [-1, 1] as const) {
        const tire = new THREE.CylinderGeometry(0.37 * scale, 0.37 * scale, 0.3 * scale, 16);
        tire.rotateX(Math.PI / 2);
        tire.translate(sideX * 1.45 * scale, 0.37 * scale, sideZ * 0.92 * scale);
        this.carWheelGeometries.push(place(tire));

        const rim = new THREE.CylinderGeometry(0.24 * scale, 0.24 * scale, 0.32 * scale, 14);
        rim.rotateX(Math.PI / 2);
        rim.translate(sideX * 1.45 * scale, 0.37 * scale, sideZ * 0.92 * scale);
        this.addGeometry('accent', place(rim));
      }
    }

    // 前格栅与前后灯组。
    darkBox([0.08, 0.22, 1.0], [2.22, 0.62, 0]);
    for (const side of [-1, 1] as const) {
      const head = new THREE.BoxGeometry(0.12 * scale, 0.14 * scale, 0.5 * scale);
      head.translate(2.24 * scale, 0.86 * scale, side * 0.62 * scale);
      this.signGeometries.push(place(head));

      const tail = new THREE.BoxGeometry(0.08 * scale, 0.12 * scale, 0.44 * scale);
      tail.translate(-2.26 * scale, 0.9 * scale, side * 0.66 * scale);
      this.signGeometries.push(place(tail));
    }
  }

  /**
   * 上层体块穿插咬合：左翼浅金饰面板体量最高（顶层退台收进），
   * 右翼银灰波纹体量较低并设屋顶绿化，后部升起金属塔块，
   * 前部通透玻璃体量两层高、横跨左右两翼并出挑于主入口之上。
   */
  private buildUpperMassing(
    width: number,
    depth: number,
    groundHeight: number,
    floorHeight: number,
    upperFloors: number,
  ): void {
    const leftWidth = width * 0.44;
    const leftDepth = depth * 0.94;
    const leftX = -width / 2 + leftWidth / 2;
    const leftZ = -depth * 0.02;
    const leftTop = groundHeight + upperFloors * floorHeight;

    const rightFloors = Math.max(1, Math.round(upperFloors * 0.68));
    const rightWidth = width * 0.5;
    const rightDepth = depth * 0.8;
    const rightX = width / 2 - rightWidth / 2;
    const rightZ = -depth * 0.06;
    const rightTop = groundHeight + rightFloors * floorHeight;

    // 左翼主体：浅金色模块化饰面板，前角切出四分之一圆弧曲面玻璃幕墙。
    const leftBodyFloors = Math.max(1, upperFloors - 1);
    const leftBodyHeight = leftBodyFloors * floorHeight;
    const cornerRadius = Math.min(leftWidth * 0.17, leftDepth * 0.2, 3.2);
    this.buildRoundedCladWing({
      x: leftX,
      z: leftZ,
      width: leftWidth,
      depth: leftDepth,
      bottom: groundHeight,
      height: leftBodyHeight,
      kind: 'gold',
      radius: cornerRadius,
    });

    if (upperFloors >= 2) {
      const topWidth = leftWidth * 0.84;
      const topDepth = leftDepth * 0.82;
      const topX = leftX - leftWidth * 0.04;
      const topZ = leftZ - leftDepth * 0.05;
      const topBottom = groundHeight + leftBodyHeight;
      this.addCladBlock({
        x: topX,
        z: topZ,
        width: topWidth,
        depth: topDepth,
        bottom: topBottom,
        height: floorHeight,
        kind: 'gold',
      });
      this.addSignBox(
        [topWidth * 0.52, 0.62, 0.18],
        [topX, topBottom + floorHeight * 0.62, topZ + topDepth / 2 + 0.12],
      );
      this.addRoofTerrace(topX, topZ, topWidth, topDepth, leftTop);
    } else {
      this.addRoofTerrace(
        leftX + cornerRadius / 2,
        leftZ - cornerRadius / 2,
        leftWidth - cornerRadius,
        leftDepth - cornerRadius,
        leftTop,
      );
    }

    // 左翼立面大型 LED 电子屏：落在玻璃体量未遮挡的前立面上。
    const ledLeft = -width / 2 + cornerRadius;
    const ledRight = -width * 0.28;
    const ledWidth = Math.min(leftWidth * 0.42, Math.max(2.4, (ledRight - ledLeft) * 0.92));
    this.addLedScreen({
      width: ledWidth,
      height: Math.min(leftBodyHeight * 0.72, floorHeight * 1.7),
      x: (ledLeft + ledRight) / 2,
      y: groundHeight + leftBodyHeight * 0.56,
      z: leftZ + leftDepth / 2 + 0.02,
    });

    // 左翼外侧竖向商业标识位。
    this.addSignBox(
      [0.2, 3.4, 1.1],
      [
        leftX - leftWidth / 2 - 0.12,
        groundHeight + leftBodyHeight * 0.72,
        leftZ + leftDepth / 2 - cornerRadius - 1.8,
      ],
    );

    // 右翼：银灰竖向波纹金属板，体量较低，屋顶为绿化平台。
    this.addCladBlock({
      x: rightX,
      z: rightZ,
      width: rightWidth,
      depth: rightDepth,
      bottom: groundHeight,
      height: rightFloors * floorHeight,
      kind: 'metal',
    });
    this.addFloorBands(rightX, rightZ + rightDepth / 2 + 0.03, rightWidth, groundHeight, rightFloors, floorHeight);
    this.addRoofTerrace(rightX, rightZ, rightWidth, rightDepth, rightTop);

    // 右翼前立面竖向 LED 屏（玻璃体量右侧未遮挡区）。
    const rightExposedLeft = width * 0.32 + 0.2;
    const rightExposedRight = width * 0.5 - 0.7;
    const rightLedWidth = Math.min(
      rightWidth * 0.34,
      Math.max(2.4, (rightExposedRight - rightExposedLeft) * 0.92),
    );
    this.addLedScreen({
      width: rightLedWidth,
      height: rightFloors * floorHeight * 0.5,
      x: (rightExposedLeft + rightExposedRight) / 2,
      y: groundHeight + rightFloors * floorHeight * 0.5,
      z: rightZ + rightDepth / 2 + 0.02,
    });

    // 后部升起塔块：银灰波纹金属，穿插于右翼之后，略低于左翼顶。
    const rearWidth = width * 0.3;
    const rearDepth = depth * 0.4;
    const rearX = width * 0.04;
    const rearZ = -depth * 0.3;
    const rearTop = leftTop - floorHeight * 0.5;
    this.addCladBlock({
      x: rearX,
      z: rearZ,
      width: rearWidth,
      depth: rearDepth,
      bottom: groundHeight,
      height: rearTop - groundHeight,
      kind: 'metal',
    });
    this.addRoofTerrace(rearX, rearZ, rearWidth, rearDepth, rearTop);

    this.buildGlassVolume(width, depth, groundHeight, floorHeight, upperFloors);
  }

  /**
   * 前部通透玻璃体量：两层高玻璃幕墙，横跨左右两翼并出挑于主入口之上，
   * 带竖梃、层间横梃、顶部商业标识与屋顶绿化平台。
   */
  private buildGlassVolume(
    width: number,
    depth: number,
    groundHeight: number,
    floorHeight: number,
    upperFloors: number,
  ): void {
    const floors = Math.min(2, upperFloors);
    const glassWidth = width * 0.6;
    const glassDepth = depth * 0.44;
    const glassX = width * 0.02;
    const glassFront = depth / 2 + 1.6;
    const glassZ = glassFront - glassDepth / 2;
    const glassBottom = groundHeight;
    const glassHeight = floors * floorHeight;
    const glassTop = glassBottom + glassHeight;

    // 悬挑底板与顶部压顶。
    this.addBox('accent', [glassWidth + 0.4, 0.32, glassDepth + 0.4], [glassX, glassBottom + 0.16, glassZ]);
    this.addBox('accent', [glassWidth + 0.5, 0.3, glassDepth + 0.5], [glassX, glassTop - 0.15, glassZ]);

    // 四面通透玻璃幕墙。
    const panelHeight = Math.max(1.6, glassHeight - 0.9);
    const panelY = glassBottom + 0.4 + panelHeight / 2;
    this.addPanel('glass', {
      width: glassWidth - 0.3,
      height: panelHeight,
      x: glassX,
      y: panelY,
      z: glassZ + glassDepth / 2,
    });
    this.addPanel('glass', {
      width: glassDepth - 0.3,
      height: panelHeight,
      x: glassX - glassWidth / 2,
      y: panelY,
      z: glassZ,
      rotationY: -Math.PI / 2,
    });
    this.addPanel('glass', {
      width: glassDepth - 0.3,
      height: panelHeight,
      x: glassX + glassWidth / 2,
      y: panelY,
      z: glassZ,
      rotationY: Math.PI / 2,
    });
    this.addPanel('glass', {
      width: glassWidth - 0.3,
      height: panelHeight,
      x: glassX,
      y: panelY,
      z: glassZ - glassDepth / 2,
      rotationY: Math.PI,
    });

    // 幕墙分格：正面竖梃 + 层间横梃，侧面竖梃。
    const frontBays = Math.max(3, Math.round(glassWidth / this.p.bayWidth));
    for (let i = 1; i < frontBays; i += 1) {
      const x = glassX - glassWidth / 2 + (glassWidth * i) / frontBays;
      this.addBox('accent', [0.1, panelHeight, 0.16], [x, panelY, glassZ + glassDepth / 2 + 0.05]);
    }
    for (let floor = 0; floor <= floors; floor += 1) {
      const y = glassBottom + 0.32 + (glassHeight - 0.4) * (floor / floors);
      this.addBox('accent', [glassWidth, 0.1, 0.16], [glassX, y, glassZ + glassDepth / 2 + 0.05]);
    }
    const sideBays = Math.max(2, Math.round(glassDepth / this.p.bayWidth));
    for (const side of [-1, 1] as const) {
      const sx = glassX + (side * glassWidth) / 2;
      for (let i = 1; i < sideBays; i += 1) {
        const z = glassZ - glassDepth / 2 + (glassDepth * i) / sideBays;
        this.addBox('accent', [0.16, panelHeight, 0.1], [sx + side * 0.05, panelY, z]);
      }
      this.addBox('accent', [0.16, 0.1, glassDepth], [sx + side * 0.05, glassBottom + 0.32, glassZ]);
      this.addBox('accent', [0.16, 0.1, glassDepth], [sx + side * 0.05, glassTop - 0.08, glassZ]);
    }

    // 顶部商业标识位。
    this.addSignBox(
      [glassWidth * 0.58, 0.72, 0.18],
      [glassX - glassWidth * 0.04, glassTop - 0.78, glassZ + glassDepth / 2 + 0.12],
    );

    this.addRoofTerrace(glassX, glassZ, glassWidth + 0.2, glassDepth + 0.2, glassTop);
  }

  /** 一块覆板体量：实体基层箱体 + 指定朝向的前凸饰面板。 */
  private addCladBlock(config: CladBlockConfig): void {
    const { x, z, width, depth, bottom, height, kind } = config;
    this.addBox('structure', [width, height, depth], [x, bottom + height / 2, z]);

    const offset = 0.03;
    const centerY = bottom + height / 2;
    const faces = {
      front: true,
      back: true,
      left: true,
      right: true,
      ...config.faces,
    };
    if (faces.front) {
      this.addCladFace(kind, { width, height, x, y: centerY, z: z + depth / 2 + offset });
    }
    if (faces.back) {
      this.addCladFace(kind, {
        width,
        height,
        x,
        y: centerY,
        z: z - depth / 2 - offset,
        rotationY: Math.PI,
      });
    }
    if (faces.left) {
      this.addCladFace(kind, {
        width: depth,
        height,
        x: x - width / 2 - offset,
        y: centerY,
        z,
        rotationY: -Math.PI / 2,
      });
    }
    if (faces.right) {
      this.addCladFace(kind, {
        width: depth,
        height,
        x: x + width / 2 + offset,
        y: centerY,
        z,
        rotationY: Math.PI / 2,
      });
    }
  }

  /**
   * 带四分之一圆弧曲面幕墙的覆板体量：
   * 前角切除 radius×radius 的缺口，缺口内以实体四分之一圆柱作背衬，
   * 外覆同弧度的玻璃幕墙、弧形层间金属带与竖向弧形分格肋。
   */
  private buildRoundedCladWing(config: {
    x: number;
    z: number;
    width: number;
    depth: number;
    bottom: number;
    height: number;
    kind: CladdingKind;
    radius: number;
  }): void {
    const { x, z, width, depth, bottom, height, kind, radius } = config;
    const leftEdge = x - width / 2;
    const frontEdge = z + depth / 2;
    const centerX = leftEdge + radius;
    const centerZ = frontEdge - radius;
    const centerY = bottom + height / 2;

    // 主体：前立面退进 radius，避开圆弧缺口；正面由条带与弧面补齐。
    const bodyDepth = depth - radius;
    this.addCladBlock({
      x,
      z: frontEdge - radius - bodyDepth / 2,
      width,
      depth: bodyDepth,
      bottom,
      height,
      kind,
      faces: { front: false },
    });

    // 前部条带：自缺口右侧延伸至体量右边缘。
    const stripWidth = width - radius;
    const stripX = leftEdge + radius + stripWidth / 2;
    const stripZ = frontEdge - radius / 2;
    this.addCladBlock({
      x: stripX,
      z: stripZ,
      width: stripWidth,
      depth: radius,
      bottom,
      height,
      kind,
      faces: { back: false, left: false },
    });
    this.addFloorBands(
      stripX,
      frontEdge + 0.03,
      stripWidth,
      bottom,
      Math.max(1, Math.round(height / this.p.floorHeight)),
      this.p.floorHeight,
    );

    // 缺口内的弧形室内墙面：半径内收，透过曲面玻璃可见内部进深。
    const thetaStart = -Math.PI / 2;
    const thetaLength = Math.PI / 2;
    const innerRadius = Math.max(0.6, radius * 0.5);
    const innerWall = new THREE.CylinderGeometry(
      innerRadius,
      innerRadius,
      height,
      20,
      1,
      true,
      thetaStart,
      thetaLength,
    );
    innerWall.translate(centerX, centerY, centerZ);
    this.addGeometry('lobby', innerWall);

    // 顶部弧形压顶：封住缺口，形成曲面幕墙收头。
    const cap = new THREE.CylinderGeometry(
      radius + 0.18,
      radius + 0.18,
      0.3,
      24,
      1,
      false,
      thetaStart,
      thetaLength,
    );
    cap.translate(centerX, bottom + height - 0.15, centerZ);
    this.addGeometry('accent', cap);

    // 弧形玻璃幕墙。
    const glassHeight = Math.max(0.8, height - 0.7);
    const glassCenterY = bottom + 0.35 + glassHeight / 2;
    const glassShell = new THREE.CylinderGeometry(
      radius + 0.06,
      radius + 0.06,
      glassHeight,
      24,
      1,
      true,
      thetaStart,
      thetaLength,
    );
    glassShell.translate(centerX, glassCenterY, centerZ);
    this.addGeometry('glass', glassShell);

    // 弧形层间金属带与上下收边。
    const addArcBand = (y: number): void => {
      const band = new THREE.CylinderGeometry(
        radius + 0.1,
        radius + 0.1,
        0.14,
        24,
        1,
        true,
        thetaStart,
        thetaLength,
      );
      band.translate(centerX, y, centerZ);
      this.addGeometry('accent', band);
    };
    addArcBand(bottom + 0.3);
    addArcBand(bottom + height - 0.2);
    const bandCount = Math.max(1, Math.round(height / this.p.floorHeight));
    for (let i = 1; i < bandCount; i += 1) {
      addArcBand(bottom + i * this.p.floorHeight);
    }

    // 弧形竖向分格肋。
    const ribCount = 5;
    for (let i = 0; i <= ribCount; i += 1) {
      const angle = thetaStart + (thetaLength * i) / ribCount;
      const rib = new THREE.BoxGeometry(0.14, glassHeight, 0.14);
      rib.rotateY(angle);
      rib.translate(
        centerX + Math.sin(angle) * (radius + 0.11),
        glassCenterY,
        centerZ + Math.cos(angle) * (radius + 0.11),
      );
      this.addGeometry('accent', rib);
    }
  }

  /** 写入一块饰面板，UV 按开间与层高平铺，避免贴图拉伸。 */
  private addCladFace(kind: CladdingKind, patch: FacadePatchInput): void {
    const bucket = kind === 'gold' ? this.goldGeometries : this.metalGeometries;
    pushFacade(bucket, {
      ...patch,
      uRepeat: Math.max(1, Math.round(patch.width / this.p.bayWidth)),
      vRepeat: Math.max(1, Math.round(patch.height / this.p.floorHeight)),
    });
  }

  /** 在体量正面按层高设置深色金属层间收边。 */
  private addFloorBands(
    x: number,
    z: number,
    width: number,
    bottom: number,
    floors: number,
    floorHeight: number,
  ): void {
    for (let floor = 1; floor < floors; floor += 1) {
      this.addBox('accent', [width * 0.98, 0.12, 0.18], [x, bottom + floor * floorHeight, z]);
    }
  }

  /** 立面 LED 电子屏：发光屏面 + 深色金属边框。 */
  private addLedScreen(patch: FacadePatchInput): void {
    const outward = patch.rotationY === Math.PI ? -1 : 1;
    pushFacade(this.ledGeometries, {
      ...patch,
      z: patch.z + outward * 0.16,
    });

    const frame = 0.18;
    const frameDepth = 0.3;
    const frameZ = patch.z + outward * 0.02;
    this.addBox('accent', [patch.width + frame * 2, frame, frameDepth], [patch.x, patch.y + patch.height / 2 + frame / 2, frameZ]);
    this.addBox('accent', [patch.width + frame * 2, frame, frameDepth], [patch.x, patch.y - patch.height / 2 - frame / 2, frameZ]);
    this.addBox('accent', [frame, patch.height, frameDepth], [patch.x - patch.width / 2 - frame / 2, patch.y, frameZ]);
    this.addBox('accent', [frame, patch.height, frameDepth], [patch.x + patch.width / 2 + frame / 2, patch.y, frameZ]);
  }

  /** 商业标识位：发光标识灯箱。 */
  private addSignBox(size: Vec3, center: Vec3): void {
    pushBox(this.signGeometries, size, center);
  }

  /** 大面积水平铺装（地坪 / 广场）：独立分桶，便于关闭投影、抑制阴影闪烁。 */
  private addFloorBox(size: Vec3, center: Vec3): void {
    pushBox(this.floorGeometries, size, center);
  }

  /** 场地基座铺装：独立分桶，哑光材质 + 深度向后偏移，避免与地坪抢深度。 */
  private addPavingBox(size: Vec3, center: Vec3): void {
    pushBox(this.pavingGeometries, size, center);
  }

  /** 屋顶绿化平台：女儿墙 + 屋面草坪 + 花箱绿篱 + 灌木簇 + 小树。 */
  private addRoofTerrace(
    x: number,
    z: number,
    width: number,
    depth: number,
    y: number,
  ): void {
    const parapetH = 0.55;
    const parapetT = 0.2;
    const parapetY = y + parapetH / 2;
    this.addBox('accent', [width, parapetH, parapetT], [x, parapetY, z + depth / 2 - parapetT / 2]);
    this.addBox('accent', [width, parapetH, parapetT], [x, parapetY, z - depth / 2 + parapetT / 2]);
    this.addBox('accent', [parapetT, parapetH, depth - parapetT * 2], [x - width / 2 + parapetT / 2, parapetY, z]);
    this.addBox('accent', [parapetT, parapetH, depth - parapetT * 2], [x + width / 2 - parapetT / 2, parapetY, z]);

    // 屋面草坪铺装：实例化草叶草地（垫层沉入屋面板避免共面）。
    this.addGrass(x, z, width - 0.7, depth - 0.7, y + 0.08, 3301 + Math.round(x + z), 0.14);

    // 前后金属花箱 + 连续绿篱（多簇写实灌木：叶团错落 + 叶片卡片）。
    const planterH = 0.5;
    const planterD = 0.6;
    const stripW = width * 0.72;
    for (const side of [-1, 1] as const) {
      const pz = z + side * (depth / 2 - 0.4 - planterD / 2);
      this.addBox('accent', [stripW, planterH, planterD], [x, y + planterH / 2, pz]);
      const hedgeCount = Math.max(4, Math.round(stripW / 0.62));
      for (let i = 0; i < hedgeCount; i += 1) {
        const t = (i + 0.5) / hedgeCount;
        const gx = x - stripW / 2 + stripW * t;
        this.addShrub(gx, y + planterH - 0.08, pz, 0.34, 4400 + i * 9 + (side > 0 ? 700 : 0), 6);
      }
    }

    // 中央灌木簇：多簇写实灌木，大小错落。
    const clusterCount = 3;
    for (let i = 0; i < clusterCount; i += 1) {
      const t = (i + 0.5) / clusterCount;
      const cx = x - width * 0.3 + width * 0.6 * t;
      const cz = z + (i % 2 === 0 ? -depth * 0.16 : depth * 0.18);
      this.addShrub(cx, y + 0.05, cz, 0.5 + (i % 2 === 0 ? 0.14 : 0.04), 5600 + i * 13);
    }

    // 小树：程序化乔木，尺度收小以适配屋顶露台，避免树冠越出女儿墙。
    for (const tx of [x - width * 0.34, x + width * 0.34] as const) {
      const tz = z - depth * 0.2;
      this.addTree(tx, y + 0.05, tz, 0.58, 6900 + Math.round(tx * 3 + tz));
    }

    // 躺椅装饰：露台前侧两张朝外的躺椅，供休憩观景。
    this.addLoungeChair(x - width * 0.24, y + 0.08, z + depth * 0.22, 0, 1);
    this.addLoungeChair(x + width * 0.24, y + 0.08, z + depth * 0.22, 0, 1);
  }

  /** 入口广场金属雕塑装置：基座 + 扭转叠合金属片 + 立环雕塑。 */
  private buildSculpture(width: number, depth: number): void {
    const sx = width * 0.3;
    const sz = depth / 2 + 3.6;

    this.addBox('accent', [2.2, 0.32, 2.2], [sx, 0.34, sz]);
    this.addBox('accent', [0.18, 2.4, 0.18], [sx, 0.5 + 1.2, sz]);

    const blades = 5;
    for (let i = 0; i < blades; i += 1) {
      const blade = new THREE.BoxGeometry(1.5, 0.16, 0.4);
      blade.rotateY(i * 0.42);
      blade.rotateZ(0.12);
      blade.translate(sx, 0.62 + i * 0.34, sz);
      this.addGeometry('accent', blade);
    }

    const ring = new THREE.TorusGeometry(1.05, 0.13, 10, 36);
    ring.translate(sx, 1.9, sz);
    this.addGeometry('accent', ring);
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
    mesh.castShadow = castShadow && name !== 'led-screen';
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}