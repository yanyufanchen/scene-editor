/**
 * 柜台组件：写实商业展柜 / 导购柜台。
 *
 * 木纹下柜 + 玻璃橱窗 + 石材台面 + 金属拉丝边框与踢脚，取代早期
 * 「纯色方盒 + 平板」的卡通造型。组件只依据上下文参数构建本地对象，
 * 落位与朝向由调用方控制。
 */
import * as THREE from 'three';
import type { ParametricComponentType } from '@scene/shared';
import type { ParametricBuildContext } from '../parametric/ParametricComponent';
import { ParametricComponent } from '../parametric/ParametricComponent';
import { addMesh, createOwnedMaterial, createPhysicalMaterial, roundedBox } from './kit';
import {
  brushedMetalTextureSet,
  stoneTextureSet,
  woodTextureSet,
} from './textures';

export class CounterComponent extends ParametricComponent {
  readonly type: ParametricComponentType = 'Counter';
  readonly modelType = 'counter' as const;

  build(context: ParametricBuildContext): THREE.Object3D {
    const width = this.num(context, 'width', 2.4);
    const height = this.num(context, 'height', 1.0);
    const depth = this.num(context, 'depth', 0.8);
    const color = this.str(context, 'color', context.color || '#e8e2d6');
    const topColor = this.str(context, 'topColor', '#9fa6ad');
    const roughness = this.num(context, 'roughness', 0.55);
    const metalness = this.num(context, 'metalness', 0.05);

    const group = new THREE.Group();
    group.name = '柜台';

    const darkHex = (hex: string, factor: number): string =>
      `#${new THREE.Color(hex).multiplyScalar(factor).getHexString()}`;

    // 木纹下柜。
    const wood = woodTextureSet(color, darkHex(color, 0.55));
    const bodyMaterial = createOwnedMaterial(
      {
        color: new THREE.Color(color),
        roughness,
        metalness,
        envMapIntensity: 0.6,
      },
      wood,
    );

    // 石材台面。
    const stone = stoneTextureSet(topColor, darkHex(topColor, 0.72));
    const topMaterial = createOwnedMaterial(
      {
        color: new THREE.Color(topColor),
        roughness: 0.28,
        metalness: 0.04,
        envMapIntensity: 0.8,
      },
      stone,
    );

    // 金属拉丝边框与踢脚。
    const metal = brushedMetalTextureSet('#aeb4ba');
    const metalMaterial = createOwnedMaterial(
      {
        color: new THREE.Color('#aeb4ba'),
        roughness: 0.32,
        metalness: 0.9,
        envMapIntensity: 1.0,
      },
      metal,
    );

    // 玻璃橱窗：半透明深色玻璃，反射强、可透出内部陈列品。
    const glassMaterial = createPhysicalMaterial({
      color: new THREE.Color('#16202a'),
      roughness: 0.12,
      metalness: 0.15,
      transparent: true,
      opacity: 0.34,
      envMapIntensity: 1.6,
      depthWrite: false,
    });

    // 橱窗内陈列品：浅色哑光展品。
    const exhibitMaterial = createOwnedMaterial({
      color: new THREE.Color('#e7d9bd'),
      roughness: 0.5,
      metalness: 0.06,
      envMapIntensity: 0.7,
    });

    // 灯带。
    const lightMaterial = createOwnedMaterial({
      color: 0xfff3e2,
      emissive: new THREE.Color(0xffd9a6),
      emissiveIntensity: 1.4,
      roughness: 0.36,
      metalness: 0,
    });

    const bodyHeight = height * 0.52;
    const displayHeight = height * 0.4;
    const topThickness = height * 0.09;

    // 下部实心柜体：圆角盒，前脸带弧面。
    const body = roundedBox(width, bodyHeight, depth, height * 0.03, 3);
    body.translate(0, bodyHeight / 2, 0);
    addMesh(group, body, bodyMaterial);

    // 玻璃橱窗：圆角盒，内凹于柜体形成展示空间。
    const cabinet = roundedBox(width * 0.94, displayHeight, depth * 0.9, height * 0.025, 2);
    cabinet.translate(0, bodyHeight + displayHeight / 2, 0);
    addMesh(group, cabinet, glassMaterial);

    // 橱窗内陈列品：左右各一个圆角展品，底部沉入柜体避免悬空。
    for (const side of [-1, 1] as const) {
      const exhibit = roundedBox(
        width * 0.14,
        displayHeight * 0.46,
        width * 0.14,
        height * 0.02,
        2,
      );
      exhibit.translate(side * width * 0.26, bodyHeight + displayHeight * 0.24, 0);
      addMesh(group, exhibit, exhibitMaterial);
    }

    // 石材台面：圆角大板，四周略出挑。
    const top = roundedBox(width * 1.06, topThickness, depth * 1.14, topThickness * 0.45, 3);
    top.translate(0, bodyHeight + displayHeight + topThickness / 2, 0);
    addMesh(group, top, topMaterial);

    // 金属拉丝边框：橱窗四角竖框 + 台面下沿收边。
    for (const sideX of [-1, 1] as const) {
      for (const sideZ of [-1, 1] as const) {
        const frame = roundedBox(
          width * 0.025,
          displayHeight,
          depth * 0.03,
          width * 0.01,
          2,
        );
        frame.translate(sideX * width * 0.47, bodyHeight + displayHeight / 2, sideZ * depth * 0.45);
        addMesh(group, frame, metalMaterial);
      }
    }

    // 台面下沿灯带：暖色灯条，照亮橱窗。
    const strip = roundedBox(width * 0.9, height * 0.025, depth * 0.05, height * 0.01, 2);
    strip.translate(0, bodyHeight + displayHeight + height * 0.005, -depth * 0.44);
    addMesh(group, strip, lightMaterial);

    // 金属踢脚：底部四角矮脚，抬高柜体。
    for (const sideX of [-1, 1] as const) {
      for (const sideZ of [-1, 1] as const) {
        const foot = new THREE.CylinderGeometry(width * 0.03, width * 0.022, height * 0.05, 10);
        foot.translate(sideX * width * 0.42, height * 0.025, sideZ * depth * 0.4);
        addMesh(group, foot, metalMaterial);
      }
    }

    return group;
  }
}