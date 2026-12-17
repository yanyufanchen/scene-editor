import * as THREE from 'three';
import { NodeMaterial } from 'three/webgpu';
import {
  Fn,
  max,
  mix,
  modelViewProjection,
  normalize,
  positionLocal,
  pow,
  uniform,
  varyingProperty,
  vec4,
} from 'three/tsl';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import { SunLightNode } from 'three/examples/jsm/lights/SunLightNode.js';
import type { SceneGlobalConfig, SkySettings, SunSettings } from '@scene/shared';
import { resolveSunState, type SunState } from './sun';
import { ProceduralSky } from './sky';

// WebGPURenderer 需要为 SunLight 注册其节点实现，否则无法参与着色。
SunLight.registerNode(SunLightNode);

const Y_AXIS = new THREE.Vector3(0, 1, 0);

const DEFAULT_SUN: SunSettings = {
  timeOfDay: 9.5,
  azimuth: 135,
  elevation: 45,
  intensity: 2.4,
  color: '#fff4e0',
  shadow: true,
};

/** 阴影覆盖距离的初始值（米），与默认取景的相机距离相匹配。 */
const DEFAULT_SHADOW_RANGE = 160;

const NIGHT_SKY = new THREE.Color('#0a1222');
const DAY_SKY = new THREE.Color('#9dc0e2');
const NIGHT_AMBIENT = new THREE.Color('#3a4a66');
const NIGHT_GROUND = new THREE.Color('#232a2c');
const MOON_LIGHT = new THREE.Color('#9fb6d8');

export interface SceneEnvironmentOptions {
  /** 是否加载天空（纯色背景 / 渐变穹顶 / 程序化大气），默认 true。 */
  sky?: boolean;
  /** 是否加载太阳光（SunLight），默认 true。 */
  sun?: boolean;
}

export class SceneEnvironment {
  readonly ground: THREE.Mesh;
  private readonly scene: THREE.Scene;
  private readonly enableSky: boolean;
  private readonly enableSun: boolean;
  private readonly ambient = new THREE.AmbientLight('#ffffff', 0.5);
  private readonly hemi = new THREE.HemisphereLight('#ffffff', '#3a4030', 0.35);
  private readonly sun = new SunLight('#fff4e0', 2.4);
  private readonly sky = new ProceduralSky();
  private readonly sunState: SunState = resolveSunState(DEFAULT_SUN);
  private skyDome: THREE.Mesh | null = null;
  private worldSize = 200;
  private cameraFar = 4000;
  private sunHelper: THREE.Line | null = null;
  private readonly tmpDirection = new THREE.Vector3();
  private readonly uSkyTopColor = uniform(new THREE.Vector3(0.62, 0.75, 0.89));
  private readonly uSkyBottomColor = uniform(new THREE.Vector3(0.04, 0.07, 0.13));

  constructor(scene: THREE.Scene, options: SceneEnvironmentOptions = {}) {
    this.scene = scene;
    this.enableSky = options.sky !== false;
    this.enableSun = options.sun !== false;
    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshStandardMaterial({ color: '#7d876e', roughness: 1, metalness: 0 }),
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.ground.name = 'ground';

    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;

    this.sky.mesh.visible = false;

    scene.add(this.ground, this.ambient, this.hemi);
    if (this.enableSun) scene.add(this.sun);
    if (this.enableSky) scene.add(this.sky.mesh);
  }

  apply(config: SceneGlobalConfig): void {
    this.worldSize = config.scene.worldSize;
    if (this.enableSun) this.applySun(config);
    if (this.enableSky) this.applySky(config);
    this.applySceneSettings(config);
    this.updateSunHelper();
  }

  /** 让天空穹顶跟随相机，避免相机移动后穿出天空球（由渲染循环每帧调用）。 */
  followCamera(camera: THREE.PerspectiveCamera, target?: THREE.Vector3): void {
    this.cameraFar = camera.far;
    if (this.enableSky) this.sky.followCamera(camera);
    if (this.skyDome) this.skyDome.position.copy(camera.position);
    if (target) this.updateShadowDistance(camera.position.distanceTo(target));
  }

  setGroundVisible(visible: boolean): void {
    this.ground.visible = visible;
  }

  /**
   * 解析后处理体积雾实际使用的雾色。
   *
   * 雾色需要与天空、环境光同步随昼夜过渡，否则夜间会出现亮灰色雾墙。
   */
  resolveFogColor(color: string): THREE.Color {
    const fogColor = new THREE.Color(color);
    const state = this.sunState;
    fogColor.lerp(NIGHT_AMBIENT, state.night * 0.9);
    fogColor.multiplyScalar(0.35 + 0.65 * state.daylight);
    return fogColor;
  }

