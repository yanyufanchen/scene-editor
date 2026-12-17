/**
 * 简化新古典主义高层住宅塔楼。
 *
 * 造型要点：
 *  - 三段式竖向构图：暖黄色仿石材基座（双入口门斗）+ 米白真石漆主体 +
 *    顶部阶梯式檐口收头；
 *  - 主体以宽米白墙垛与窄暖黄装饰竖带交替排布，形成强烈的竖向节奏；
 *  - 暖黄竖带每层设白色横向线脚，顶部以白色线脚与装饰柱头收束；
 *  - 米白墙垛内为规整的竖向窗列（由立面 PBR 贴图表达）；
 *  - 中部体量前凸、两端体量后退，形成「中间突出、两边收进」的立面层次；
 *  - 背面各墙垛进深前后错落，覆真实凹槽板块并叠层间压条，
 *    形成与正立面呼应的凹凸层次，而非单一平面；
 *  - 侧面（山墙）为素面米白墙，每层仅两列细长窗；
 *  - 顶部各竖向单元按高低错落收头，形成阶梯式天际线，局部设烟囱。
 */
import * as THREE from 'three';
import type { ParametricBuildContext } from '../parametric/ParametricComponent';
import { facadeTextureSet } from '../utils/facadeTextures';
import { BuildingComponent, type BuildingParams } from './BuildingComponent';
import type { BuildingMaterials } from './buildingKit';

interface VerticalLayout {
  /** 米白墙垛数量。 */
  creamCount: number;
  /** 单个米白墙垛宽度。 */
  creamWidth: number;
  /** 暖黄装饰竖带宽度。 */
  yellowWidth: number;
  /** 各米白墙垛中心 X。 */
  creamX: number[];
  /** 各暖黄竖带中心 X。 */
  yellowX: number[];
}

/** 体量前后关系：中部前凸、两端后退。 */
interface ShaftZones {
  /** 端部体量相对中部的前后收进量。 */
  inset: number;
  /** 端部体量进深。 */
  wingDepth: number;
  /** 端部体量中心 Z（背立面与中部齐平）。 */
  wingZ: number;
  /** 前凸中部体量的左右边界。 */
  centerLeft: number;
  centerRight: number;
}

/** 按权重混合两个十六进制颜色，用于派生柔和的层间线脚色。 */
function blendHex(base: string, tint: string, weight: number): string {
  const toRgb = (hex: string) => {
    const value = hex.replace('#', '');
    const full =
      value.length === 3
        ? value
            .split('')
            .map((char) => char + char)
            .join('')
        : value.padEnd(6, '0');
    return {
      r: parseInt(full.slice(0, 2), 16),
      g: parseInt(full.slice(2, 4), 16),
      b: parseInt(full.slice(4, 6), 16),
    };
  };
  const from = toRgb(base);
  const to = toRgb(tint);
  const channel = (a: number, b: number) => Math.round(a * (1 - weight) + b * weight);
  const hex = (value: number) => Math.min(255, Math.max(0, value)).toString(16).padStart(2, '0');
  return `#${hex(channel(from.r, to.r))}${hex(channel(from.g, to.g))}${hex(channel(from.b, to.b))}`;
}

export class NeoClassicalResidentialComponent extends BuildingComponent {
  readonly type = 'NeoClassicalResidential' as const;
  readonly modelType = 'neoClassicalResidential' as const;
  readonly style = '简化新古典高层住宅';
  readonly facadeBays = 2;

  private mainHeight = 0;
  private shaftBottom = 0;

