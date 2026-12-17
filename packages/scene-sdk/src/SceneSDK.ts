import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import {
  TERRAIN_NODE_ID,
  deepCloneJson,
  createDefaultCamera,
  createDefaultTerrainState,
  roadNetworkOf,
  roadProfileOf,
  roadSegmentPoints,
  roadStyleOfModelType,
  type AssetSummary,
  type CameraSettings,
  type EditorToolId,
  type PlotDrawMode,
  type QualityLevel,
  type RoadEdgeStyle,
  type SceneEventMap,
  type SceneEventName,
  type SceneGlobalConfig,
  type SceneJSON,
  type SceneMaterial,
  type SceneModel,
  type TerrainBrushSettings,
  type TerrainState,
  type TerrainStroke,
  type Transform,
} from '@scene/shared';
import { AssetResolver, type AssetResolverOptions } from './core/assets';
import { EventHub } from './core/events';
import { MaterialLibrary } from './core/materials';
import { RenderEngine } from './core/engine';
import { SceneEnvironment } from './components/environment';
import { TerrainComponent } from './components/terrain';
import { ViewerHelper } from './components/viewerHelper';
import {
  applyTransform,
  buildModelObject,
  computeBounds,
  disposeModelObject,
} from './components/objectBuilder';
import { animateFlowTextures } from './components/utils/plotting';
import {
  buildEdgeGeometry,
  buildPathSamples,
  pathFrames,
} from './components/road/roadGeometry';
import { animateGrass } from './components/vegetation/grassKit';
import type { Label } from './library/Label';

export type SceneSDKMode = 'editor' | 'preview';

/** 标绘绘制类型：围栏/管道为点线绘制，流光路引与道路/人行道为路径绘制。 */
export type PlotDrawKind = 'fence' | 'pipe' | 'flowLine' | 'road' | 'sidewalk';

export interface PlotDrawResult {
  type: PlotDrawKind;
  points: { x: number; z: number }[];
}

/** 一次绘制成型的独立路段：附带该段的插值模式与路宽。 */
export interface PlotDrawSegment extends PlotDrawResult {
  mode: PlotDrawMode;
  width: number;
  /** 起点焊接外延量（米）：0 表示该段起点是自由端，未与既有路段相接。 */
  jointStart: number;
  /** 终点焊接外延量（米）：0 表示该段终点是自由端，未与既有路段相接。 */
  jointEnd: number;
}

/** 场景树中可被选中的环境节点。 */
export type EnvironmentNodeId = 'ground' | 'sun' | 'ambient';

export interface SceneSDKOptions {
  container: HTMLElement;
  mode?: SceneSDKMode;
  quality?: QualityLevel;
  assets?: AssetResolverOptions;
  assetIndex?: AssetSummary[];
  autoStart?: boolean;
  /** 是否启用后处理管线（bloom/FXAA），默认开启，与官方 webgpu_water 示例一致。 */
  postProcessing?: boolean;
}

export interface UpdateConfigOptions {
  camera?: boolean;
}

export interface FocusOptions {
  id?: string | null;
  padding?: number;
}

const OUTLINE_COLOR = 0x4dabf7;
/** 吸附高亮色：与选中描边区分，用于提示「已贴到既有节点」。 */
const SNAP_COLOR = 0xffd43b;
/** 道路节点吸附半径（米）：鼠标进入该范围时落点被拉到既有端点。 */
const PLOT_SNAP_RADIUS = 2;

/** 相机状态变化事件的广播间隔（毫秒）：轨道控制器拖拽时逐帧都会变化，需要限频。 */
const CAMERA_EMIT_INTERVAL = 80;
/** 判定相机状态是否变化的容差（米/度），低于该值视为未变化。 */
const CAMERA_EPSILON = 1e-3;

const roundCameraValue = (value: number) => Math.round(value * 1000) / 1000;

function cameraEquals(a: CameraSettings, b: CameraSettings): boolean {
  return (
    Math.abs(a.position.x - b.position.x) < CAMERA_EPSILON &&
    Math.abs(a.position.y - b.position.y) < CAMERA_EPSILON &&
    Math.abs(a.position.z - b.position.z) < CAMERA_EPSILON &&
    Math.abs(a.target.x - b.target.x) < CAMERA_EPSILON &&
    Math.abs(a.target.y - b.target.y) < CAMERA_EPSILON &&
    Math.abs(a.target.z - b.target.z) < CAMERA_EPSILON &&
    Math.abs(a.fov - b.fov) < CAMERA_EPSILON &&
    Math.abs(a.near - b.near) < CAMERA_EPSILON &&
    Math.abs(a.far - b.far) < CAMERA_EPSILON
  );
}

function readTransform(object: THREE.Object3D): Transform {
  const round = (value: number) => Math.round(value * 10000) / 10000;
  return {
    position: {
      x: round(object.position.x),
      y: round(object.position.y),
      z: round(object.position.z),
    },
    rotation: {
      x: round(THREE.MathUtils.radToDeg(object.rotation.x)),
      y: round(THREE.MathUtils.radToDeg(object.rotation.y)),
      z: round(THREE.MathUtils.radToDeg(object.rotation.z)),
    },
    scale: {
      x: round(object.scale.x),
      y: round(object.scale.y),
      z: round(object.scale.z),
    },
  };
}

export class SceneSDK {
  readonly events = new EventHub();
  readonly engine: RenderEngine;
  readonly materials = new MaterialLibrary();
  readonly environment: SceneEnvironment;
  readonly assets: AssetResolver;

