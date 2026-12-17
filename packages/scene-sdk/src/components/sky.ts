import * as THREE from 'three';
import { SkyMesh } from 'three/examples/jsm/objects/SkyMesh.js';
import type { SunState } from './sun';

/**
 * 程序化大气天空（three.js 官方 SkyMesh）。
 *
 * 基于 Preetham 分析大气模型重建天空辐亮度，并内置程序化 FBM 云层：
 *  - 瑞利散射（天空的蓝色）
 *  - 米氏散射（太阳周围的白色晕光、地平线雾霾）
 *  - 太阳圆盘
 *  - 时间驱动的体云（覆盖度 / 密度 / 缩放 / 速度可调）
 *
 * SkyMesh 以 TSL NodeMaterial 实现，仅支持 WebGPURenderer。
 * 太阳方向由 {@link resolveSunState} 推导，天然支持日夜循环时间轴。
 */
export class ProceduralSky {
  readonly mesh: SkyMesh;

  constructor() {
    this.mesh = new SkyMesh();
    this.mesh.name = 'sky-mesh';
    this.mesh.frustumCulled = false;

    // 默认大气参数，与官方 meshlets_city 示例一致的清新白昼天空。
    this.mesh.turbidity.value = 2;
    this.mesh.rayleigh.value = 1;
    this.mesh.mieCoefficient.value = 0.005;
    this.mesh.mieDirectionalG.value = 0.8;
    this.mesh.cloudScale.value = 0.0002;
    this.mesh.cloudSpeed.value = 0.00002;
    this.mesh.cloudElevation.value = 0.5;
    this.mesh.showSunDisc.value = 1;
  }

  /** 依据太阳状态刷新天空穹顶（尺度 / 太阳方向），云层使用 SkyMesh 内置默认参数。 */
  update(state: SunState, worldSize: number, cameraFar: number): void {
    const radius = Math.max(80, Math.min(cameraFar * 0.7, worldSize * 1.5));
    this.mesh.scale.setScalar(radius);

    // 太阳方向为指向太阳的单位向量，SkyMesh 在着色器内自行归一化。
    this.mesh.sunPosition.value.copy(state.direction);
  }

  /** 让天空穹顶跟随相机，避免相机移动后穿出天空盒。 */
  followCamera(camera: THREE.Camera): void {
    this.mesh.position.copy(camera.position);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}