  protected createMaterials(
    params: BuildingParams,
    context: ParametricBuildContext,
  ): BuildingMaterials {
    const facade = facadeTextureSet({
      wallColor: params.wallColor,
      accentColor: blendHex(params.accentColor, params.wallColor, 0.62),
      glassColor: params.glassColor,
      frameColor: this.str(context, 'frameColor', '#322a24'),
      bays: this.facadeBays,
      floors: 1,
      windowRatio: params.windowRatio,
      pattern: 'classicalPilaster',
    });

    const facadeMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: facade.map,
      roughnessMap: facade.roughnessMap,
      normalMap: facade.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 1,
      metalness: 0.06,
    });
    facadeMaterial.userData.__owned = true;
    facadeMaterial.userData.__textures = [facade.map, facade.roughnessMap, facade.normalMap];

    const structure = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.wallColor).lerp(new THREE.Color(0xffffff), 0.32),
      roughness: context.roughness ?? 0.9,
      metalness: context.metalness ?? 0.04,
    });
    structure.userData.__owned = true;

    const accent = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.accentColor),
      roughness: 0.66,
      metalness: 0.1,
    });
    accent.userData.__owned = true;

    const glass = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.glassColor),
      roughness: 0.12,
      metalness: 0.6,
      transparent: true,
      opacity: 0.62,
    });
    glass.userData.__owned = true;

    const lobby = new THREE.MeshStandardMaterial({
      color: new THREE.Color(params.lobbyColor),
      roughness: 0.74,
      metalness: 0.06,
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
    const podiumHeight = this.p.podiumFloors * this.p.floorHeight;
    if (podiumHeight > 0) {
      this.buildBase(podiumHeight);
    }
    this.mainHeight = Math.max(1, this.p.floors) * this.p.floorHeight;
    this.shaftBottom = podiumHeight;
    this.buildShaft(podiumHeight);
    this.buildCrown(podiumHeight + this.mainHeight);
  }

  /** 暖黄竖带与米白墙垛的交替排布：墙垛约两开间宽，竖带为窄装饰条。 */
  private bandLayout(): VerticalLayout {
    const { width: W, bayWidth } = this.p;
    const yellowWidth = Math.min(2.8, Math.max(1.2, bayWidth * 0.62));
    const creamCount = Math.max(
      2,
      Math.round((W + yellowWidth) / (bayWidth * 2 + yellowWidth)),
    );
    const creamWidth = (W - (creamCount - 1) * yellowWidth) / creamCount;

    const creamX: number[] = [];
    const yellowX: number[] = [];
    let cursor = -W / 2;
    for (let index = 0; index < creamCount; index += 1) {
      creamX.push(cursor + creamWidth / 2);
      cursor += creamWidth;
      if (index < creamCount - 1) {
        yellowX.push(cursor + yellowWidth / 2);
        cursor += yellowWidth;
      }
    }

    return { creamCount, creamWidth, yellowWidth, creamX, yellowX };
  }

  /**
   * 体量前后分区：两端墙垛后退 inset，中部（含暖黄竖带）保持原进深，
   * 形成「中间突出、两边收进」的立面层次；背立面保持齐平。
   */
  private computeZones(layout: VerticalLayout): ShaftZones {
    const { depth: D } = this.p;
    const inset = Math.min(2.6, Math.max(1.2, D * 0.11));
    const wingDepth = Math.max(4, D - inset);
    return {
      inset,
      wingDepth,
      wingZ: -inset / 2,
      centerLeft: layout.yellowX[0] - layout.yellowWidth / 2,
      centerRight: layout.yellowX[layout.yellowX.length - 1] + layout.yellowWidth / 2,
    };
  }

  /** 暖黄仿石材基座：随体量前后错落，中部设双入口门斗。 */
  private buildBase(height: number): void {
    const { depth: D } = this.p;
    const layout = this.bandLayout();
    const zones = this.computeZones(layout);
    const plinthH = Math.min(0.9, Math.max(0.5, height * 0.16));
    const bodyH = Math.max(1, height - plinthH);

    const centerWidth = zones.centerRight - zones.centerLeft;
    const centerX = (zones.centerLeft + zones.centerRight) / 2;
    const centerDepth = D + 1.2;
    const wingDepth = zones.wingDepth + 1.2;

    this.addBaseBlock(centerWidth, centerDepth, centerX, 0, height, plinthH, bodyH);
    this.addBaseBlock(
      layout.creamWidth,
      wingDepth,
      layout.creamX[0],
      zones.wingZ,
      height,
      plinthH,
      bodyH,
    );
    this.addBaseBlock(
      layout.creamWidth,
      wingDepth,
      layout.creamX[layout.creamCount - 1],
      zones.wingZ,
      height,
      plinthH,
      bodyH,
    );

    const frontZ = centerDepth / 2;
    const entranceW = Math.min(centerWidth * 0.4, 5.4);
    const entranceH = Math.max(1.8, Math.min(bodyH - 0.6, 3.4));
    const entranceX = Math.min(centerWidth * 0.24, centerWidth / 2 - entranceW / 2 - 0.4);

    for (const sign of [-1, 1]) {
      const x = centerX + sign * entranceX;
      const porchZ = frontZ + 0.55;
      const porchFaceZ = porchZ + 0.9;
      this.addBox('lobby', [entranceW, entranceH, 1.8], [x, plinthH + entranceH / 2, porchZ]);
      this.addBox('accent', [entranceW + 0.7, 0.18, 2.15], [x, plinthH + entranceH + 0.09, porchZ]);
      this.addBox('structure', [entranceW + 0.45, 0.36, 2.0], [x, plinthH + entranceH + 0.36, porchZ]);
      this.addBox('glass', [entranceW * 0.62, entranceH * 0.74, 0.2], [
        x,
        plinthH + entranceH * 0.37 + 0.08,
        porchFaceZ + 0.09,
      ]);
    }
  }

  /** 基座单体：暖黄石材体量 + 深色勒脚 + 白色压顶线脚。 */
  private addBaseBlock(
    width: number,
    depth: number,
    x: number,
    z: number,
    height: number,
    plinthH: number,
    bodyH: number,
  ): void {
    this.addBox('lobby', [width, bodyH, depth], [x, plinthH + bodyH / 2, z]);
    this.addBox('accent', [width + 0.5, plinthH, depth + 0.5], [x, plinthH / 2, z]);
    this.addBox('accent', [width + 0.2, 0.16, depth + 0.2], [x, height - 0.08, z]);
    this.addBox('structure', [width + 0.5, 0.42, depth + 0.5], [x, height + 0.21, z]);
  }

  /** 米白主体：中部墙垛前凸承载窗列，两端墙垛后退，暖黄竖带穿插其间。 */
  private buildShaft(bottom: number): void {
    const { depth: D, floors, floorHeight } = this.p;
    const layout = this.bandLayout();
    const zones = this.computeZones(layout);
    const height = this.mainHeight;
    const bandDepth = D + 0.6;
    const backBase = -D / 2;

    layout.creamX.forEach((x, index) => {
      const isEnd = index === 0 || index === layout.creamCount - 1;
      const frontZ = (isEnd ? zones.wingZ : 0) + (isEnd ? zones.wingDepth : D) / 2;
      const backZ = backBase - (isEnd ? 1.4 : index % 2 === 0 ? 0.9 : 0.4);
      this.addPierMass(x, layout.creamWidth, frontZ, backZ, bottom, height, floors);
    });

    layout.yellowX.forEach((x) => {
      this.addBox('lobby', [layout.yellowWidth, height, bandDepth], [x, bottom + height / 2, 0]);
      for (let floor = 1; floor < floors; floor += 1) {
        this.addBox('structure', [layout.yellowWidth + 0.14, 0.16, bandDepth + 0.1], [
          x,
          bottom + floor * floorHeight,
          0,
        ]);
      }
      this.addBox('structure', [layout.yellowWidth + 0.36, 0.42, bandDepth + 0.24], [
        x,
        bottom + height - 0.21,
        0,
      ]);
    });

    for (const side of [-1, 1] as const) {
      this.buildEndFace(side, zones);
    }
  }

  /**
   * 主体墙垛体量：正面保持原立面贴图，背面按各自进深错落并覆真实凹槽板块，
   * 层间再加一道浅色压条，形成背立面「前后凹凸 + 横竖分格」的层次。
   */
  private addPierMass(
    x: number,
    width: number,
    frontZ: number,
    backZ: number,
    bottom: number,
    height: number,
    floors: number,
  ): void {
    const panelThickness = 0.12;
    const depth = Math.max(0.8, frontZ - backZ);
    this.addBox('structure', [width - panelThickness * 2, height, depth - panelThickness * 2], [
      x,
      bottom + height / 2,
      (frontZ + backZ) / 2,
    ]);

    this.addFacade({ width, height, x, y: bottom + height / 2, z: frontZ, rotationY: 0 });

    this.addGroovedFace({
      normal: 'back',
      center: x,
      span: width,
      plane: backZ,
      bottom,
      height,
      floors,
      columns: 2,
      texture: true,
    });

    for (let floor = 1; floor < floors; floor += 1) {
      this.addBox('structure', [width + 0.12, 0.18, 0.22], [
        x,
        bottom + floor * this.p.floorHeight,
        backZ - 0.07,
      ]);
    }
  }

  /**
   * 侧面（山墙）：厚实米白实墙 + 每层两列细长窗。
   * 墙板、层间线脚与窗扇均使用带厚度的实体块，并以明显的高差错开，
   * 避免单面片贴附墙面在远视角下因深度精度不足产生的闪面。
   */
  private buildEndFace(side: -1 | 1, zones: ShaftZones): void {
    const { width: W, floors, floorHeight } = this.p;
    const top = this.shaftBottom + this.mainHeight;
    const wallThickness = 0.36;
    const wallCenterX = side * (W / 2 + wallThickness / 2);
    const wallFaceX = side * (W / 2 + wallThickness);

    this.addBox('structure', [wallThickness, top, zones.wingDepth], [
      wallCenterX,
      top / 2,
      zones.wingZ,
    ]);

    const winW = Math.min(1.4, zones.wingDepth * 0.1);
    const winH = floorHeight * 0.62;
    const columnOffset = zones.wingDepth / 6;
    const sillThickness = 0.2;
    const glassThickness = 0.14;

    for (let floor = 0; floor < floors; floor += 1) {
      const centerY = this.shaftBottom + floor * floorHeight + floorHeight / 2;
      this.addBox('structure', [sillThickness, 0.16, zones.wingDepth], [
        side * (W / 2 + wallThickness + sillThickness / 2),
        this.shaftBottom + floor * floorHeight + floorHeight - 0.08,
        zones.wingZ,
      ]);
      for (const column of [-1, 1]) {
        this.addBox('glass', [glassThickness, winH, winW], [
          side * (W / 2 + wallThickness + glassThickness / 2),
          centerY,
          zones.wingZ + column * columnOffset,
        ]);
      }
    }
  }

  /** 阶梯式檐口收头：各竖向单元按体量前后与高低错落收头，局部设烟囱。 */
  private buildCrown(top: number): void {
    const { depth: D } = this.p;
    const layout = this.bandLayout();
    const zones = this.computeZones(layout);

    layout.creamX.forEach((x, index) => {
      const isEnd = index === 0 || index === layout.creamCount - 1;
      const depth = isEnd ? zones.wingDepth : D;
      const z = isEnd ? zones.wingZ : 0;
      const rimExtra = isEnd ? 0.3 : 0;

      this.addBox('accent', [layout.creamWidth + 0.5 + rimExtra, 0.16, depth + 0.6], [x, top + 0.08, z]);
      this.addBox('structure', [layout.creamWidth + 0.7 + rimExtra, 0.5, depth + 0.9], [x, top + 0.41, z]);
      this.addBox('accent', [layout.creamWidth + 0.5 + rimExtra, 0.14, depth + 0.7], [x, top + 0.73, z]);

      const rise = isEnd ? 0.9 : index % 2 === 0 ? 2.4 : 1.6;
      this.addBox('structure', [layout.creamWidth - 0.2, rise, depth + 0.2], [
        x,
        top + 0.82 + rise / 2,
        z,
      ]);
      this.addBox('accent', [layout.creamWidth - 0.05, 0.16, depth + 0.3], [
        x,
        top + 0.82 + rise - 0.08,
        z,
      ]);
      this.addBox('structure', [layout.creamWidth + 0.15, 0.36, depth + 0.5], [
        x,
        top + 0.82 + rise + 0.18,
        z,
      ]);
    });

    const bandDepth = D + 0.6;
    layout.yellowX.forEach((x) => {
      this.addBox('structure', [layout.yellowWidth + 0.5, 0.5, bandDepth + 0.35], [x, top + 1.07, 0]);
      this.addBox('structure', [layout.yellowWidth * 0.5, 0.7, bandDepth + 0.3], [x, top + 1.67, 0]);
      this.addBox('accent', [layout.yellowWidth * 0.68, 0.14, bandDepth + 0.36], [x, top + 2.09, 0]);
    });

    const chimneyX = layout.creamX[0] - layout.creamWidth * 0.22;
    const chimneyBase = top + 0.82 + 0.9 + 0.36;
    this.addBox('structure', [0.9, 2.2, 0.9], [chimneyX, chimneyBase + 1.1, zones.wingZ]);
    this.addBox('accent', [1.2, 0.2, 1.2], [chimneyX, chimneyBase + 2.3, zones.wingZ]);
  }
}