  private readonly mode: SceneSDKMode;
  private readonly container: HTMLElement;
  private assetIndex?: AssetSummary[];
  private readonly root = new THREE.Group();
  private readonly labelRoot = new THREE.Group();
  private readonly objects = new Map<string, THREE.Object3D>();
  private readonly labels = new Map<string, CSS2DObject>();
  private css2d: CSS2DRenderer | null = null;
  private labelObserver: ResizeObserver | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly groundPoint = new THREE.Vector3();
  private json!: SceneJSON;
  private selection: string | null = null;
  private tool: EditorToolId = 'select';
  private transformControls: TransformControls | null = null;
  private outline: THREE.BoxHelper | null = null;
  private viewHelper: ViewerHelper | null = null;
  private dragBefore: Transform | null = null;
  private transformDragging = false;
  private environmentSelection: EnvironmentNodeId | null = null;
  private plotDrawKind: PlotDrawKind | null = null;
  /** 当前进行中路段的起点；每段独立成型，成型后移动到新的落点。 */
  private plotDrawAnchor: { x: number; z: number } | null = null;
  /** 当前起点的焊接外延量（米）：起点与既有路段节点重合时大于 0。 */
  private plotDrawAnchorJoint = 0;
  /** 最近一次落点的焊接半径（米）：落点吸附到既有节点时为该节点半宽。 */
  private plotDrawPendingJoint = 0;
  /** 悬停落点的焊接半径（米）：悬停吸附到既有节点时为该节点半宽。 */
  private plotDrawHoverJoint = 0;
  /** 当前路段的中间落点：曲线段的第一个中间点即控制点。 */
  private plotDrawPending: { x: number; z: number }[] = [];
  /** 绘制路径的插值模式：直线折线 / 样条曲线（道路、人行道使用）。 */
  private plotDrawMode: PlotDrawMode = 'curve';
  /** 绘制预览条带宽度（米），与当前绘制工具的路宽保持一致。 */
  private plotDrawWidth = 8;
  /** 当前绘制预览的边线样式：公路与人行道共用同一套路网，只有剖面不同。 */
  private plotDrawStyle: RoadEdgeStyle = 'ROAD_2LANE';
  /** 鼠标悬停点：用于绘制中的橡皮筋预览。 */
  private plotDrawHover: { x: number; z: number } | null = null;
  /** 鼠标当前吸附到的既有路网节点 / 路段，用于绘制吸附提示环。 */
  private plotDrawSnap: { x: number; z: number } | null = null;
  /** 起笔点是否吸附在既有路网节点上：继续绘制时持续给出吸附提示。 */
  private plotDrawAnchorSnap: { x: number; z: number } | null = null;
  private plotDrawPreview: THREE.Object3D | null = null;
  /** 地形刷子参数，编辑器面板直接改写该对象。 */
  readonly terrainBrush: TerrainBrushSettings = { mode: 'raise', radius: 24, strength: 0.5 };
  readonly terrain: TerrainComponent;
  private terrainState: TerrainState;
  private terrainPainting = false;
  private terrainLastPoint: THREE.Vector3 | null = null;
  private terrainFlattenTarget = 0;
  /** 上一次广播出去的相机状态，用于识别视口内的相机变化。 */
  private lastEmittedCamera: CameraSettings | null = null;
  private lastCameraEmitAt = 0;
  private disposed = false;

  constructor(options: SceneSDKOptions) {
    this.mode = options.mode ?? 'preview';
    this.container = options.container;
    this.assetIndex = options.assetIndex;
    this.assets = new AssetResolver(options.assets);
    console.log(options,'[scene-sdk:diag] created');
    this.engine = new RenderEngine({
      container: options.container,
      quality: options.quality,
      // 后处理管线（MRT + bloom + FXAA）与官方 webgpu_water 示例保持一致，默认开启。
      postProcessing: true,
    });
    this.environment = new SceneEnvironment(this.engine.scene, {
      sky: true,
      sun: true,
    });
    this.engine.scene.add(this.root);
    this.engine.scene.add(this.labelRoot);

    this.terrainState = createDefaultTerrainState();
    this.terrain = new TerrainComponent(this.engine.scene, this.terrainState);

    this.setupCSS2DRenderer();

    this.engine.setStatsSink((stats) => this.events.emit('render:stats', stats));
    this.engine.addPreRenderHook(() =>
      this.environment.followCamera(this.engine.camera, this.engine.controls.target),
    );
    // 视口内旋转/平移/缩放相机后，把新状态广播出去，供属性面板实时显示。
    this.engine.addPreRenderHook(() => this.syncCameraEvent());
    // // 后处理管线（MRT + bloom + FXAA）与官方 webgpu_water 示例保持一致，默认开启。
    this.engine.addPostRenderHook(this.animatePlotTextures);
    // // 动画草地。
    this.engine.addPostRenderHook(this.animateGrass);
    // // 渲染标签。
    this.engine.addPostRenderHook(this.renderLabels);

    if (this.mode === 'editor') {
      this.transformControls = new TransformControls(
        this.engine.camera,
        this.engine.renderer.domElement,
      );
      this.transformControls.setSize(0.9);
      this.transformControls.setSpace('world');
      // 启用变换控制。
      this.engine.scene.add(this.transformControls.getHelper());
      this.transformControls.addEventListener('dragging-changed', this.handleDragging);
      this.transformControls.addEventListener('objectChange', this.handleObjectChange);

      this.viewHelper = new ViewerHelper(
        this.engine.camera,
        this.engine.renderer,
        this.engine.renderer.domElement,
      );
      // 启用视图辅助器。
      this.engine.addPostRenderHook(this.renderViewHelper);
      this.engine.renderer.domElement.addEventListener('pointerdown', this.handleViewHelperPointer);
    }
  }

  get modeKind(): SceneSDKMode {
    return this.mode;
  }

  get currentJson(): SceneJSON {
    return this.json;
  }

  get selectionId(): string | null {
    return this.selection;
  }

  getObject(id: string): THREE.Object3D | undefined {
    return this.objects.get(id);
  }

  setAssetIndex(index: AssetSummary[]): void {
    this.assetIndex = index;
  }

  async loadScene(input: SceneJSON): Promise<void> {
    this.unloadScene();
    this.json = deepCloneJson(input);
    console.log('[scene-sdk:diag] loaded scene:', this.json);
    this.json.materials = this.json.materials.map((item) => this.normalizeMaterial(item));
    this.materials.setMaterials(this.json.materials);
    this.applyGlobalConfig(this.json.globalConfig, { camera: true });
    this.applyTerrainState(
      this.json.terrain ?? createDefaultTerrainState(this.json.globalConfig.scene.worldSize),
    );

    const models = this.json.models;
    const errors: { assetId: string; reason: string }[] = [];

    for (let index = 0; index < models.length; index += 1) {
      const model = models[index];
      this.events.emit('load:progress', {
        loaded: index,
        total: models.length,
        current: model.name,
      });
      await this.buildModel(model, errors);
    }

    this.events.emit('load:progress', {
      loaded: models.length,
      total: models.length,
      current: '',
    });
    // this.refreshGroundVisibility();
    this.events.emit('load:done', {
      ok: errors.length === 0,
      models: models.length,
      materials: this.json.materials.length,
      errors,
    });
  }

  unloadScene(): void {
    this.detachSelectionHelpers();
    this.cancelPlotDraw();
    this.objects.forEach((object) => {
      this.root.remove(object);
      disposeModelObject(object);
    });
    this.objects.clear();
    this.clearLabels();
    this.materials.setMaterials([]);
    this.selection = null;
    this.cancelTerrainPaint();
    this.terrain.clear();
    this.environment.setGroundVisible(true);
  }

