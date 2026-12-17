import * as THREE from 'three';
import { WebGPURenderer, RenderPipeline, type Node } from 'three/webgpu';
import {
  pass,
  mrt,
  output,
  emissive,
  renderOutput,
  Fn,
  uv,
  uniform,
  float,
  vec4,
  mix,
  exp,
  max,
  clamp,
  length,
  cameraPosition,
  cameraProjectionMatrixInverse,
  getViewPosition,
  isBackgroundDepth,
} from 'three/tsl';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { fxaa } from 'three/examples/jsm/tsl/display/FXAANode.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  QUALITY_PRESETS,
  createDefaultCamera,
  type CameraSettings,
  type QualityLevel,
  type RenderStatsPayload,
  type SceneGlobalConfig,
  type TonemappingKind,
} from '@scene/shared';

export interface RenderEngineOptions {
  container: HTMLElement;
  quality?: QualityLevel;
  statsInterval?: number;
  /** 是否启用后处理管线（bloom/FXAA），默认 true。关闭后直接渲染场景到画布。 */
  postProcessing?: boolean;
}

function toneMappingOf(kind: TonemappingKind): THREE.ToneMapping {
  if (kind === 'Linear') return THREE.LinearToneMapping;
  if (kind === 'None') return THREE.NoToneMapping;
  return THREE.ACESFilmicToneMapping;
}

/** 渲染引擎：负责 WebGPU 渲染器、相机、控制器、后处理管线与逐帧渲染。 */
export class RenderEngine {
  renderer!: WebGPURenderer;
  renderPipeline!: RenderPipeline;
  scene!: THREE.Scene;
  camera!: THREE.PerspectiveCamera;
  controls!: OrbitControls;
  private scenePass!: ReturnType<typeof pass>;
  private beautyPassNode!: Node<'vec4'>;
  private bloomPassNode!: ReturnType<typeof bloom>;
  /** 后处理体积雾是否生效；开启时场景 Pass 必须关闭 MSAA（见 effectiveSamples）。 */
  private fogEnabled = false;
  private readonly fogUniforms = {
    color: uniform(new THREE.Vector3(0.78, 0.85, 0.91)),
    density: uniform(0.0016),
    height: uniform(0),
    falloff: uniform(0.02),
    start: uniform(0),
  };

  private readonly container: HTMLElement;
  private readonly statsInterval: number;
  private readonly timer = new THREE.Timer();
  private preRenderHooks: ((delta: number) => void)[] = [];
  private postRenderHooks: ((delta: number) => void)[] = [];
  private disposed = false;
  private frames = 0;
  private windowStart = 0;
  private statsSink: ((stats: RenderStatsPayload) => void) | null = null;
  private observer: ResizeObserver | null = null;
  private usePostProcessing = true;
  private antialias = true;

  constructor(options: RenderEngineOptions) {


    this.container = options.container;
    this.statsInterval = options.statsInterval ?? 500;
    this.usePostProcessing = options.postProcessing ? true : false;
    console.log('[core:engine] usePostProcessing:', this.usePostProcessing);


    this.init(options);



  }