  /** 显示/隐藏太阳光的辅助指示（选中场景树中的「太阳光」时高亮其方向）。 */
  setSunHelperVisible(visible: boolean): void {
    if (visible && !this.sunHelper) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 0], 3),
      );
      const material = new THREE.LineBasicMaterial({
        color: 0xffc75a,
        depthTest: false,
        toneMapped: false,
        transparent: true,
        opacity: 0.9,
      });
      this.sunHelper = new THREE.Line(geometry, material);
      this.sunHelper.name = 'sun-helper';
      this.scene.add(this.sunHelper);
      this.updateSunHelper();
    }
    if (this.sunHelper) this.sunHelper.visible = visible;
  }

  private applySceneSettings(config: SceneGlobalConfig): void {
    const settings = config.scene;
    const state = this.sunState;

    this.ground.scale.set(settings.worldSize, settings.worldSize, 1);
    this.ground.position.y = 0;

    // 环境光与半球光随太阳高度角在昼夜之间过渡，保证夜间场景仍保留基础可见度。
    this.ambient.color.copy(state.lightColor).lerp(NIGHT_AMBIENT, state.night * 0.8);
    this.ambient.intensity = THREE.MathUtils.lerp(0.18, Math.max(settings.ambient.intensity, 0.4), state.daylight);
    this.hemi.color.copy(state.lightColor).lerp(NIGHT_AMBIENT, state.night * 0.85);
    this.hemi.groundColor.copy(new THREE.Color(config.sky.bottomColor)).lerp(NIGHT_GROUND, state.night * 0.9);
    this.hemi.intensity = THREE.MathUtils.lerp(0.12, 0.42, state.daylight);

    // 雾效统一交给渲染引擎的后处理体积雾（RenderEngine.applyFog）实现，
    // 这里不再创建 FogExp2：场景雾只作用于材质，无法做高度衰减，
    // 且与后处理雾叠加会导致画面二次变灰。
    this.scene.fog = null;
  }

  private applySky(config: SceneGlobalConfig): void {
    const sky = config.sky;
    const state = this.sunState;

    if (sky.kind === 'color') {
      this.scene.background = new THREE.Color(sky.color);
      this.setGradientSkyVisible(false, sky);
      this.sky.mesh.visible = false;
      return;
    }

    this.scene.background = NIGHT_SKY.clone().lerp(DAY_SKY, state.daylight);

    if (sky.kind === 'gradient') {
      this.sky.mesh.visible = false;
      this.setGradientSkyVisible(true, sky);
      return;
    }

    this.setGradientSkyVisible(false, sky);
    this.sky.mesh.visible = true;
    this.sky.update(state, this.worldSize, this.cameraFar);
  }

  private applySun(config: SceneGlobalConfig): void {
    const sun = config.sun;
    resolveSunState(sun, this.sunState);
    const state = this.sunState;

    // 太阳落到地平线以下后改用月光方向，避免夜间主光从地下打上来。
    const moonlit = state.sinElevation < -0.02;
    const direction = this.tmpDirection.copy(state.direction);
    if (moonlit) direction.multiplyScalar(-1).applyAxisAngle(Y_AXIS, 0.4);

    this.sun.color.copy(moonlit ? MOON_LIGHT : state.lightColor);
    if (!moonlit) this.sun.color.lerp(new THREE.Color(sun.color), 0.35);
    this.sun.intensity = moonlit ? sun.intensity * 0.04 * state.night : state.lightIntensity;
    // SunLight 由自身位置定义光照方向（从位置指向原点），无需 target。
    this.sun.position.copy(direction).multiplyScalar(Math.max(50, this.worldSize * 0.6));
    this.sun.castShadow = sun.shadow && state.sinElevation > 0.01;
    this.sun.shadow.mapSize.set(config.renderer.shadowMapSize, config.renderer.shadowMapSize);
    // PCF 采样半径按纹素计，默认 1 会让阴影边缘只剩硬切边。
    this.sun.shadow.radius = 2;

    // SunLight 使用两级联阴影（CSM），级联覆盖范围完全由 shadow.camera.far 决定。
    // 之前固定成 worldSize * 4（1000 米场景即 4000 米），每个级联要摊到近 1 米一个
    // 阴影像素，树影只剩几个大色块；这里先给一个贴近默认取景的初始值，
    // 之后由 updateShadowDistance 跟随相机距离动态收缩。
    const camera = this.sun.shadow.camera;
    camera.near = 0.5;
    camera.far = this.shadowDistanceFor(DEFAULT_SHADOW_RANGE);
  }

  /** 阴影覆盖距离上限：远景整体预览时仍能保留阴影，但不会无限摊薄采样密度。 */
  private shadowDistanceFor(range: number): number {
    const limit = Math.max(200, this.worldSize * 0.8);
    return THREE.MathUtils.clamp(range, 40, limit);
  }

  /**
   * 阴影覆盖距离跟随「相机到观察目标」的距离伸缩。
   *
   * 级联阴影的纹素尺寸与 shadow.camera.far 成正比，把 far 收敛到当前观察尺度的
   * 约 1.6 倍后，阴影在屏幕上的采样密度基本恒定：拉近看细节时阴影清晰，
   * 拉远看全场景时阴影也不会整块丢失。
   */
  private updateShadowDistance(distance: number): void {
    if (!this.sun.castShadow) return;
    const camera = this.sun.shadow.camera;
    const next = this.shadowDistanceFor(distance * 1.6);
    if (Math.abs(camera.far - next) < 1) return;
    camera.far = next;
  }

  private skyRadius(): number {
    return Math.max(80, Math.min(this.cameraFar * 0.7, this.worldSize * 1.5));
  }

  private setGradientSkyVisible(visible: boolean, sky: SkySettings): void {
    if (!visible) {
      if (this.skyDome) this.skyDome.visible = false;
      return;
    }

    if (!this.skyDome) {
      const uSkyTopColor = this.uSkyTopColor;
      const uSkyBottomColor = this.uSkyBottomColor;

      const vDirection = varyingProperty('vec3', 'vDirection');

      const vertexNode = Fn(() => {
        vDirection.assign(positionLocal);
        return modelViewProjection;
      })();

      const colorNode = Fn(() => {
        const dir = normalize(vDirection);
        const t = pow(max(dir.y, 0.0), 0.55);
        return vec4(mix(uSkyBottomColor, uSkyTopColor, t), 1.0);
      })();

      const material = new NodeMaterial();
      material.vertexNode = vertexNode;
      material.colorNode = colorNode;
      material.side = THREE.BackSide;
      material.depthWrite = false;
      material.depthTest = false;
      material.fog = false;
      material.toneMapped = true;

      this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), material);
      this.skyDome.name = 'gradient-sky';
      this.skyDome.frustumCulled = false;
      this.skyDome.renderOrder = -2;
      this.scene.add(this.skyDome);
    }

    this.skyDome.visible = true;
    this.skyDome.scale.setScalar(this.skyRadius());
    const night = this.sunState.night;
    const topColor = new THREE.Color(sky.topColor).lerp(NIGHT_SKY, night * 0.85);
    this.uSkyTopColor.value.set(topColor.r, topColor.g, topColor.b);
    const bottomColor = new THREE.Color(sky.bottomColor).lerp(NIGHT_SKY, night * 0.7);
    this.uSkyBottomColor.value.set(bottomColor.r, bottomColor.g, bottomColor.b);
  }

  private updateSunHelper(): void {
    if (!this.sunHelper) return;
    const attr = this.sunHelper.geometry.getAttribute('position') as THREE.BufferAttribute;
    const tip = new THREE.Vector3()
      .copy(this.sun.position)
      .normalize()
      .multiplyScalar(Math.max(10, this.worldSize * 0.25));
    attr.setXYZ(0, 0, 0, 0);
    attr.setXYZ(1, tip.x, tip.y, tip.z);
    attr.needsUpdate = true;
  }

  private removeSkyDome(): void {
    if (this.skyDome) {
      this.scene.remove(this.skyDome);
      this.skyDome.geometry.dispose();
      (this.skyDome.material as THREE.Material).dispose();
      this.skyDome = null;
    }
  }

  dispose(): void {
    this.removeSkyDome();
    this.sky.dispose();
    if (this.sunHelper) {
      this.scene.remove(this.sunHelper);
      this.sunHelper.geometry.dispose();
      (this.sunHelper.material as THREE.Material).dispose();
      this.sunHelper = null;
    }
    this.scene.remove(this.ground, this.ambient, this.hemi, this.sun, this.sky.mesh);
    this.ground.geometry.dispose();
    (this.ground.material as THREE.Material).dispose();
    this.sun.dispose();
  }
}