  async addModel(model: SceneModel, material?: SceneMaterial): Promise<void> {
    if (material) this.materials.upsert(material);
    this.json.models = [...this.json.models.filter((item) => item.id !== model.id), model];
    if (material) {
      this.json.materials = [
        ...this.json.materials.filter((item) => item.id !== material.id),
        material,
      ];
    }
    const errors: { assetId: string; reason: string }[] = [];
    await this.buildModel(model, errors);
    // this.refreshGroundVisibility();
    this.events.emit('model:added', { model });
  }

  removeModel(id: string): void {
    const object = this.objects.get(id);
    if (object) {
      this.root.remove(object);
      disposeModelObject(object);
      this.objects.delete(id);
    }
    this.json.models = this.json.models.filter((model) => model.id !== id);
    if (this.selection === id) this.select(null);
    // this.refreshGroundVisibility();
    this.events.emit('model:removed', { id });
  }

  updateModel(id: string, patch: Partial<Omit<SceneModel, 'id'>>, rebuild = false): void {
    const model = this.json.models.find((item) => item.id === id);
    if (!model) return;
    const next: SceneModel = {
      ...model,
      ...patch,
      transform: patch.transform ? { ...patch.transform } : model.transform,
      params: patch.params ? { ...patch.params } : model.params,
    };
    this.json.models = this.json.models.map((item) => (item.id === id ? next : item));

    const structural =
      rebuild ||
      'type' in patch ||
      'params' in patch ||
      'points' in patch ||
      'assetId' in patch ||
      'materialId' in patch ||
      'props' in patch;

    if (structural) {
      void this.rebuildModel(next);
    } else {
      const object = this.objects.get(id);
      if (object) {
        applyTransform(object, next);
        this.outline?.update();
      }
      if (this.selection === id) this.attachSelectionHelpers();
    }
    // this.refreshGroundVisibility();
    this.events.emit('model:updated', { id, model: next });
  }

