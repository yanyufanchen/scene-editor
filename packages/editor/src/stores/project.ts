import { acceptHMRUpdate, defineStore } from 'pinia';
import { markRaw } from 'vue';
import {
  LIMITS,
  TERRAIN_NODE_ID,
  applyEditorAction,
  createDefaultMaterial,
  createDefaultModel,
  createDefaultScene,
  createDefaultTerrainState,
  createDefaultViewState,
  createId,
  createRoadNetwork,
  deepCloneJson,
  appendRoadSegment,
  modelTypeDefinition,
  roadNetworkOf,
  roadNetworkTouchesPath,
  roadProfileOf,
  roadStyleOfModelType,
  translateRoadNetwork,
  mergeRoadNetworks,
  type AssetSummary,
  type CameraSettings,
  type EditorAction,
  type EditorToolId,
  type EditorViewState,
  type MaterialDefinition,
  type ModelType,
  type PlotDrawMode,
  type PreviewPackageResult,
  type ProjectSummary,
  type RoadEdgeStyle,
  type RoadNetwork,
  type SceneGlobalConfig,
  type SceneJSON,
  type SceneMaterial,
  type SceneModel,
  type TerrainState,
  type Transform,
  type Vec3,
} from '@scene/shared';
import type { PlotDrawKind, PlotDrawSegment, SceneSDK } from '@scene/sdk/editor';
import { BUILTIN_RESOURCE_CATALOG } from '@scene/sdk/view';
import { History } from '@/services/history';
import { api, unwrap } from '@/services/desktop';

const initialJson = createDefaultScene('未命名场景', { withDemoContent: false });

function structural(patch: Record<string, unknown>): boolean {
  return ['type', 'params', 'points', 'resourceId', 'assetId', 'materialId', 'props'].some(
    (key) => key in patch,
  );
}

function materialDefinitionFromModel(type: ModelType): MaterialDefinition {
  const definition = modelTypeDefinition(type);
  return {
    type: 'MeshStandardMaterial',
    color: definition.material.color,
    roughness: definition.material.roughness,
    metalness: definition.material.metalness,
    opacity: 1,
    emissive: '#000000',
    wireframe: false,
    flatShading: false,
    maps: {},
  };
}

function normalizeMaterialMaps(
  definition: Partial<MaterialDefinition>,
  assets: AssetSummary[],
): Partial<MaterialDefinition> {
  if (!definition.maps) return definition;
  const maps: Record<string, string> = {};
  Object.entries(definition.maps).forEach(([slot, value]) => {
    if (!value) return;
    if (value.startsWith('asset://')) {
      maps[slot] = value;
      return;
    }
    const asset = assets.find((item) => item.id === value || item.uri === value);
    maps[slot] = asset?.uri ?? value;
  });
  return { ...definition, maps: maps as MaterialDefinition['maps'] };
}