  /** 初始化 WebGPU 渲染器并启动动画循环（由 renderer.setAnimationLoop 驱动）。 */
  async init(options: RenderEngineOptions): Promise<void> {
    if (this.disposed) return;
    const quality = options.quality ?? 'high';
    const preset = QUALITY_PRESETS[quality];
    this.antialias = preset.antialias;
    this.renderer = new WebGPURenderer({
      // 抗锯齿不在渲染器这一层开启：WebGPU 下 antialias 只作用于画布的默认帧缓冲，
      // 而画布上最终只有一个全屏 quad，没有几何边缘可抗。
      // 真正需要 MSAA 的是后处理管线内部的场景 Pass，见下方 pass(..., { samples })。
    });
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, preset.pixelRatio));
    this.renderer.setAnimationLoop(this.animate);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.5;
    // this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);


    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1b1e24');

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 5000);
    const defaultCamera = createDefaultCamera();
    this.camera.position.set(
      defaultCamera.position.x,
      defaultCamera.position.y,
      defaultCamera.position.z,
    );

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = 900;
    this.controls.target.set(0, 0, 0);

    // postprocessing
    this.renderPipeline = new RenderPipeline(this.renderer);
    this.renderPipeline.outputColorTransform = false;
    this.createScenePass();

    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(this.container);
    }
    window.addEventListener('resize', this.resize);


  }
  // 设置渲染统计接收器。
  setStatsSink(sink: ((stats: RenderStatsPayload) => void) | null): void {
    this.statsSink = sink;
  }

  /** 注册主渲染开始前的回调（用于跟随相机更新的背景穹顶等），返回解绑函数。 */
  addPreRenderHook(hook: (delta: number) => void): () => void {
    this.preRenderHooks.push(hook);
    return () => {
      this.preRenderHooks = this.preRenderHooks.filter((item) => item !== hook);
    };
  }

  /** 注册主渲染完成后的回调（用于覆盖层如方向指示器），返回解绑函数。 */
  addPostRenderHook(hook: (delta: number) => void): () => void {
    this.postRenderHooks.push(hook);
    return () => {
      this.postRenderHooks = this.postRenderHooks.filter((item) => item !== hook);
    };
  }

  /** 切换后处理管线；关闭时直接把场景渲染到画布（用于排查后处理导致的异常）。 */
  setPostProcessing(enabled: boolean): void {
    this.usePostProcessing = enabled;
  }

  /** 场景 Pass 的 MSAA 采样数：开启时使用 4x MSAA，关闭时为 0。 */
  private msaaSamples(enabled: boolean): number {
    return enabled ? 4 : 0;
  }

  /**
   * 场景 Pass 实际使用的采样数。
   *
   * WebGPU 的深度附件不支持 resolve，一旦场景 Pass 开启 MSAA，它的深度会被写进
   * 多重采样的临时附件，非多重采样的深度纹理读不到任何数据。后处理体积雾需要
   * 采样深度重建世界坐标，所以雾效开启时强制关闭 MSAA，抗锯齿交给管线末尾的 FXAA。
   */
  private effectiveSamples(): number {
    if (this.fogEnabled) return 0;
    return this.msaaSamples(this.antialias);
  }

  /**
   * 切换 MSAA。
   *
   * WebGPU 的采样数在纹理创建时就固定下来，无法就地改写。因此采样数一旦变化
   * （例如开关体积雾导致 MSAA 需要让位），就整体重建场景 Pass。
   */
  private applyAntialias(enabled: boolean): void {
    const changed = this.antialias !== enabled;
    this.antialias = enabled;
    if (!changed || !this.scenePass) return;
    if (this.effectiveSamples() !== this.scenePass.options.samples) this.createScenePass();
  }

  /** 创建（或重建）场景 Pass，并同步重建依赖它的 Bloom 与输出节点图。 */
  private createScenePass(): void {
    this.scenePass?.dispose();
    const scenePass = pass(this.scene, this.camera, { samples: this.effectiveSamples() });
    scenePass.setMRT(mrt({ output, emissive }));
    this.scenePass = scenePass;
    this.beautyPassNode = scenePass.getTextureNode();
    this.bloomPassNode = bloom(scenePass.getTextureNode('emissive'), 2);
    this.rebuildOutput();
  }

  /**
   * 应用后处理体积雾参数。
   *
   * 雾效在色调映射之前叠加到场景颜色上，因此颜色按线性空间写入 uniform；
   * 开关状态变化会重建输出节点图（关闭雾时不引入深度采样，避免多余开销）。
   */
  applyFog(settings: SceneGlobalConfig['scene']['fog'], resolvedColor?: THREE.Color): void {
    const color = resolvedColor ?? new THREE.Color(settings.color);
    this.fogUniforms.color.value.set(color.r, color.g, color.b);
    this.fogUniforms.density.value = Math.max(settings.density, 0);
    this.fogUniforms.height.value = settings.height;
    this.fogUniforms.falloff.value = Math.max(settings.falloff, 0);
    this.fogUniforms.start.value = Math.max(settings.start, 0);

    const enabled = settings.enabled && settings.density > 0;
    if (enabled === this.fogEnabled) return;
    this.fogEnabled = enabled;
    // 雾效需要读取场景 Pass 的深度，MSAA 下深度不可解析，故开关雾效时重建 Pass。
    this.createScenePass();
  }

  /** 按当前雾效开关重建输出节点图：场景颜色 → 雾 → Bloom → 色调映射 → FXAA。 */
  private rebuildOutput(): void {
    const beauty = this.fogEnabled ? this.createFogNode(this.beautyPassNode) : this.beautyPassNode;
    const outputPass = renderOutput(beauty.add(this.bloomPassNode));
    this.renderPipeline.outputNode = fxaa(outputPass);
    // RenderPipeline 只在构造时读取 outputNode，运行中改写后需要显式标记重建。
    this.renderPipeline.needsUpdate = true;
  }

  /**
   * 基于深度重建世界坐标的指数高度雾。
   *
   * 每个像素沿视线求出与几何体的交点，按「视线段中点高度」估算平均雾密度，
   * 对视线段做解析积分得到光学厚度 τ，再由 1 - e^(-τ) 得到雾浓度。
   * 天空（背景）像素不参与雾化，保持与场景雾一致的观感。
   */
  private createFogNode(colorNode: Node<'vec4'>): Node<'vec4'> {
    const depthNode = this.scenePass.getTextureNode('depth');
    const fog = this.fogUniforms;

    return Fn(() => {
      const screenUV = uv();
      const depth = depthNode.sample(screenUV).r.toVar();
      const viewPosition = getViewPosition(screenUV, depth, cameraProjectionMatrixInverse).toVar();

      // 相机看向 -Z：视线段中点的世界高度 = 相机高度 + 视空间 y 的一半。
      const distance = length(viewPosition).toVar();
      const travel = max(distance.sub(fog.start), 0.0).toVar();
      const sampleHeight = cameraPosition.y.add(viewPosition.y.mul(0.5)).toVar();
      const heightFactor = exp(fog.falloff.mul(sampleHeight.sub(fog.height)).negate());
      const opticalDepth = fog.density.mul(heightFactor).mul(travel);

      const amount = clamp(float(1.0).sub(exp(opticalDepth.negate())), 0.0, 1.0).toVar();
      const factor = isBackgroundDepth(depth).select(float(0.0), amount);
      return mix(colorNode, vec4(fog.color, 1.0), factor);
    })();
  }

  // 应用场景配置。
  applyConfig(config: SceneGlobalConfig, fogColor?: THREE.Color): void {
    const renderer = config.renderer;
    const preset = QUALITY_PRESETS[renderer.quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, preset.pixelRatio));
    this.renderer.toneMapping = toneMappingOf(renderer.tonemapping);
    this.renderer.toneMappingExposure = renderer.exposure;
    this.applyAntialias(renderer.antialias);
    this.applyFog(config.scene.fog, fogColor);

    this.camera.fov = config.camera.fov;
    this.camera.near = config.camera.near;
    this.camera.far = config.camera.far;
    this.camera.updateProjectionMatrix();

    const controls = config.controls;
    this.controls.enableDamping = controls.enableDamping;
    this.controls.dampingFactor = controls.dampingFactor;
    this.controls.minDistance = controls.minDistance;
    this.controls.maxDistance = controls.maxDistance;
    this.controls.maxPolarAngle = controls.maxPolarAngle;
    this.controls.zoomSpeed = controls.zoomSpeed;
    this.controls.rotateSpeed = controls.rotateSpeed;
    this.controls.panSpeed = controls.panSpeed;
    this.controls.autoRotate = controls.autoRotate;
    this.controls.autoRotateSpeed = controls.autoRotateSpeed;
  }

  resize = (): void => {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  setCamera(position: CameraSettings['position'], target: CameraSettings['target'], fov?: number): void {
    this.camera.position.set(position.x, position.y, position.z);
    this.controls.target.set(target.x, target.y, target.z);
    if (fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.controls.update();
  }

  getCameraState(): CameraSettings {
    const position = this.camera.position;
    const target = this.controls.target;
    return {
      position: { x: position.x, y: position.y, z: position.z },
      target: { x: target.x, y: target.y, z: target.z },
      fov: this.camera.fov,
      near: this.camera.near,
      far: this.camera.far,
    };
  }

  zoom(delta: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const length = offset.length();
    const next = THREE.MathUtils.clamp(
      length * (1 + delta),
      this.controls.minDistance,
      this.controls.maxDistance,
    );
    offset.setLength(next);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
  }

  /** 逐帧渲染回调（由 renderer.setAnimationLoop 每帧调用）。 */
  private animate = (): void => {
    if (this.disposed) return;
    this.timer.update();
    const delta = this.timer.getDelta();
    this.controls.update();
    this.preRenderHooks.forEach((hook) => hook(delta));
    try {
      if (this.usePostProcessing) {
        this.renderPipeline.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    } catch (err) {
      console.error('[engine:diag] render failed:', err);
      return;
    }
    this.postRenderHooks.forEach((hook) => hook(delta));
    this.frames += 1;
    const now = performance.now();
    if (now - this.windowStart < this.statsInterval) return;
    if (this.statsSink) {
      const info = this.renderer.info;
      this.statsSink({
        fps: Math.round((this.frames * 1000) / (now - this.windowStart)),
        drawCalls: info.render.drawCalls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
      });
    }
    this.frames = 0;
    this.windowStart = now;
  };

  async dispose(): Promise<void> {
    this.disposed = true;
    this.preRenderHooks = [];
    this.postRenderHooks = [];
    window.removeEventListener('resize', this.resize);
    this.observer?.disconnect();
    this.observer = null;
    await this.renderer.setAnimationLoop(null);
    this.controls.dispose();
    this.renderPipeline.dispose();
    this.scenePass?.dispose();
    this.timer.dispose();
    await this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}