  private applyMaterialToModels(id: string): void {
    const three = this.materials.getThreeMaterial(id);
    if (!three) return;
    this.json.models.forEach((model) => {
      if (model.materialId !== id) return;
      const object = this.objects.get(model.id);
      if (!object) return;
      object.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) mesh.material = three;
      });
    });
  }

  addMaterial(material: SceneMaterial): void {
    const next = this.normalizeMaterial(material);
    this.materials.upsert(next);
    this.json.materials = [
      ...this.json.materials.filter((item) => item.id !== next.id),
      next,
    ];
    this.applyMaterialToModels(next.id);
    this.events.emit('material:added', { material: next });
  }

  removeMaterial(id: string): void {
    this.materials.remove(id);
    this.json.materials = this.json.materials.filter((item) => item.id !== id);
    this.events.emit('material:removed', { id });
  }

  updateMaterial(id: string, patch: Partial<Omit<SceneMaterial, 'id'>>): void {
    const material = this.materials.get(id);
    if (!material) return;
    const next = this.normalizeMaterial({ ...material, ...patch } as SceneMaterial);
    this.materials.upsert(next);
    this.json.materials = this.json.materials.map((item) => (item.id === id ? next : item));
    this.applyMaterialToModels(id);
    this.events.emit('material:updated', { id, material: next });
  }

  assignMaterial(modelId: string, materialId: string | null): void {
    this.updateModel(modelId, { materialId }, true);
  }

  applyGlobalConfig(config: SceneGlobalConfig, options: UpdateConfigOptions = {}): void {
    if (this.json) this.json.globalConfig = deepCloneJson(config);
    this.environment.apply(config);
    // 应用全局配置；雾色由环境解析，以便与天空/环境光同步昼夜过渡。
    this.engine.applyConfig(config, this.environment.resolveFogColor(config.scene.fog.color));
    this.setViewHelperVisible(config.scene.axesHelper !== false);
    // this.refreshGroundVisibility();
    if (options.camera) {
      // 应用相机配置。
      this.engine.setCamera(config.camera.position, config.camera.target, config.camera.fov);
    }
    this.events.emit('config:updated', { config });
  }

  setCamera(camera: CameraSettings): void {
    // 应用相机配置。
    this.engine.setCamera(camera.position, camera.target, camera.fov);
  }

  getCamera(): CameraSettings {
    // 获取相机状态。
    return this.engine.getCameraState();
  }

  /**
   * 把相机当前状态广播给上层，让属性面板跟随视口操作实时更新。
   *
   * 轨道控制器拖拽时相机逐帧变化，这里做两件事：先比较状态是否真的变了，
   * 再按 CAMERA_EMIT_INTERVAL 限频，避免每帧都触发 Vue 的响应式更新。
   * 未变化时直接返回，所以静止时不会产生任何事件。
   */
  private syncCameraEvent(): void {
    const state = this.engine.getCameraState();
    if (this.lastEmittedCamera && cameraEquals(this.lastEmittedCamera, state)) return;
    const now = performance.now();
    if (now - this.lastCameraEmitAt < CAMERA_EMIT_INTERVAL) return;
    this.lastCameraEmitAt = now;
    const rounded: CameraSettings = {
      position: {
        x: roundCameraValue(state.position.x),
        y: roundCameraValue(state.position.y),
        z: roundCameraValue(state.position.z),
      },
      target: {
        x: roundCameraValue(state.target.x),
        y: roundCameraValue(state.target.y),
        z: roundCameraValue(state.target.z),
      },
      fov: roundCameraValue(state.fov),
      near: state.near,
      far: state.far,
    };
    this.lastEmittedCamera = rounded;
    this.events.emit('camera:changed', rounded);
  }

  select(id: string | null): void {
    if (this.mode !== 'editor') return;
    const next = id && this.objects.has(id) ? id : null;
    if (next === this.selection) {
      this.attachSelectionHelpers();
      return;
    }
    this.selection = next;
    if (next) this.selectEnvironment(null);
    this.attachSelectionHelpers();
    this.events.emit('selection:changed', { id: next });
  }

  setViewHelperVisible(visible: boolean): void {
    this.viewHelper?.setVisible(visible);
  }

  /** 选中场景树中的环境节点（地形/太阳光/环境光）。 */
  selectEnvironment(node: EnvironmentNodeId | null): void {
    this.environmentSelection = node;
    this.environment.setSunHelperVisible(node === 'sun');
  }

  setTool(tool: EditorToolId): void {
    this.tool = tool;
    this.terrain.updateCursor(null, this.terrainBrush.radius);
    this.applyPointerMode();
    if (!this.transformControls) return;
    if (tool === 'select' || tool === 'terrain') {
      this.transformControls.detach();
    } else {
      this.transformControls.setMode(tool);
      this.attachSelectionHelpers();
    }
  }

  /** 地形工具下左键让位给刷子绘制，右键平移与滚轮缩放保持相机操作。 */
  private applyPointerMode(): void {
    const painting = this.tool === 'terrain';
    this.engine.renderer.domElement.style.cursor = painting ? 'crosshair' : '';
    this.engine.controls.mouseButtons.LEFT = painting ? null : THREE.MOUSE.ROTATE;
  }

  focus(options: FocusOptions = {}): void {
    const targetId = options.id === undefined ? this.selection : options.id;
    // 地形节点不是模型对象，选中它时直接框住整块地形。
    const objects: THREE.Object3D[] =
      targetId === TERRAIN_NODE_ID
        ? [this.terrain.root]
        : targetId
          ? [this.objects.get(targetId)].filter((item): item is THREE.Object3D => Boolean(item))
          : [...this.objects.values()];
    if (objects.length === 0) {
      const fallback = createDefaultCamera();
      this.engine.setCamera(fallback.position, fallback.target, this.engine.camera.fov);
      return;
    }

    const box = computeBounds(objects);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(1.5, size.length() * 0.5);
    const padding = options.padding ?? 1.8;
    const direction = this.engine.camera.position
      .clone()
      .sub(this.engine.controls.target)
      .normalize();
    if (direction.lengthSq() === 0) direction.set(1, 0.8, 1).normalize();
    const distance = Math.max(2, radius * padding);
    const position = center.clone().add(direction.multiplyScalar(distance));
    this.engine.setCamera(
      { x: position.x, y: position.y, z: position.z },
      { x: center.x, y: center.y, z: center.z },
      this.engine.camera.fov,
    );
  }

  zoom(delta: number): void {
    this.engine.zoom(delta);
  }

  pick(clientX: number, clientY: number): string | null {
    if (this.mode !== 'editor') return null;
    const rect = this.engine.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.engine.camera);
    const hits = this.raycaster.intersectObjects([...this.objects.values()], true);
    const hit = hits[0];
    if (!hit) return null;
    let target: THREE.Object3D | null = hit.object;
    while (target && !target.userData.modelId) target = target.parent;
    const id = target?.userData.modelId as string | undefined;
    if (!id) return null;
    const model = this.json.models.find((item) => item.id === id);
    if (model?.locked) return null;
    return id;
  }

  screenToGround(clientX: number, clientY: number): { x: number; y: number; z: number } | null {
    const rect = this.engine.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.engine.camera);
    // 开启地形后，落点跟随起伏地表，保证拖入的模型与标签贴合地面。
    if (this.terrain.enabled) {
      const terrainHit = this.terrain.raycast(this.raycaster.ray);
      if (terrainHit) return { x: terrainHit.x, y: terrainHit.y, z: terrainHit.z };
    }
    const groundHit = this.raycaster.intersectObject(this.environment.ground, false)[0]?.point;
    const point =
      groundHit ??
      this.raycaster.ray.intersectPlane(this.groundPlane, this.groundPoint);
    if (!point) return null;
    return { x: point.x, y: 0, z: point.z };
  }

  getJSON(): SceneJSON {
    if (!this.json) throw new Error('场景尚未加载');
    const json = deepCloneJson(this.json);
    json.globalConfig.camera = this.engine.getCameraState();
    return json;
  }

  get terrainEnabled(): boolean {
    return this.terrain.enabled;
  }

  get terrainPaintingActive(): boolean {
    return this.terrainPainting;
  }

  /** 取当前地形状态（含笔触列表），用于撤销重做与序列化。 */
  getTerrainState(): TerrainState {
    return {
      ...this.terrainState,
      strokes: this.terrainState.strokes.map((stroke) => ({ ...stroke })),
    };
  }

  /** 应用完整地形状态：参数变化时重建地形，笔触按序回放。 */
  applyTerrainState(state: TerrainState): void {
    const wasEnabled = this.terrain.enabled;
    this.terrainState = {
      ...state,
      strokes: (state.strokes ?? []).map((stroke) => ({ ...stroke })),
    };
    this.terrain.apply(this.terrainState);
    // 有地形时隐藏无限地面，避免与起伏地表穿插。
    this.environment.setGroundVisible(!this.terrainState.enabled);
    this.terrain.updateCursor(null, this.terrainBrush.radius);
    // 首次开启地形时把相机抬到地表之上，避免默认视角埋在丘陵里。
    if (this.terrainState.enabled && !wasEnabled) this.liftCameraAboveTerrain();
    if (this.json) this.json.terrain = this.getTerrainState();
  }

  private liftCameraAboveTerrain(): void {
    const margin = 3;
    const camera = this.engine.camera.position;
    const target = this.engine.controls.target;
    // 只在真正被地表埋住时才抬升：平地地形的高度为 0，不应改变默认取景。
    const cameraLift =
      this.terrain.sampleHeight(camera.x, camera.z) > camera.y
        ? this.terrain.sampleHeight(camera.x, camera.z) + margin - camera.y
        : 0;
    const targetLift =
      this.terrain.sampleHeight(target.x, target.z) > target.y
        ? this.terrain.sampleHeight(target.x, target.z) + margin - target.y
        : 0;
    const lift = Math.max(cameraLift, targetLift);
    if (lift <= 0) return;
    this.engine.setCamera(
      { x: camera.x, y: camera.y + lift, z: camera.z },
      { x: target.x, y: target.y + lift, z: target.z },
      this.engine.camera.fov,
    );
  }

  /** 屏幕坐标拾取地表点（优先命中真实地形，其次无限地面）。 */
  screenToTerrain(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.engine.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.engine.camera);
    if (this.terrain.enabled) {
      // 地形已开启时只认真实地表，避免射线落在地形范围外时产生一个悬空的笔触点。
      return this.terrain.raycast(this.raycaster.ray);
    }
    const plane = this.raycaster.ray.intersectPlane(this.groundPlane, this.groundPoint);
    return plane ? plane.clone() : null;
  }

  /** 刷新刷子光标圆环。 */
  updateTerrainCursor(clientX: number, clientY: number): void {
    if (this.tool !== 'terrain' || !this.terrain.enabled) {
      this.terrain.updateCursor(null, this.terrainBrush.radius);
      return;
    }
    const point = this.screenToTerrain(clientX, clientY);
    this.terrain.updateCursor(point, this.terrainBrush.radius);
  }

  /** 落笔开始：压平模式以按下点高度作为目标高度。 */
  beginTerrainPaint(clientX: number, clientY: number): boolean {
    if (this.tool !== 'terrain' || !this.terrain.enabled) return false;
    const point = this.screenToTerrain(clientX, clientY);
    if (!point) return false;
    this.terrainPainting = true;
    this.terrainFlattenTarget = point.y;
    this.terrainLastPoint = point.clone();
    this.stampTerrain(point);
    this.terrain.updateCursor(point, this.terrainBrush.radius);
    return true;
  }

  /** 拖动落笔：按固定间距把指针轨迹拆成离散笔触点，保证回放结果稳定。 */
  continueTerrainPaint(clientX: number, clientY: number): boolean {
    if (!this.terrainPainting) return false;
    const point = this.screenToTerrain(clientX, clientY);
    const last = this.terrainLastPoint;
    if (!point || !last) return false;
    const radius = this.terrainBrush.radius;
    const spacing = Math.max(radius * 0.25, 0.5);
    const dx = point.x - last.x;
    const dz = point.z - last.z;
    const distance = Math.hypot(dx, dz);
    if (distance < spacing) {
      this.terrain.updateCursor(point, radius);
      return false;
    }
    const steps = Math.min(8, Math.max(1, Math.round(distance / spacing)));
    for (let step = 1; step <= steps; step += 1) {
      const ratio = step / steps;
      this.stampTerrain({ x: last.x + dx * ratio, z: last.z + dz * ratio });
    }
    this.terrainLastPoint = new THREE.Vector3(point.x, point.y, point.z);
    this.terrain.updateCursor(point, radius);
    return true;
  }

  /** 落笔结束：返回本次笔触后的地形状态，供编辑器写入历史。 */
  endTerrainPaint(): TerrainState | null {
    if (!this.terrainPainting) return null;
    this.terrainPainting = false;
    this.terrainLastPoint = null;
    const state = this.getTerrainState();
    if (this.json) this.json.terrain = state;
    return state;
  }

  cancelTerrainPaint(): void {
    this.terrainPainting = false;
    this.terrainLastPoint = null;
  }

  private stampTerrain(point: { x: number; z: number }): void {
    const brush = this.terrainBrush;
    const stroke: TerrainStroke = {
      mode: brush.mode,
      x: point.x,
      z: point.z,
      radius: brush.radius,
      strength: brush.strength,
      ...(brush.mode === 'flatten' ? { target: this.terrainFlattenTarget } : {}),
    };
    this.terrainState.strokes = [...this.terrainState.strokes, stroke];
    this.terrain.paint(stroke);
  }

  on<K extends SceneEventName>(name: K, handler: (payload: SceneEventMap[K]) => void): () => void {
    return this.events.on(name, handler);
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelPlotDraw();
    this.unloadScene();
    this.clearLabels();
    this.labelObserver?.disconnect();
    this.labelObserver = null;
    if (this.css2d) {
      this.css2d.domElement.remove();
      this.css2d = null;
    }
    if (this.transformControls) {
      this.disposeTransformControls();
    }
    if (this.viewHelper) {
      this.engine.renderer.domElement.removeEventListener(
        'pointerdown',
        this.handleViewHelperPointer,
      );
      this.viewHelper.dispose();
      this.viewHelper = null;
    }
    this.environment.dispose();
    this.terrain.dispose();
    this.materials.dispose();
    await this.engine.dispose();
  }

  /**
   * 安全释放变换控制器。
   *
   * three 0.169 的 `TransformControls.dispose()` 内部调用 `this.traverse()`，
   * 但该类继承自 `Controls`（EventDispatcher）而非 `Object3D`，会抛出
   * `this.traverse is not a function`。因此这里手动完成等价的释放流程：
   * 解绑事件、断开 DOM 监听、移除辅助对象并释放其几何与材质。
   */
  private disposeTransformControls(): void {
    const controls = this.transformControls;
    if (!controls) return;
    controls.removeEventListener('dragging-changed', this.handleDragging);
    controls.removeEventListener('objectChange', this.handleObjectChange);
    controls.detach();
    controls.disconnect();
    const helper = controls.getHelper();
    this.engine.scene.remove(helper);
    helper.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry?.dispose();
        const material = mesh.material;
        if (Array.isArray(material)) material.forEach((item) => item.dispose());
        else material?.dispose();
      }
    });
    this.transformControls = null;
  }

  private async buildModel(
    model: SceneModel,
    errors: { assetId: string; reason: string }[],
  ): Promise<void> {
    const outcome = await buildModelObject(model, {
      materials: this.materials,
      assetIndex: this.assetIndex,
      sampleHeight: (x, z) => this.terrainHeightAt(x, z),
    });
    const object = outcome.object;
    object.userData.modelId = model.id;
    this.root.add(object);
    this.objects.set(model.id, object);
    if (outcome.error) {
      errors.push({ assetId: model.assetId ?? model.id, reason: outcome.error });
      this.events.emit('load:error', { assetId: model.assetId ?? model.id, reason: outcome.error });
    }
    if (this.selection === model.id) this.attachSelectionHelpers();
  }

  // private refreshGroundVisibility(): void {
  //   if (!this.json) return;
  //   const worldSize = this.json.globalConfig.scene.worldSize || 200;
  //   const threshold = (worldSize * 0.5) ** 2;
  //   const covered = this.json.models.some((model) => {
  //     if (model.type !== 'plane') return false;
  //     const width = Number(model.params?.width ?? 0);
  //     const depth = Number(model.params?.depth ?? 0);
  //     return width * depth >= threshold;
  //   });
  //   this.environment.setGroundVisible(!covered);
  // }

  private normalizeMaterial(material: SceneMaterial): SceneMaterial {
    const maps = material.maps ?? {};
    const normalized: Record<string, string> = {};
    Object.entries(maps).forEach(([slot, value]) => {
      if (!value) return;
      if (value.startsWith('asset://')) {
        normalized[slot] = value;
        return;
      }
      const asset = this.assetIndex?.find((item) => item.id === value || item.uri === value);
      normalized[slot] = asset?.uri ?? value;
    });
    return { ...material, maps: normalized as SceneMaterial['maps'] };
  }

  private async rebuildModel(model: SceneModel): Promise<void> {
    const previous = this.objects.get(model.id);
    if (previous) {
      this.root.remove(previous);
      disposeModelObject(previous);
      this.objects.delete(model.id);
    }
    const errors: { assetId: string; reason: string }[] = [];
    await this.buildModel(model, errors);
    this.attachSelectionHelpers();
  }

  private attachSelectionHelpers(): void {
    if (this.mode !== 'editor') return;
    const object = this.selection ? this.objects.get(this.selection) : undefined;
    const model = this.selection
      ? this.json?.models.find((item) => item.id === this.selection)
      : undefined;

    if (!object || !model) {
      this.detachSelectionHelpers();
      return;
    }

    if (!this.outline) {
      this.outline = new THREE.BoxHelper(object, OUTLINE_COLOR);
      this.outline.material.depthTest = false;
      this.outline.material.transparent = true;
      this.engine.scene.add(this.outline);
    } else {
      this.outline.setFromObject(object);
    }
    this.outline.visible = true;

    const controls = this.transformControls;
    if (!controls) return;
    const editable = this.tool !== 'select' && !model.locked;
    if (editable) {
      controls.attach(object);
    } else {
      controls.detach();
    }
  }

  private detachSelectionHelpers(): void {
    this.transformControls?.detach();
    if (this.outline) {
      this.engine.scene.remove(this.outline);
      this.outline.geometry.dispose();
      (this.outline.material as THREE.Material).dispose();
      this.outline = null;
    }
  }

  private animatePlotTextures = (delta: number): void => {
    animateFlowTextures(this.root, delta);
  };

  private animateGrass = (delta: number): void => {
    animateGrass(this.root, delta);
  };

  private setupCSS2DRenderer(): void {
    const renderer = new CSS2DRenderer();
    renderer.setSize(this.container.clientWidth || 1, this.container.clientHeight || 1);
    const element = renderer.domElement;
    element.style.position = 'absolute';
    element.style.top = '0';
    element.style.left = '0';
    element.style.pointerEvents = 'none';
    this.container.appendChild(element);
    this.css2d = renderer;

    if (typeof ResizeObserver !== 'undefined') {
      this.labelObserver = new ResizeObserver(this.resizeLabels);
      this.labelObserver.observe(this.container);
    }
  }

  private renderLabels = (): void => {
    if (this.css2d && this.labels.size > 0) {
      this.css2d.render(this.engine.scene, this.engine.camera);
    }
  };

  private resizeLabels = (): void => {
    if (this.css2d) {
      this.css2d.setSize(this.container.clientWidth || 1, this.container.clientHeight || 1);
    }
  };

  /** 在场景锚点处放置一个标签（CSS2D 覆盖层）。 */
  addLabel(label: Label): void {
    this.removeLabel(label.id);
    const object = label.createCSS2DObject();
    this.labelRoot.add(object);
    this.labels.set(label.id, object);
  }

  /** 移除指定标签。 */
  removeLabel(id: string): void {
    const object = this.labels.get(id);
    if (!object) return;
    this.labelRoot.remove(object);
    object.element.remove();
    this.labels.delete(id);
  }

  /** 清空所有标签。 */
  clearLabels(): void {
    [...this.labels.keys()].forEach((id) => this.removeLabel(id));
  }

  /** 是否处于标绘绘制状态。 */
  get isPlotDrawing(): boolean {
    return this.plotDrawKind !== null;
  }

  /** 当前标绘绘制类型（未绘制时为 null）。 */
  get plotDrawingKind(): PlotDrawKind | null {
    return this.plotDrawKind;
  }

  /** 当前「进行中路段」已落点的数量（含起点）。 */
  get plotDrawPointCount(): number {
    return (this.plotDrawAnchor ? 1 : 0) + this.plotDrawPending.length;
  }

  /**
   * 开始一次绘制。
   *
   * kind 决定生成的模型类型；options 用于道路 / 人行道这类
   * 需要路宽与插值模式的绘制类型。
   */
  beginPlotDraw(
    kind: PlotDrawKind,
    options: { mode?: PlotDrawMode; width?: number; style?: RoadEdgeStyle } = {},
  ): void {
    this.cancelPlotDraw();
    this.plotDrawKind = kind;
    this.plotDrawMode = options.mode ?? 'line';
    this.plotDrawStyle = options.style ?? roadStyleOfModelType(kind);
    if (typeof options.width === 'number') this.plotDrawWidth = Math.max(0.5, options.width);
  }

  /** 切换绘制边线样式：公路与人行道共用同一套路网，只有剖面（宽度 / 高度 / 材质）不同。 */
  setPlotDrawStyle(style: RoadEdgeStyle): void {
    if (this.plotDrawStyle === style) return;
    this.plotDrawStyle = style;
    this.refreshPlotDrawPreview();
  }

  /** 切换绘制插值模式：只影响后续路段，已成型路段保持原样。 */
  setPlotDrawMode(mode: PlotDrawMode): void {
    if (this.plotDrawMode === mode) return;
    this.plotDrawMode = mode;
    this.refreshPlotDrawPreview();
  }

  /** 设置绘制宽度（米），道路 / 人行道预览条带随之变化。 */
  setPlotDrawWidth(width: number): void {
    const next = Math.max(0.5, width);
    if (this.plotDrawWidth === next) return;
    this.plotDrawWidth = next;
    this.refreshPlotDrawPreview();
  }

  /**
   * 更新鼠标悬停点，绘制中实时预览「当前路段 → 鼠标」的橡皮筋路段，
   * 与城市天际线的道路绘制交互一致。
   */
  setPlotDrawHover(point: { x: number; z: number } | null): void {
    if (!this.plotDrawKind) return;
    if (!point) {
      this.plotDrawHover = null;
      this.plotDrawHoverJoint = 0;
      this.plotDrawSnap = null;
      this.refreshPlotDrawPreview();
      return;
    }
    // 鼠标接近既有道路节点时自动吸附，预览直接贴齐节点，便于形成路口
    const snap = this.snapPlotPoint(point);
    this.plotDrawHover = snap.point;
    this.plotDrawHoverJoint = snap.joint;
    this.plotDrawSnap = snap.snapped ? snap.point : null;
    this.refreshPlotDrawPreview();
  }

  /**
   * 追加一个地面采样点，返回刚刚成型的独立路段（未成型时为 null）。
   *
   * 交互与城市天际线一致：每段路独立成型并立即落地。
   * - 直线段：落第二个点即成路，随后以该点为新起点等待下一段；
   * - 曲线段：三个点成路，其中第二个点是样条控制点。
   */
  plotDrawPoint(raw: { x: number; z: number }): PlotDrawSegment | null {
    if (!this.plotDrawKind) return null;
    const kind = this.plotDrawKind;
    const snap = this.snapPlotPoint(raw);
    const point = snap.point;

    if (!this.plotDrawAnchor) {
      this.plotDrawAnchor = { x: point.x, z: point.z };
      // 起点落在既有道路节点上时记录节点焊接半径，新路段从节点后方起笔
      this.plotDrawAnchorJoint = snap.joint;
      this.plotDrawAnchorSnap = snap.snapped ? { x: point.x, z: point.z } : null;
      this.plotDrawPending = [];
      this.plotDrawPendingJoint = 0;
      this.plotDrawHover = null;
      this.plotDrawHoverJoint = 0;
      this.plotDrawSnap = null;
      this.refreshPlotDrawPreview();
      return null;
    }

    const last =
      this.plotDrawPending.length > 0
        ? this.plotDrawPending[this.plotDrawPending.length - 1]
        : this.plotDrawAnchor;
    // 忽略原地重复落点，避免生成零长度路段
    if (Math.hypot(point.x - last.x, point.z - last.z) < 0.35) return null;

    this.plotDrawPending.push({ x: point.x, z: point.z });
    this.plotDrawPendingJoint = snap.joint;
    const mode = this.effectiveDrawMode();
    const required = this.requiresControlPoint(kind, mode) ? 2 : 1;
    if (this.plotDrawPending.length < required) {
      this.plotDrawHover = null;
      this.plotDrawHoverJoint = 0;
      this.plotDrawSnap = null;
      this.refreshPlotDrawPreview();
      return null;
    }

    const points = [this.plotDrawAnchor, ...this.plotDrawPending.slice(0, required)];
    const jointStart = this.plotDrawWeldStart();
    const jointEnd = this.weldRadius(this.plotDrawPendingJoint);
    this.plotDrawAnchor = points[points.length - 1];
    this.plotDrawAnchorSnap = snap.snapped ? { x: point.x, z: point.z } : null;
    // 路网路段由节点处的路口网格缝合，不需要外延焊接；其余标绘类型保留半宽焊接
    this.plotDrawAnchorJoint =
      kind === 'road' || kind === 'sidewalk'
        ? 0
        : Math.max(this.plotDrawWidth / 2, this.plotDrawPendingJoint);
    this.plotDrawPending = [];
    this.plotDrawPendingJoint = 0;
    this.plotDrawHover = null;
    this.plotDrawHoverJoint = 0;
    this.plotDrawSnap = null;
    this.refreshPlotDrawPreview();
    return { type: kind, points, mode, width: this.plotDrawWidth, jointStart, jointEnd };
  }

  /** 取消绘制并清理预览（右键或 Esc 触发）。 */
  cancelPlotDraw(): void {
    this.clearPlotDrawPreview();
    this.plotDrawKind = null;
    this.plotDrawAnchor = null;
    this.plotDrawAnchorJoint = 0;
    this.plotDrawAnchorSnap = null;
    this.plotDrawPending = [];
    this.plotDrawPendingJoint = 0;
    this.plotDrawHover = null;
    this.plotDrawHoverJoint = 0;
    this.plotDrawSnap = null;
  }

  /** 刷新绘制预览：当前路段的贴地宽度条带 + 落点 + 橡皮筋 + 吸附提示。 */
  private refreshPlotDrawPreview(): void {
    this.clearPlotDrawPreview();
    if (!this.plotDrawKind) return;

    const group = new THREE.Group();
    group.name = '__plot_draw_preview';
    this.plotDrawPreview = group;
    this.root.add(group);
    this.appendPlotSnapMarker(group);

    if (!this.plotDrawAnchor) return;

    // 起点 / 落点始终可见，便于确认当前路段从哪个节点起笔
    const dotGeometry = new THREE.BufferGeometry().setFromPoints(
      [this.plotDrawAnchor, ...this.plotDrawPending].map((p) =>
        new THREE.Vector3(p.x, this.terrainHeightAt(p.x, p.z) + 0.1, p.z),
      ),
    );
    const dots = new THREE.Points(
      dotGeometry,
      new THREE.PointsMaterial({ color: 0xffffff, size: 0.35, sizeAttenuation: true }),
    );
    group.add(dots);

    const points: { x: number; z: number }[] = [this.plotDrawAnchor, ...this.plotDrawPending];
    if (this.plotDrawHover) points.push(this.plotDrawHover);
    if (points.length < 2) return;

    const samples = buildPathSamples(
      points,
      this.effectiveDrawMode(),
      2,
      (x, z) => this.terrainHeightAt(x, z),
      0.06,
    );

    // 道路 / 人行道按当前样式剖面预览条带，宽度与厚度与成型后保持一致
    if (this.plotDrawKind === 'road' || this.plotDrawKind === 'sidewalk') {
      const profile = {
        ...roadProfileOf(this.plotDrawStyle),
        width: Math.max(0.5, this.plotDrawWidth),
      };
      const ribbon = buildEdgeGeometry(
        pathFrames(samples),
        profile,
        (x, z) => this.terrainHeightAt(x, z),
        { start: this.plotDrawWeldStart(), end: this.weldRadius(this.plotDrawHoverJoint) },
      );
      const mesh = new THREE.Mesh(
        ribbon,
        new THREE.MeshBasicMaterial({
          color: OUTLINE_COLOR,
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      group.add(mesh);
    }

    const lineGeometry = new THREE.BufferGeometry().setFromPoints(
      samples.map((p) => new THREE.Vector3(p.x, p.y + 0.02, p.z)),
    );
    const line = new THREE.Line(
      lineGeometry,
      new THREE.LineBasicMaterial({ color: OUTLINE_COLOR, depthTest: false }),
    );

    group.add(line);
  }

  /**
   * 焊接外延量：节点半径为 0 说明是自由端，不外延；否则取节点所属
   * 路段的半宽与本段半宽的较大值，保证交叠覆盖转角缺口。
   */
  private weldRadius(nodeRadius: number): number {
    if (nodeRadius <= 0) return 0;
    return Math.max(nodeRadius, this.plotDrawWidth / 2);
  }

  /** 当前起点的焊接外延量。 */
  private plotDrawWeldStart(): number {
    return this.weldRadius(this.plotDrawAnchorJoint);
  }

  /** 曲线段需要控制点：道路 / 人行道三点成段，其余类型两点成段。 */
  private requiresControlPoint(kind: PlotDrawKind, mode: PlotDrawMode): boolean {
    return mode === 'curve' && (kind === 'road' || kind === 'sidewalk');
  }

  /** 吸附提示：起笔点与鼠标落点吸附到既有路网时各画一个高亮圆环。 */
  private appendPlotSnapMarker(group: THREE.Group): void {
    this.appendSnapRing(group, this.plotDrawAnchorSnap, 0.42, 0.6, 0.6);
    this.appendSnapRing(group, this.plotDrawSnap, 0.55, 0.78, 0.95);
  }

  /** 在吸附点画一个贴地高亮圆环。 */
  private appendSnapRing(
    group: THREE.Group,
    point: { x: number; z: number } | null,
    inner: number,
    outer: number,
    opacity: number,
  ): void {
    if (!point) return;
    const y = this.terrainHeightAt(point.x, point.z) + 0.12;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(inner, outer, 32),
      new THREE.MeshBasicMaterial({
        color: SNAP_COLOR,
        transparent: true,
        opacity,
        depthTest: false,
        side: THREE.DoubleSide,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(point.x, y, point.z);
    ring.renderOrder = 10;
    group.add(ring);
  }

  /**
   * 把落点吸附到既有道路 / 人行道的端点。
   *
   * 城市天际线的道路是节点连成的网络，鼠标靠近既有节点时落点会被拉过去，
   * 新路段因此与旧路段共享同一个节点；此时返回该节点的焊接外延量，
   * 让新路段从节点后方起笔，与旧路段互相交叠填满转角缺口。
   */
  private snapPlotPoint(point: { x: number; z: number }): {
    point: { x: number; z: number };
    joint: number;
    snapped: boolean;
  } {
    const kind = this.plotDrawKind;
    if (!kind || kind !== 'road' && kind !== 'sidewalk') {
      return { point, joint: 0, snapped: false };
    }
    let bestPoint: { x: number; z: number } | null = null;
    let bestJoint = 0;
    // 吸附范围随路宽放大，宽路更容易接上既有节点
    let bestDistance = Math.max(PLOT_SNAP_RADIUS, this.plotDrawWidth / 2);
    this.json.models.forEach((model) => {
      if (model.type !== 'road' && model.type !== 'sidewalk') return;
      const width = typeof model.params?.width === 'number' ? model.params.width : 6;
      // 路径点 / 路网节点记录在模型局部坐标，需要叠加模型位置换算到世界坐标
      const offset = model.transform.position;
      const network = roadNetworkOf(model);
      if (network) {
        // 路网模型的节点即路口，落点吸附到任意节点都会并入同一路网
        let nodeHit = false;
        network.nodes.forEach((node) => {
          const x = node.x + offset.x;
          const z = node.z + offset.z;
          const distance = Math.hypot(x - point.x, z - point.z);
          if (distance > bestDistance) return;
          bestDistance = distance;
          bestPoint = { x, z };
          // 路网由路口面填补转角，无需像旧逐段模型那样外延焊接
          bestJoint = 0;
          nodeHit = true;
        });
        if (nodeHit) return;
        // 没有命中节点时退一步吸附到路段中心线，用于接出 T 型路口
        network.segments.forEach((segment) => {
          const points = roadSegmentPoints(network, segment);
          if (!points || points.length < 2) return;
          const mode = (segment.controls?.length ?? 0) > 0 ? 'curve' : 'line';
          const samples = buildPathSamples(points, mode, 2, null, 0);
          for (let i = 1; i < samples.length; i += 1) {
            const ax = samples[i - 1].x + offset.x;
            const az = samples[i - 1].z + offset.z;
            const bx = samples[i].x + offset.x;
            const bz = samples[i].z + offset.z;
            const dx = bx - ax;
            const dz = bz - az;
            const lengthSq = dx * dx + dz * dz;
            if (lengthSq <= 1e-6) continue;
            const t = Math.max(
              0,
              Math.min(1, ((point.x - ax) * dx + (point.z - az) * dz) / lengthSq),
            );
            const x = ax + dx * t;
            const z = az + dz * t;
            const distance = Math.hypot(x - point.x, z - point.z);
            if (distance > bestDistance) continue;
            bestDistance = distance;
            bestPoint = { x, z };
            bestJoint = 0;
          }
        });
        return;
      }
      const nodes = model.points;
      if (!nodes || nodes.length < 2) return;
      [nodes[0], nodes[nodes.length - 1]].forEach((node) => {
        const x = node.x + offset.x;
        const z = node.z + offset.z;
        const distance = Math.hypot(x - point.x, z - point.z);
        if (distance > bestDistance) return;
        bestDistance = distance;
        bestPoint = { x, z };
        bestJoint = Math.max(width / 2, 0.5);
      });
    });
    return bestPoint
      ? { point: bestPoint, joint: bestJoint, snapped: true }
      : { point, joint: 0, snapped: false };
  }

  /** 实际生效的插值模式：围栏 / 管道保持折线，其余按当前模式。 */
  private effectiveDrawMode(): PlotDrawMode {
    if (this.plotDrawKind === 'road' || this.plotDrawKind === 'sidewalk') return this.plotDrawMode;
    return this.plotDrawKind === 'flowLine' ? 'curve' : 'line';
  }

  /** 地形高度采样：地形未启用时地表高度为 0。 */
  private terrainHeightAt(x: number, z: number): number {
    return this.terrain.enabled ? this.terrain.sampleHeight(x, z) : 0;
  }

  /** 对外暴露的地表高度采样：路网节点落库时写入高程。 */
  sampleTerrainHeight(x: number, z: number): number {
    return this.terrainHeightAt(x, z);
  }
  private clearPlotDrawPreview(): void {
    if (!this.plotDrawPreview) return;
    this.root.remove(this.plotDrawPreview);
    this.plotDrawPreview.traverse((child) => {
      const mesh = child as THREE.Mesh | THREE.Line | THREE.Points;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      const list = material ? (Array.isArray(material) ? material : [material]) : [];
      list.forEach((item) => item.dispose());
    });
    this.plotDrawPreview = null;
  }

  private renderViewHelper = (delta: number): void => {
    const helper = this.viewHelper;
    if (!helper) return;
    helper.setCenter(this.engine.controls.target);
    helper.render(delta);
    this.engine.controls.enabled = !helper.animating && !this.transformDragging;
  };

  private handleViewHelperPointer = (event: PointerEvent): void => {
    const helper = this.viewHelper;
    if (!helper || event.button !== 0) return;
    if (helper.handleClick(event as unknown as MouseEvent)) {
      event.stopPropagation();
      event.preventDefault();
      this.engine.controls.enabled = false;
    }
  };

  private handleDragging = (event: { value: unknown }): void => {
    const dragging = Boolean(event.value);
    this.transformDragging = dragging;
    this.engine.controls.enabled = !dragging;
    if (dragging) {
      const object = this.transformControls?.object;
      if (object) this.dragBefore = readTransform(object);
      return;
    }
    const object = this.transformControls?.object;
    const id = this.selection;
    if (!object || !id) {
      this.dragBefore = null;
      return;
    }
    const transform = readTransform(object);
    const before = this.dragBefore ?? transform;
    this.dragBefore = null;
    this.commitTransform(id, transform);
    this.events.emit('transform:changed', { id, transform, before, phase: 'commit' });
  };

  private handleObjectChange = (): void => {
    const object = this.transformControls?.object;
    const id = this.selection;
    if (!object || !id) return;
    this.outline?.setFromObject(object);
    const transform = readTransform(object);
    this.events.emit('transform:changed', {
      id,
      transform,
      before: this.dragBefore ?? transform,
      phase: 'drag',
    });
  };

  private commitTransform(id: string, transform: Transform): void {
    const model = this.json.models.find((item) => item.id === id);
    if (!model) return;
    const next: SceneModel = { ...model, transform };
    this.json.models = this.json.models.map((item) => (item.id === id ? next : item));
    this.outline?.update();
  }
}