export const useProjectStore = defineStore('project', {
  state: () => ({
    json: initialJson as SceneJSON,
    view: createDefaultViewState(initialJson) as EditorViewState,
    scene: null as SceneSDK | null,
    history: markRaw(new History(LIMITS.maxHistory)),
    historyVersion: 0,
    projectId: null as string | null,
    dirty: false,
    loading: false,
    assetIndex: [] as AssetSummary[],
    /** 地形编辑模式（纯 UI 状态，不写入场景文件）：开启后指针用于刷子绘制。 */
    terrainEditing: false,
    terrainToolBefore: null as EditorToolId | null,
  }),
  getters: {
    title: (state) => `${state.json.meta.name}${state.dirty ? ' *' : ''}`,
    models: (state) => state.json.models,
    materials: (state) => state.json.materials,
    selectionId: (state) => state.view.selection,
    terrainSelected: (state) => state.view.selection === TERRAIN_NODE_ID,
    activeTool: (state) => state.view.tool,
    terrain(): TerrainState {
      return (
        this.json.terrain ?? createDefaultTerrainState(this.json.globalConfig.scene.worldSize)
      );
    },
    selectedModel(): SceneModel | null {
      if (!this.view.selection) return null;
      return this.json.models.find((item) => item.id === this.view.selection) ?? null;
    },
    selectedMaterial(): SceneMaterial | null {
      const model = this.selectedModel;
      if (!model?.materialId) return null;
      return this.json.materials.find((item) => item.id === model.materialId) ?? null;
    },
    canUndo(): boolean {
      void this.historyVersion;
      return this.history.canUndo;
    },
    canRedo(): boolean {
      void this.historyVersion;
      return this.history.canRedo;
    },
    undoLabel(): string | null {
      void this.historyVersion;
      return this.history.undoLabel;
    },
    redoLabel(): string | null {
      void this.historyVersion;
      return this.history.redoLabel;
    },
    materialUsage: (state) => (materialId: string) =>
      state.json.models.filter((model) => model.materialId === materialId).length,
  },
  actions: {
    attachScene(scene: SceneSDK) {
      this.scene = markRaw(scene);
      void scene.loadScene(this.json).then(() => this.applyView());
    },
    detachScene() {
      this.scene = null;
    },
    applyView() {
      const scene = this.scene;
      if (!scene) return;
      // 地形编辑不持久化：旧存档里若停在 terrain 工具，载入后回到选择工具。
      if (this.view.tool === 'terrain') {
        this.terrainEditing = false;
        this.terrainToolBefore = null;
        this.view.tool = 'select';
      }
      scene.setCamera(this.view.camera);
      scene.setTool(this.view.tool);
      this.setSelection(this.view.selection);
    },
    bumpHistory() {
      this.historyVersion += 1;
    },
    syncAction(action: EditorAction) {
      const scene = this.scene;
      if (!scene) return;
      switch (action.type) {
        case 'model.add':
          void scene.addModel(action.model, action.material);
          break;
        case 'model.remove':
          scene.removeModel(action.model.id);
          break;
        case 'model.update':
        case 'model.transform':
          scene.updateModel(action.id, action.after, structural(action.after));
          break;
        case 'material.add':
          scene.addMaterial(action.material);
          break;
        case 'material.remove':
          scene.removeMaterial(action.material.id);
          break;
        case 'material.update':
          scene.updateMaterial(action.id, action.after);
          break;
        case 'material.assign':
          scene.assignMaterial(action.modelId, action.after.materialId ?? null);
          break;
        case 'config.update':
          scene.applyGlobalConfig(action.after);
          break;
        case 'tool.change':
          scene.setTool(action.after);
          break;
        case 'terrain.update':
          scene.applyTerrainState(action.after);
          break;
      }
    },
    runActions(actions: EditorAction[], label: string, record = true) {
      actions.forEach((action) => {
        this.json = applyEditorAction(this.json, action);
        this.syncAction(action);
      });
      if (record) {
        this.history.push({ label, actions: deepCloneJson(actions) });
        this.bumpHistory();
        this.dirty = true;
      }
    },
    recordTransform(id: string, before: Transform, after: Transform) {
      const action: EditorAction = {
        type: 'model.transform',
        label: '变换模型',
        id,
        before: { transform: deepCloneJson(before) },
        after: { transform: deepCloneJson(after) },
      };
      this.history.push({ label: '变换模型', actions: [action] });
      this.bumpHistory();
      this.dirty = true;
    },
    updateTerrain(patch: Partial<TerrainState>, label = '调整地形') {
      const before = deepCloneJson(this.terrain);
      const after: TerrainState = { ...deepCloneJson(before), ...patch };
      this.runActions(
        [{ type: 'terrain.update', label, before, after }],
        label,
      );
    },
    /** 记录一次刷子笔触：场景已实时绘制，这里只落库与写历史，避免重放整段地形。 */
    recordTerrainStroke(before: TerrainState, after: TerrainState) {
      this.json = { ...this.json, terrain: deepCloneJson(after) };
      this.history.push({
        label: '地形笔触',
        actions: [{ type: 'terrain.update', label: '地形笔触', before, after }],
      });
      this.bumpHistory();
      this.dirty = true;
    },
    previewTransform(id: string, transform: Transform) {
      this.json = {
        ...this.json,
        models: this.json.models.map((model) =>
          model.id === id ? { ...model, transform: deepCloneJson(transform) } : model,
        ),
      };
    },
    undo() {
      const step = this.history.undo();
      if (!step) return;
      this.runActions(step.actions, step.label, false);
      this.bumpHistory();
      this.dirty = true;
      this.ensureSelection();
    },
    redo() {
      const step = this.history.redo();
      if (!step) return;
      this.runActions(step.actions, step.label, false);
      this.bumpHistory();
      this.dirty = true;
      this.ensureSelection();
    },
    ensureSelection() {
      if (this.view.selection === TERRAIN_NODE_ID) return;
      if (this.view.selection && !this.json.models.some((m) => m.id === this.view.selection)) {
        this.setSelection(null);
      }
    },
    setSelection(id: string | null) {
      if (id !== TERRAIN_NODE_ID && this.terrainEditing) this.setTerrainEditing(false);
      if (id === TERRAIN_NODE_ID) {
        // 地形不是模型对象：先让场景清掉模型选择（会同步回写 selection），再标记地形选中。
        this.scene?.select(null);
        this.view.selection = TERRAIN_NODE_ID;
        return;
      }
      this.view.selection = id;
      this.scene?.select(id);
    },
    setSelectionFromScene(id: string | null) {
      this.view.selection = id;
    },
    /** 开关地形编辑：用场景内部的 terrain 工具接管指针，替代原先工具栏的地形按钮。 */
    setTerrainEditing(editing: boolean) {
      if (this.terrainEditing === editing) return;
      if (editing) {
        this.terrainToolBefore = this.view.tool === 'terrain' ? 'select' : this.view.tool;
        this.terrainEditing = true;
        this.setTool('terrain');
        // 地形被隐藏时无法落笔，进入编辑前先把它显示出来。
        if (!this.terrain.enabled) this.updateTerrain({ enabled: true }, '显示地形');
        return;
      }
      const back = this.terrainToolBefore ?? 'select';
      this.terrainToolBefore = null;
      this.terrainEditing = false;
      this.setTool(back === 'terrain' ? 'select' : back);
    },
    setTool(tool: EditorToolId) {
      // 切到任何非地形工具即视为结束地形编辑。
      if (tool !== 'terrain' && this.terrainEditing) {
        this.terrainEditing = false;
        this.terrainToolBefore = null;
      }
      if (this.view.tool === tool) return;
      this.view.tool = tool;
      this.scene?.setTool(tool);
    },
    addModelFromType(type: ModelType, position?: { x: number; y: number; z: number }) {
      const material = createDefaultMaterial({
        id: createId('mat'),
        name: `${modelTypeDefinition(type).label}材质`,
        ...materialDefinitionFromModel(type),
      });
      const model = createDefaultModel(type, {
        materialId: material.id,
        position,
      });
      this.runActions(
        [
          { type: 'material.add', label: '添加材质', material },
          { type: 'model.add', label: '添加模型', model },
        ],
        `添加${model.name}`,
      );
      this.setSelection(model.id);
    },
    /** 依据资源 config 构造「材质 + 模型」但不下发，供批量提交复用。 */
    buildResourceModel(
      resourceId: string,
      position?: { x: number; y: number; z: number },
      points?: { x: number; z: number }[],
      props?: Record<string, unknown>,
      paramOverride?: Record<string, number>,
    ): { material: SceneMaterial; model: SceneModel } | null {
      const config = BUILTIN_RESOURCE_CATALOG.get(resourceId);
      if (!config) return null;
      const type = BUILTIN_RESOURCE_CATALOG.modelTypeOf(config);
      if (!type) return null;
      const color = typeof config.params.color === 'string' ? config.params.color : undefined;
      const roughness =
        typeof config.params.roughness === 'number' ? config.params.roughness : undefined;
      const metalness =
        typeof config.params.metalness === 'number' ? config.params.metalness : undefined;
      const numericParams: Record<string, number> = {};
      Object.entries(config.params).forEach(([key, value]) => {
        if (typeof value === 'number') numericParams[key] = value;
      });
      Object.assign(numericParams, paramOverride ?? {});
      const material = createDefaultMaterial({
        id: createId('mat'),
        name: `${config.name}材质`,
        ...materialDefinitionFromModel(type),
        ...(color ? { color } : {}),
        ...(roughness !== undefined ? { roughness } : {}),
        ...(metalness !== undefined ? { metalness } : {}),
      });
      const model = createDefaultModel(type, {
        name: config.name,
        materialId: material.id,
        position,
        points,
        params: numericParams,
        resourceId: config.id,
        ...(props ? { props } : {}),
      });
      return { material, model };
    },
    addModelFromResource(
      resourceId: string,
      position?: { x: number; y: number; z: number },
      points?: { x: number; z: number }[],
      props?: Record<string, unknown>,
      paramOverride?: Record<string, number>,
    ) {
      const built = this.buildResourceModel(resourceId, position, points, props, paramOverride);
      if (!built) return;
      this.runActions(
        [
          { type: 'material.add', label: '添加材质', material: built.material },
          { type: 'model.add', label: '添加模型', model: built.model },
        ],
        `添加${built.model.name}`,
      );
      this.setSelection(built.model.id);
    },
    addPlotModel(
      type: PlotDrawKind,
      points: { x: number; z: number }[],
      position?: { x: number; y: number; z: number },
      resourceId?: string | null,
      options: {
        drawMode?: PlotDrawMode;
        width?: number;
        jointStart?: number;
        jointEnd?: number;
      } = {},
    ) {
      const config =
        (resourceId ? BUILTIN_RESOURCE_CATALOG.get(resourceId) : undefined) ??
        BUILTIN_RESOURCE_CATALOG.getByModelType(type);
      if (!config) return;
      // 焊接外延量随路段写入 props，供几何生成时把起点外延到相邻节点
      const props: Record<string, unknown> = {};
      if (options.drawMode) props.drawMode = options.drawMode;
      if (options.jointStart !== undefined && options.jointStart > 0) {
        props.jointStart = options.jointStart;
      }
      if (options.jointEnd !== undefined && options.jointEnd > 0) {
        props.jointEnd = options.jointEnd;
      }
      this.addModelFromResource(
        config.id,
        position,
        points,
        Object.keys(props).length > 0 ? props : undefined,
        options.width !== undefined ? { width: options.width } : undefined,
      );
    },
    /**
     * 提交一段绘制路段：整场道路绘制沉淀为单个路网模型。
     *
     * 城市天际线的道路是节点连成的网络，因此这里按拓扑落库：
     * - 落点接上既有路网（端点吸附 / 路径相交）时并入该路网，节点重合
     *   自动合并、与既有路段交叉自动拆分生成路口；
     * - 同时接上多个路网时把它们合并成一个模型，避免路网被拆散；
     * - 完全没有接触则新建一个路网模型。
     */
    commitPlotSegment(
      segment: PlotDrawSegment,
      resourceId: string | null = null,
      style: RoadEdgeStyle = 'ROAD_2LANE',
    ) {
      const kind = segment.type === 'sidewalk' ? 'sidewalk' : 'road';
      // 车道数 / 板体高度取自所选边线样式剖面，路段按自身样式生成几何
      const profile = roadProfileOf(style);
      const sampleHeight = (x: number, z: number) =>
        this.scene ? this.scene.sampleTerrainHeight(x, z) : 0;
      // 候选路网：已有路网模型直接使用；旧版逐段独立模型按点列转成一条边的
      // 临时路网，接入时一并升级合并，避免历史场景残留多模型碎片。
      const candidates = this.json.models
        .filter((model) => model.type === 'road' || model.type === 'sidewalk')
        .map((model) => {
          const network = roadNetworkOf(model);
          if (network) {
            return { model, network, offset: model.transform.position };
          }
          const points = model.points;
          if (!points || points.length < 2) return null;
          const offset = model.transform.position;
          const width = Number(model.params?.width) || 8;
          const lanes = Math.max(1, Math.round(Number(model.params?.lanes) || 2));
          const world = points.map((point) => ({
            x: point.x + offset.x,
            z: point.z + offset.z,
          }));
          const legacy: RoadNetwork = {
            kind,
            nodes: [
              { id: `${model.id}-a`, x: world[0].x, y: 0, z: world[0].z },
              {
                id: `${model.id}-b`,
                x: world[world.length - 1].x,
                y: 0,
                z: world[world.length - 1].z,
              },
            ],
            segments: [
              {
                id: `${model.id}-s`,
                from: `${model.id}-a`,
                to: `${model.id}-b`,
                controls:
                  model.props?.drawMode === 'line'
                    ? []
                    : world.slice(1, -1).map((point) => ({ x: point.x, y: 0, z: point.z })),
                width,
                lanes,
                style: roadStyleOfModelType(model.type),
              },
            ],
          };
          return { model, network: legacy, offset: { x: 0, y: 0, z: 0 } };
        })
        .filter(
          (item): item is { model: SceneModel; network: RoadNetwork; offset: Vec3 } =>
            item !== null,
        );
      const touching = candidates.filter((item) =>
        roadNetworkTouchesPath(item.network, segment.points, segment.mode),
      );

      if (touching.length === 0) {
        // 统一路网：公路与人行道沉淀为同一个「道路」模型，元素列表只有一条道路
        const config =
          (resourceId ? BUILTIN_RESOURCE_CATALOG.get(resourceId) : undefined) ??
          BUILTIN_RESOURCE_CATALOG.getByModelType('road');
        if (!config) return;
        const lanes = Math.max(0, Math.round(profile.lanes || Number(config.params.lanes) || 2));
        const network = appendRoadSegment(createRoadNetwork('mixed'), {
          points: segment.points,
          mode: segment.mode,
          width: segment.width,
          lanes,
          style,
          sampleHeight,
        });
        const built = this.buildResourceModel(config.id, undefined, [], { network }, {
          width: segment.width,
        });
        if (!built) return;
        this.runActions(
          [
            { type: 'material.add', label: '添加材质', material: built.material },
            { type: 'model.add', label: '添加模型', model: built.model },
          ],
          '绘制路网',
        );
        this.setSelection(built.model.id);
        return;
      }

      // 统一路网：场景已有路网时新路段一律并入同一模型，整场道路始终只有一个模型
      const targets =
        touching.length > 0
          ? touching
          : candidates.filter((item) => roadNetworkOf(item.model) !== null).slice(0, 1);
      const target = targets[0];
      const lanes = Math.max(0, Math.round(profile.lanes || Number(target.model.params?.lanes) || 2));
      // 先把接上的各路网换算到世界坐标合并，再追加新路段，最后转回目标模型局部坐标
      const worldMerged = mergeRoadNetworks(
        targets.map((item) =>
          translateRoadNetwork(item.network, { x: item.offset.x, z: item.offset.z }),
        ),
        'mixed',
      );
      const next = appendRoadSegment(worldMerged, {
        points: segment.points,
        mode: segment.mode,
        width: segment.width,
        lanes,
        style,
        sampleHeight,
      });
      const local = translateRoadNetwork(next, { x: -target.offset.x, z: -target.offset.z });

      const actions: EditorAction[] = [
        {
          type: 'model.update',
          label: '延伸路网',
          id: target.model.id,
          before: { props: deepCloneJson(target.model.props) },
          after: { props: { ...target.model.props, network: local } },
        },
      ];
      targets.slice(1).forEach((item) => {
        actions.push({
          type: 'model.remove',
          label: '合并路网',
          model: deepCloneJson(item.model),
        });
        if (item.model.materialId && this.materialUsage(item.model.materialId) <= 1) {
          const material = this.json.materials.find((entry) => entry.id === item.model.materialId);
          if (material) {
            actions.push({
              type: 'material.remove',
              label: '删除材质',
              material: deepCloneJson(material),
            });
          }
        }
      });
      this.runActions(actions, '延伸路网');
      this.setSelection(target.model.id);
    },
    addModelFromAsset(asset: AssetSummary, position?: { x: number; y: number; z: number }) {
      const model = createDefaultModel('model', {
        name: asset.name,
        materialId: null,
        assetId: asset.uri,
        position,
      });
      this.runActions(
        [{ type: 'model.add', label: '添加模型', model }],
        `添加模型 ${asset.name}`,
      );
      this.setSelection(model.id);
    },
    removeModel(id: string) {
      const model = this.json.models.find((item) => item.id === id);
      if (!model) return;
      const actions: EditorAction[] = [
        { type: 'model.remove', label: '删除模型', model: deepCloneJson(model) },
      ];
      if (model.materialId && this.materialUsage(model.materialId) <= 1) {
        const material = this.json.materials.find((item) => item.id === model.materialId);
        if (material) {
          actions.push({
            type: 'material.remove',
            label: '删除材质',
            material: deepCloneJson(material),
          });
        }
      }
      this.runActions(actions, `删除 ${model.name}`);
      if (this.view.selection === id) this.setSelection(null);
    },
    updateModel(id: string, patch: Partial<Omit<SceneModel, 'id'>>, label = '修改模型') {
      const model = this.json.models.find((item) => item.id === id);
      if (!model) return;
      const before: Record<string, unknown> = {};
      (Object.keys(patch) as (keyof SceneModel)[]).forEach((key) => {
        before[key] = deepCloneJson(model[key]);
      });
      this.runActions(
        [
          {
            type: 'model.update',
            label,
            id,
            before: before as Partial<Omit<SceneModel, 'id'>>,
            after: deepCloneJson(patch),
          },
        ],
        label,
      );
    },
    updateModelTransform(id: string, transform: Transform) {
      const model = this.json.models.find((item) => item.id === id);
      if (!model) return;
      this.runActions(
        [
          {
            type: 'model.transform',
            label: '变换模型',
            id,
            before: { transform: deepCloneJson(model.transform) },
            after: { transform: deepCloneJson(transform) },
          },
        ],
        '变换模型',
      );
    },
    addMaterial(definition: Partial<MaterialDefinition> = {}, name = '新材质') {
      const material = createDefaultMaterial({
        ...normalizeMaterialMaps(definition, this.assetIndex),
        name,
      });
      this.runActions(
        [{ type: 'material.add', label: '添加材质', material }],
        `添加材质 ${material.name}`,
      );
      return material;
    },
    addMaterialInstanceToModel(
      modelId: string,
      definition: Partial<MaterialDefinition>,
      name: string,
    ) {
      const model = this.json.models.find((item) => item.id === modelId);
      if (!model) return;
      const material = createDefaultMaterial({
        ...normalizeMaterialMaps(definition, this.assetIndex),
        name,
      });
      this.runActions(
        [
          { type: 'material.add', label: '实例化材质', material },
          {
            type: 'material.assign',
            label: '指定材质',
            modelId,
            before: { materialId: model.materialId },
            after: { materialId: material.id },
          },
        ],
        `实例化材质 ${name}`,
      );
    },
    assignMaterial(modelId: string, materialId: string | null) {
      const model = this.json.models.find((item) => item.id === modelId);
      if (!model || model.materialId === materialId) return;
      const material = this.json.materials.find((item) => item.id === materialId);
      this.runActions(
        [
          {
            type: 'material.assign',
            label: '指定材质',
            modelId,
            before: { materialId: model.materialId },
            after: { materialId },
          },
        ],
        `指定材质 ${material?.name ?? ''}`.trim(),
      );
    },
    updateMaterial(id: string, patch: Partial<Omit<SceneMaterial, 'id'>>, label = '修改材质') {
      const material = this.json.materials.find((item) => item.id === id);
      if (!material) return;
      const before: Record<string, unknown> = {};
      (Object.keys(patch) as (keyof SceneMaterial)[]).forEach((key) => {
        before[key] = deepCloneJson(material[key]);
      });
      this.runActions(
        [
          {
            type: 'material.update',
            label,
            id,
            before: before as Partial<Omit<SceneMaterial, 'id'>>,
            after: deepCloneJson(patch),
          },
        ],
        label,
      );
    },
    removeMaterial(id: string) {
      const material = this.json.materials.find((item) => item.id === id);
      if (!material) return;
      const actions: EditorAction[] = [
        { type: 'material.remove', label: '删除材质', material: deepCloneJson(material) },
      ];
      this.json.models
        .filter((model) => model.materialId === id)
        .forEach((model) => {
          actions.push({
            type: 'material.assign',
            label: '解除材质',
            modelId: model.id,
            before: { materialId: id },
            after: { materialId: null },
          });
        });
      this.runActions(actions, `删除材质 ${material.name}`);
    },
    updateConfig(next: SceneGlobalConfig, label = '修改全局配置') {
      const before = deepCloneJson(this.json.globalConfig);
      this.runActions(
        [
          {
            type: 'config.update',
            label,
            before,
            after: deepCloneJson(next),
          },
        ],
        label,
      );
    },
    syncCamera() {
      const camera = this.scene?.getCamera();
      if (!camera) return;
      this.syncCameraFromScene(camera);
    },
    /**
     * 把视口里的相机状态同步到视图状态与全局配置。
     *
     * 相机属于「视角」而非场景内容，所以这里只更新显示用的数据，不写历史栈、
     * 不标记 dirty：撤销重做不应该回放视角移动，保存时也总会带上当前视角。
     */
    syncCameraFromScene(camera: CameraSettings) {
      this.view.camera = camera;
      this.json = {
        ...this.json,
        globalConfig: { ...this.json.globalConfig, camera },
      };
    },
    setAssets(assets: AssetSummary[]) {
      this.assetIndex = assets;
      this.scene?.setAssetIndex(assets);
      this.normalizeMaterials();
    },
    normalizeMaterials() {
      const changed: SceneMaterial[] = [];
      const materials = this.json.materials.map((item) => {
        const maps = normalizeMaterialMaps(item, this.assetIndex).maps;
        if (!maps || JSON.stringify(maps) === JSON.stringify(item.maps)) return item;
        const next = { ...item, maps };
        changed.push(next);
        return next;
      });
      if (changed.length === 0) return;
      this.json = { ...this.json, materials };
      changed.forEach((item) => this.scene?.updateMaterial(item.id, { maps: item.maps }));
    },
    newProject(name: string) {
      const json = createDefaultScene(name, { withDemoContent: false });
      this.json = json;
      this.view = createDefaultViewState(json);
      this.projectId = null;
      this.dirty = false;
      this.history.clear();
      this.bumpHistory();
      if (this.scene) void this.scene.loadScene(json).then(() => this.applyView());
    },
    renameProject(name: string) {
      const trimmed = name.trim();
      if (!trimmed || trimmed === this.json.meta.name) return;
      this.json = {
        ...this.json,
        meta: { ...this.json.meta, name: trimmed, updatedAt: new Date().toISOString() },
      };
      this.dirty = true;
    },
    async openProject(id: string) {
      const result = unwrap(await api.project.open(id));
      this.json = result.json;
      this.view = result.view ?? createDefaultViewState(result.json);
      this.projectId = id;
      this.dirty = false;
      this.history.clear();
      this.bumpHistory();
      if (this.scene) {
        await this.scene.loadScene(result.json);
        this.applyView();
      }
    },
    async saveProject(): Promise<ProjectSummary> {
      this.syncCamera();
      if (!this.projectId) {
        const created = unwrap(await api.project.create({ name: this.json.meta.name }));
        this.projectId = created.id;
        this.json.meta.id = created.id;
      }
      this.json.meta.updatedAt = new Date().toISOString();
      const summary = unwrap(
        await api.project.save({ id: this.projectId, json: this.json, view: this.view }),
      );
      this.dirty = false;
      return summary;
    },
    async exportJson(): Promise<string | null> {
      if (!this.projectId) await this.saveProject();
      if (!this.projectId) throw new Error('工程尚未保存');
      return unwrap(await api.project.exportJson(this.projectId));
    },
    async exportPreviewPackage(): Promise<PreviewPackageResult> {
      this.syncCamera();
      return unwrap(await api.preview.package({ json: this.json, view: this.view }));
    },
  },
});

// 开发态热更新：Pinia store 需显式接管 HMR，否则旧实例会丢失新增的 action
if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useProjectStore, import.meta.hot));
}
