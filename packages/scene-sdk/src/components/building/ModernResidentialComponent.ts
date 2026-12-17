/**
 * 现代简约风格高层住宅塔楼。
 *
 * 造型要点（对应效果图）：
 *  - 无基座：主体自地面直接起，首层中部为大面玻璃入户门厅；
 *  - 左右两户完全镜像：每户由「收进的外翼 + 前凸的中部」构成，
 *    外翼窄且后退、中部宽且前凸，形成强烈的凹凸层次；
 *  - 中部每层出挑开敞阳台，配透明玻璃栏板与白色扶手，形成通透的玻璃连廊；
 *  - 两户之间为加宽的凹入带：每层左右各一扇窗，两窗之间为微凸立柱，
 *    上下窗之间为深色空调位格栅挡板；
 *  - 外立面为米黄色真石漆拉毛面，按开间与层高划分仿大板瓷砖的宽凹槽板缝；
 *  - 背面同样有体量层次：外翼向后伸出、户中部与中间带后退，壁柱外凸，
 *    层间叠浅色压条；外翼每层出挑飘窗，户中部每层设北向阳台，
 *    阳台两端立通高立柱，背面不再是单一平面；
 *  - 山墙（两端侧面）为素面实墙，不设窗洞；
 *  - 顶部收分：顶层宽度与进深同时收窄，上做白色檐口与女儿墙。
 */
import * as THREE from 'three';
import type { ParametricBuildContext } from '../parametric/ParametricComponent';
import { facadeTextureSet } from '../utils/facadeTextures';
import { BuildingComponent, type BuildingParams } from './BuildingComponent';
import type { BuildingMaterials } from './buildingKit';

/** 一个标准层的横向分区：外翼 / 户中部 / 两户之间的竖向带。 */
interface TierLayout {
  wingWidth: number;
  coreWidth: number;
  centerWidth: number;
  /** 外翼中心 X（正值，另一侧取负）。 */
  wingX: number;
  /** 户中部中心 X（正值，另一侧取负）。 */
  coreX: number;
  /** 外翼相对户中部的前后收进量。 */
  inset: number;
}

export class ModernResidentialComponent extends BuildingComponent {
  readonly type = 'Residential' as const;
  readonly modelType = 'residential' as const;
  readonly style = '现代简约高层住宅';
  readonly facadeBays = 2;

  private bodyFloors = 0;
  private topFloors = 0;
  private bodyHeight = 0;
  private topHeight = 0;

  protected createMaterials(
    params: BuildingParams,
    context: ParametricBuildContext,
  ): BuildingMaterials {
    const facade = facadeTextureSet({
      wallColor: params.wallColor,
      accentColor: params.accentColor,
      glassColor: params.glassColor,
      frameColor: params.accentColor,
      bays: this.facadeBays,
      floors: 1,
      windowRatio: params.windowRatio,
      pattern: 'stoneSlab',
    });

    const facadeMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: facade.map,
      roughnessMap: facade.roughnessMap,
      normalMap: facade.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 1,
      metalness: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    facadeMaterial.userData.__owned = true;
    facadeMaterial.userData.__textures = [facade.map, facade.roughnessMap, facade.normalMap];

    const structure = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.wallColor),
      roughness: context.roughness ?? 0.86,
      metalness: context.metalness ?? 0.04,
    });
    structure.userData.__owned = true;

    const accent = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.accentColor),
      roughness: 0.58,
      metalness: 0.24,
    });
    accent.userData.__owned = true;

    const glass = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.glassColor),
      roughness: 0.08,
      metalness: 0.6,
      transparent: true,
      opacity: 0.5,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    glass.userData.__owned = true;

    const lobby = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.lobbyColor),
      roughness: 0.6,
      metalness: 0.08,
    });
    lobby.userData.__owned = true;

    const plant = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#5f8b52'),
      roughness: 0.92,
      metalness: 0.02,
    });
    plant.userData.__owned = true;

    return { facade: facadeMaterial, structure, accent, glass, lobby, plant };
  }

  protected buildMassing(): void {
    const p = this.p;
    this.topFloors = Math.min(2, Math.max(1, p.setbackFloors));
    this.bodyFloors = Math.max(1, p.floors - this.topFloors);
    this.bodyHeight = this.bodyFloors * p.floorHeight;
    this.topHeight = this.topFloors * p.floorHeight;

    this.buildTier(0, this.bodyFloors, 1, 1);
    this.buildSetbackCornice(this.bodyHeight);

    const topWidth = p.width * 0.86;
    const topDepth = p.depth * 0.92;
    this.buildTier(this.bodyHeight, this.topFloors, 0.86, 0.92);
    this.buildEntrance();
    this.buildCrown(this.bodyHeight + this.topHeight, topWidth, topDepth);
  }

  /** 横向分区：外翼窄、户中部宽、中间凹入带宽，左右镜像。 */
  private tierLayout(width: number, depth: number): TierLayout {
    const wingWidth = width * 0.13;
    const coreWidth = width * 0.235;
    const centerWidth = width - wingWidth * 2 - coreWidth * 2;
    const inset = Math.min(2.0, Math.max(0.9, depth * 0.12));
    return {
      wingWidth,
      coreWidth,
      centerWidth,
      wingX: width / 2 - wingWidth / 2,
      coreX: width / 2 - wingWidth - coreWidth / 2,
      inset,
    };
  }

  /** 构建一个完整梯段：外翼（后退）、户中部（前凸带阳台）、中间凹入双窗带。 */
  private buildTier(bottom: number, floors: number, widthScale = 1, depthScale = 1): void {
    const p = this.p;
    const width = p.width * widthScale;
    const depth = p.depth * depthScale;
    const height = floors * p.floorHeight;
    const layout = this.tierLayout(width, depth);
    const frontZ = depth / 2;
    const wingDepth = depth - layout.inset;
    const wingZ = -layout.inset / 2;
    const centerDepth = depth - layout.inset;
    const backExtend = Math.min(1.5, Math.max(0.8, depth * 0.08));
    const wingBackZ = wingZ - wingDepth / 2 - backExtend;
    const coreBackZ = -depth / 2;
    const centerBackZ = wingZ - centerDepth / 2 + 0.9;

    for (const side of [-1, 1] as const) {
      this.addMass(
        side * layout.wingX,
        wingZ,
        layout.wingWidth,
        wingDepth,
        bottom,
        height,
        true,
        backExtend,
      );
      for (let floor = 1; floor < floors; floor += 1) {
        const y = bottom + floor * p.floorHeight;
        this.addBox('accent', [layout.wingWidth + 0.12, 0.14, 0.4], [
          side * layout.wingX,
          y,
          wingZ + wingDepth / 2 + 0.08,
        ]);
        this.addBox('structure', [layout.wingWidth + 0.16, 0.18, 0.24], [
          side * layout.wingX,
          y,
          wingBackZ - 0.08,
        ]);
      }

      this.addGroovedFace({
        normal: side > 0 ? 'right' : 'left',
        center: wingZ - backExtend / 2,
        span: wingDepth + backExtend,
        plane: side * (layout.wingX + layout.wingWidth / 2),
        bottom,
        height,
        floors,
        columns: Math.max(1, Math.round(wingDepth / 4.5)),
      });
    }

    for (const side of [-1, 1] as const) {
      this.addMass(side * layout.coreX, 0, layout.coreWidth, depth, bottom, height);
      for (let floor = 1; floor < floors; floor += 1) {
        this.addBox('structure', [layout.coreWidth + 0.16, 0.18, 0.24], [
          side * layout.coreX,
          bottom + floor * p.floorHeight,
          coreBackZ - 0.08,
        ]);
      }
    }

    const centerFrontZ = wingZ + centerDepth / 2;
    this.addBox('structure', [layout.centerWidth, height, centerFrontZ - centerBackZ - 0.24], [
      0,
      bottom + height / 2,
      (centerFrontZ + centerBackZ) / 2,
    ]);
    this.addGroovedFace({
      normal: 'front',
      center: 0,
      span: layout.centerWidth,
      plane: centerFrontZ,
      bottom,
      height,
      floors,
      columns: 2,
    });
    this.addGroovedFace({
      normal: 'back',
      center: 0,
      span: layout.centerWidth,
      plane: centerBackZ,
      bottom,
      height,
      floors,
      columns: 2,
    });
    for (let floor = 1; floor < floors; floor += 1) {
      this.addBox('structure', [layout.centerWidth + 0.16, 0.18, 0.24], [
        0,
        bottom + floor * p.floorHeight,
        centerBackZ - 0.08,
      ]);
    }

    this.buildCenterBay(
      layout.centerWidth,
      centerFrontZ,
      bottom,
      height,
      floors,
      bottom === 0 ? 1 : 0,
    );

    this.buildPiers(layout, depth, wingDepth, wingZ, bottom, height, backExtend);

    this.buildBalconies(layout, frontZ, depth, bottom, floors, bottom === 0 ? 1 : 0);

    this.buildBackFeatures(
      layout,
      depth,
      wingDepth,
      wingZ,
      backExtend,
      bottom,
      height,
      floors,
      bottom === 0 ? 1 : 0,
    );
  }

  /**
   * 实体墙垛 + 正背立面贴图。
   * 箱体（基层）向内退 0.12m，外覆前凸板块，板块之间留缝，
   * 缝内可见后退的基层，形成模型上的真实凹槽而非贴图黑线。
   * backExtend 让背面向后多伸出，使背面也形成前后错落的体量层次。
   * withFacade 为 false 时只生成素面墙体，由调用方自行叠加几何窗。
   */
  private addMass(
    x: number,
    z: number,
    width: number,
    depth: number,
    bottom: number,
    height: number,
    withFacade = true,
    backExtend = 0,
  ): void {
    const panelThickness = 0.12;
    const totalDepth = depth + backExtend;
    const centerZ = z - backExtend / 2;
    this.addBox('structure', [width, height, totalDepth - panelThickness * 2], [
      x,
      bottom + height / 2,
      centerZ,
    ]);
    if (!withFacade) {
      return;
    }
    const floors = Math.max(1, Math.round(height / this.p.floorHeight));
    this.addGroovedFace({
      normal: 'front',
      center: x,
      span: width,
      plane: z + depth / 2,
      bottom,
      height,
      floors,
      texture: true,
    });
    this.addGroovedFace({
      normal: 'back',
      center: x,
      span: width,
      plane: z - depth / 2 - backExtend,
      bottom,
      height,
      floors,
      columns: 2,
    });
  }

  /**
   * 中间凹入带：每层左右各一扇窗，两窗之间为微凸的竖向立柱，
   * 上下窗之间的层间区域为深色空调位格栅挡板。
   */
  private buildCenterBay(
    centerWidth: number,
    faceZ: number,
    bottom: number,
    height: number,
    floors: number,
    startFloor: number,
  ): void {
    const p = this.p;
    const columnWidth = Math.min(1.6, Math.max(1.0, centerWidth * 0.16));
    const columnProtrude = 0.18;
    const halfWidth = (centerWidth - columnWidth) / 2;
    const winWidth = Math.max(1, halfWidth - 0.7);
    const grillHeight = Math.min(0.72, Math.max(0.5, p.floorHeight * 0.22));
    const winHeight = Math.max(1.2, p.floorHeight - grillHeight - 0.5);

    const columnBottom = bottom + startFloor * p.floorHeight;
    this.addGroovedFace({
      normal: 'front',
      center: 0,
      span: columnWidth,
      plane: faceZ + columnProtrude,
      bottom: columnBottom,
      height: height - (columnBottom - bottom),
      floors: Math.max(1, floors - startFloor),
      columns: 2,
      thickness: columnProtrude,
    });

    for (const side of [-1, 1] as const) {
      const winX = side * (columnWidth / 2 + halfWidth / 2);
      for (let floor = startFloor; floor < floors; floor += 1) {
        const y = bottom + floor * p.floorHeight;

        const grillY = y + grillHeight / 2 + 0.06;
        this.addBox('accent', [halfWidth - 0.24, grillHeight, 0.12], [
          winX,
          grillY,
          faceZ + 0.06,
        ]);
        const slatCount = 4;
        for (let slat = 1; slat < slatCount; slat += 1) {
          this.addBox('accent', [halfWidth - 0.24, 0.06, 0.2], [
            winX,
            y + 0.06 + (grillHeight * slat) / slatCount,
            faceZ + 0.14,
          ]);
        }

        const winCenterY = y + 0.06 + grillHeight + 0.24 + winHeight / 2;
        this.addBox('accent', [winWidth + 0.16, winHeight + 0.16, 0.1], [
          winX,
          winCenterY,
          faceZ + 0.05,
        ]);
        this.addBox('glass', [winWidth, winHeight, 0.14], [
          winX,
          winCenterY,
          faceZ + 0.12,
        ]);
      }
    }
  }

  /** 竖向浅色壁柱：外角柱、外翼与户中部之间的柱、两户之间的柱，兼作分界收头。 */
  private buildPiers(
    layout: TierLayout,
    depth: number,
    wingDepth: number,
    wingZ: number,
    bottom: number,
    height: number,
    backExtend = 0,
  ): void {
    const pierWidth = 0.7;
    const wingPierDepth = wingDepth + 0.3 + backExtend;
    const corePierDepth = depth + 0.3;
    const outerX = layout.wingX + layout.wingWidth / 2 - pierWidth / 2 + 0.12;

    const piers: { x: number; z: number; depth: number }[] = [];
    for (const side of [-1, 1] as const) {
      piers.push({ x: side * outerX, z: wingZ - backExtend / 2, depth: wingPierDepth });
      piers.push({ x: side * (layout.coreX + layout.coreWidth / 2), z: 0, depth: corePierDepth });
      piers.push({ x: side * layout.centerWidth / 2, z: 0, depth: corePierDepth });
    }

    piers.forEach((pier) => {
      this.addBox('structure', [pierWidth - 0.24, height, pier.depth - 0.24], [
        pier.x,
        bottom + height / 2,
        pier.z,
      ]);

      const floors = Math.max(1, Math.round(height / this.p.floorHeight));
      this.addGroovedFace({
        normal: 'front',
        center: pier.x,
        span: pierWidth,
        plane: pier.z + pier.depth / 2,
        bottom,
        height,
        floors,
        columns: 2,
      });
      this.addGroovedFace({
        normal: 'back',
        center: pier.x,
        span: pierWidth,
        plane: pier.z - pier.depth / 2,
        bottom,
        height,
        floors,
        columns: 2,
      });
    });
  }

  /** 户中部每层出挑开敞阳台：挑板 + 透明玻璃栏板 + 白色扶手。 */
  private buildBalconies(
    layout: TierLayout,
    frontZ: number,
    depth: number,
    bottom: number,
    floors: number,
    startFloor: number,
  ): void {
    const balconyWidth = Math.max(2, layout.coreWidth - 0.8);
    const balconyDepth = Math.min(1.9, Math.max(1.2, depth * 0.1));
    const slabThickness = 0.24;
    const railHeight = 1.1;
    const slabZ = frontZ + balconyDepth / 2 - 0.1;

    for (const side of [-1, 1] as const) {
      const x = side * layout.coreX;
      for (let floor = startFloor; floor < floors; floor += 1) {
        const y = bottom + floor * this.p.floorHeight;

        this.addBox('structure', [balconyWidth, slabThickness, balconyDepth + 0.2], [
          x,
          y + slabThickness / 2,
          slabZ,
        ]);

        const railY = y + slabThickness + railHeight / 2;
        this.addBox('glass', [balconyWidth - 0.2, railHeight, 0.1], [
          x,
          railY,
          frontZ + balconyDepth - 0.05,
        ]);
        this.addBox('accent', [balconyWidth + 0.06, 0.1, 0.16], [
          x,
          y + slabThickness + railHeight + 0.05,
          frontZ + balconyDepth - 0.05,
        ]);

        for (const edge of [-1, 1] as const) {
          this.addBox('glass', [0.1, railHeight, balconyDepth], [
            x + edge * (balconyWidth / 2 - 0.05),
            railY,
            frontZ + balconyDepth / 2,
          ]);
        }
      }
    }
  }

  /**
   * 背面细部：外翼每层出挑飘窗（凸出的窗套 + 玻璃），户中部每层设北向阳台，
   * 阳台两端立通高立柱，使背立面与正立面一样具备凹凸层次与真实开窗。
   */
  private buildBackFeatures(
    layout: TierLayout,
    depth: number,
    wingDepth: number,
    wingZ: number,
    backExtend: number,
    bottom: number,
    height: number,
    floors: number,
    startFloor: number,
  ): void {
    const p = this.p;
    const wingBackZ = wingZ - wingDepth / 2 - backExtend;
    const coreBackZ = -depth / 2;

    const bayProtrude = 0.7;
    const bayWidth = Math.max(1.4, Math.min(layout.wingWidth - 0.5, 3.0));
    const bayHeight = Math.max(1.1, p.floorHeight * 0.52);
    const baySill = Math.max(0.65, p.floorHeight * 0.24);

    const balconyWidth = Math.max(2, layout.coreWidth - 1.0);
    const balconyDepth = Math.min(1.5, Math.max(1.0, depth * 0.085));
    const slabThickness = 0.22;
    const railHeight = 1.05;

    for (const side of [-1, 1] as const) {
      const wingX = side * layout.wingX;
      const coreX = side * layout.coreX;

      for (let floor = startFloor; floor < floors; floor += 1) {
        const y = bottom + floor * p.floorHeight;

        const glassY = y + baySill + bayHeight / 2;
        this.addBox('structure', [bayWidth + 0.24, 0.16, bayProtrude + 0.1], [
          wingX,
          y + baySill - 0.08,
          wingBackZ - bayProtrude / 2,
        ]);
        for (const edge of [-1, 1] as const) {
          this.addBox('structure', [0.16, bayHeight + 0.16, bayProtrude + 0.06], [
            wingX + edge * (bayWidth / 2 + 0.08),
            glassY,
            wingBackZ - bayProtrude / 2 + 0.03,
          ]);
        }
        this.addBox('glass', [bayWidth, bayHeight, 0.1], [
          wingX,
          glassY,
          wingBackZ - bayProtrude + 0.05,
        ]);
        for (let mullion = 1; mullion <= 2; mullion += 1) {
          this.addBox('accent', [0.08, bayHeight, 0.16], [
            wingX - bayWidth / 2 + (bayWidth * mullion) / 3,
            glassY,
            wingBackZ - bayProtrude + 0.05,
          ]);
        }
        this.addBox('accent', [bayWidth + 0.32, 0.18, bayProtrude + 0.14], [
          wingX,
          y + baySill + bayHeight + 0.09,
          wingBackZ - bayProtrude / 2,
        ]);

        this.addBox('structure', [balconyWidth + 0.3, slabThickness, balconyDepth + 0.2], [
          coreX,
          y + slabThickness / 2,
          coreBackZ - balconyDepth / 2 + 0.1,
        ]);
        const railY = y + slabThickness + railHeight / 2;
        this.addBox('glass', [balconyWidth - 0.2, railHeight, 0.1], [
          coreX,
          railY,
          coreBackZ - balconyDepth + 0.05,
        ]);
        this.addBox('accent', [balconyWidth + 0.06, 0.1, 0.16], [
          coreX,
          y + slabThickness + railHeight + 0.05,
          coreBackZ - balconyDepth + 0.05,
        ]);
        for (const edge of [-1, 1] as const) {
          this.addBox('glass', [0.1, railHeight, balconyDepth + 0.1], [
            coreX + edge * (balconyWidth / 2 - 0.05),
            railY,
            coreBackZ - balconyDepth / 2 + 0.05,
          ]);
        }
      }

      for (const edge of [-1, 1] as const) {
        this.addBox('structure', [0.3, height, balconyDepth + 0.12], [
          coreX + edge * (balconyWidth / 2 - 0.17),
          bottom + height / 2,
          coreBackZ - balconyDepth / 2 + 0.06,
        ]);
      }
    }
  }

  /** 顶层收分处的挑檐与压顶线脚。 */
  private buildSetbackCornice(y: number): void {
    const { width: W, depth: D } = this.p;
    this.addBox('accent', [W + 0.5, 0.24, D + 0.5], [0, y + 0.12, 0]);
    this.addBox('structure', [W + 0.3, 0.36, D + 0.3], [0, y + 0.42, 0]);
  }

  /** 首层中部大面玻璃入户门厅：玻璃门 + 深色门框 + 白色雨篷。 */
  private buildEntrance(): void {
    const p = this.p;
    const layout = this.tierLayout(p.width, p.depth);
    const frontZ = p.depth / 2 - layout.inset;
    const entranceWidth = Math.min(p.width * 0.3, layout.centerWidth - 0.8, 15);
    const entranceHeight = p.floorHeight * 0.8;
    const glassZ = frontZ + 0.16;

    this.addBox('glass', [entranceWidth, entranceHeight, 0.18], [
      0,
      entranceHeight / 2,
      glassZ,
    ]);

    const frameHeight = entranceHeight + 0.28;
    for (const side of [-1, 1] as const) {
      this.addBox('accent', [0.3, frameHeight, 0.4], [
        side * (entranceWidth / 2 + 0.15),
        frameHeight / 2,
        glassZ + 0.06,
      ]);
    }
    this.addBox('accent', [entranceWidth + 0.6, 0.22, 0.44], [
      0,
      entranceHeight + 0.11,
      glassZ + 0.06,
    ]);

    const mullionCount = 3;
    for (let index = 1; index <= mullionCount; index += 1) {
      const x = -entranceWidth / 2 + (entranceWidth * index) / (mullionCount + 1);
      this.addBox('accent', [0.12, entranceHeight, 0.24], [x, entranceHeight / 2, glassZ + 0.04]);
    }

    this.addBox('structure', [entranceWidth + 1.8, 0.26, 1.8], [
      0,
      entranceHeight + 0.42,
      frontZ + 0.9,
    ]);
  }

  /** 屋顶压顶、白色女儿墙与屋面设备平台。 */
  private buildCrown(topY: number, topWidth: number, topDepth: number): void {
    this.addBox('accent', [topWidth + 1.0, 0.22, topDepth + 1.0], [0, topY + 0.11, 0]);
    this.addBox('structure', [topWidth + 0.8, 0.5, topDepth + 0.8], [0, topY + 0.47, 0]);

    const parapetHeight = 1.0;
    const parapetY = topY + 0.72 + parapetHeight / 2;
    this.addBox('structure', [topWidth + 0.8, parapetHeight, 0.3], [
      0,
      parapetY,
      topDepth / 2 + 0.25,
    ]);
    this.addBox('structure', [topWidth + 0.8, parapetHeight, 0.3], [
      0,
      parapetY,
      -topDepth / 2 - 0.25,
    ]);
    this.addBox('structure', [0.3, parapetHeight, topDepth + 0.8], [
      topWidth / 2 + 0.25,
      parapetY,
      0,
    ]);
    this.addBox('structure', [0.3, parapetHeight, topDepth + 0.8], [
      -topWidth / 2 - 0.25,
      parapetY,
      0,
    ]);

    const equipmentHeight = 1.6;
    this.addBox(
      'accent',
      [Math.min(8, topWidth * 0.22), equipmentHeight, Math.min(4, topDepth * 0.25)],
      [0, topY + 0.72 + equipmentHeight / 2, 0],
    );
  }
}