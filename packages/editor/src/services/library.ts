import {
  MODEL_TYPE_DEFINITIONS,
  type BuiltinResourceConfig,
  type LibraryGroupConfig,
  type LibraryTabConfig,
  type ModelType,
  type ModelTypeDefinition,
} from '@scene/shared';
import { BUILTIN_RESOURCE_CATALOG, Label, Material } from '@scene/sdk/view';

/**
 * 资源库内置资源定义。
 *
 * 首页「资源管理」与编辑器底部「资源栏」共用同一份内置资源清单：
 * 分类结构来自 `builtinResources.json` 的 `library` 字段，
 * 资源内容来自同一 JSON 的 `resources` / `materials` 字段。
 * 新增资源或分类时只需修改 JSON，无需改动此文件与界面代码。
 */

/** 基础几何体类型集合（其余无资产模型归为参数化模型）。 */
export const BASE_GEOMETRY_TYPES = new Set<string>(['box', 'sphere', 'cylinder', 'cone']);

/** 标绘类模型类型集合（在资源库中归属「标绘」分类，而非「模型」分类）。 */
export const PLOT_TYPES: ModelType[] = ['fence', 'pipe', 'flowLine'];

export function builtinModelGroup(type: string): string {
  return BASE_GEOMETRY_TYPES.has(type) ? '基础几何体' : '参数化模型';
}

export function isPlotType(type: string): boolean {
  return PLOT_TYPES.includes(type as ModelType);
}

/** 由资源 config 驱动的模型类型（同类资源以多款 config 呈现）。 */
export const MODEL_RESOURCE_TYPES: ModelType[] = [
  'residential',
  'neoClassicalResidential',
  'commercialComplex',
  'mixedUseOffice',
  'vegetationTree',
  'vegetationShrub',
  'vegetationGrass',
  'loungeChair',
  'counter',
  'car',
  'hydrant',
  'streetlight',
  'trafficlight',
  'person',
  'trashcan',
];

/** 资源 config 驱动的内置模型资源。 */
export const BUILTIN_MODEL_RESOURCES: BuiltinResourceConfig[] = BUILTIN_RESOURCE_CATALOG
  .list()
  .filter((item) => {
    const modelType = BUILTIN_RESOURCE_CATALOG.modelTypeOf(item);
    return modelType !== null && MODEL_RESOURCE_TYPES.includes(modelType);
  });

/** 内置模型（基础几何体，不含隐藏类型、标绘类与资源驱动类型）。 */
export const BUILTIN_MODELS = MODEL_TYPE_DEFINITIONS.filter(
  (item) =>
    !item.needsAsset &&
    !item.hidden &&
    !isPlotType(item.type) &&
    !MODEL_RESOURCE_TYPES.includes(item.type),
);

/** 内置标绘类型定义（电子围栏 / 管道 / 流光路引），用于三级分类标签。 */
export const BUILTIN_PLOTS: ModelTypeDefinition[] = MODEL_TYPE_DEFINITIONS.filter((item) =>
  isPlotType(item.type),
);

/**
 * 内置标绘资源清单：完全由资源库 config 驱动，卡片按资源条目展示。
 * 新增资源只需在 `builtinResources.json` 中追加 config，无需改动此文件。
 */
export const BUILTIN_PLOT_RESOURCES: BuiltinResourceConfig[] = BUILTIN_RESOURCE_CATALOG
  .list()
  .filter((item) => {
    const modelType = BUILTIN_RESOURCE_CATALOG.modelTypeOf(item);
    return modelType !== null && isPlotType(modelType);
  });

/** 资源 config 对应的场景模型类型（标签资源返回 null）。 */
export function resourceModelType(config: BuiltinResourceConfig): ModelType | null {
  return BUILTIN_RESOURCE_CATALOG.modelTypeOf(config);
}

/** 内置材质清单：由 JSON 的 `materials` 字段生成。 */
export const BUILTIN_MATERIALS: Material[] = BUILTIN_RESOURCE_CATALOG.builtinMaterials.map(
  (item) => new Material(item),
);

/** 内置标签清单：由资源库 config 中的标签类资源生成。 */
export const BUILTIN_LABELS: Label[] = BUILTIN_RESOURCE_CATALOG.list()
  .filter((item) => BUILTIN_RESOURCE_CATALOG.modelTypeOf(item) === null)
  .map((item) => BUILTIN_RESOURCE_CATALOG.toLabel(item));

/** 资源库卡片的数据来源类型，决定卡片的展示与交互方式。 */
export type LibraryItemKind =
  | 'builtinModel'
  | 'modelResource'
  | 'plotResource'
  | 'material'
  | 'label';

/** 资源库中的一张卡片。 */
export interface LibraryItem {
  /** 卡片唯一 key（同时用作缩略图缓存 key）。 */
  key: string;
  name: string;
  kind: LibraryItemKind;
  /** 场景模型类型；标签为 null。 */
  modelType: ModelType | null;
  /** `builtinModel` 来源的模型定义。 */
  model?: ModelTypeDefinition;
  /** `modelResource` / `plotResource` 来源的资源 config。 */
  resource?: BuiltinResourceConfig;
  /** `material` 来源的材质。 */
  material?: Material;
  /** `label` 来源的标签定义。 */
  label?: Label;
}

/** 资源库三级分类（一个分组对应一组卡片）。 */
export interface LibraryGroup {
  key: string;
  name: string;
  items: LibraryItem[];
}

/** 资源库二级分类（一个页签对应若干分组）。 */
export interface LibraryTab {
  key: string;
  name: string;
  /** 该页签无内容时的占位说明。 */
  placeholder: string;
  groups: LibraryGroup[];
  items: LibraryItem[];
}

/** 全部聚合分组的 key。 */
export const LIBRARY_ALL_GROUP = 'all';

/** 卡片用于自动细分三级分类的字段值。 */
function itemField(item: LibraryItem, field: 'category' | 'modelType'): string {
  if (field === 'modelType') {
    return item.modelType ?? (item.label ? '标签' : '');
  }
  if (item.material) return item.material.category;
  if (item.resource) return item.resource.category;
  if (item.label) return '标签';
  return item.modelType ? builtinModelGroup(item.modelType) : '';
}

/** 依据分组来源解析卡片清单。 */
function groupSourceItems(group: LibraryGroupConfig): LibraryItem[] {
  switch (group.source) {
    case 'builtinModel':
      return BUILTIN_MODELS.filter(
        (item) => !group.group || builtinModelGroup(item.type) === group.group,
      ).map((item) => ({
        key: item.type,
        name: item.label,
        kind: 'builtinModel' as const,
        modelType: item.type,
        model: item,
      }));
    case 'modelResource':
      return BUILTIN_MODEL_RESOURCES.filter((item) => {
        if (group.modelType && BUILTIN_RESOURCE_CATALOG.modelTypeOf(item) !== group.modelType) {
          return false;
        }
        if (group.category && item.category !== group.category) return false;
        return true;
      }).map((item) => ({
        key: item.id,
        name: item.name,
        kind: 'modelResource' as const,
        modelType: BUILTIN_RESOURCE_CATALOG.modelTypeOf(item),
        resource: item,
      }));
    case 'plotResource':
      return BUILTIN_PLOT_RESOURCES.filter(
        (item) => !group.modelType || BUILTIN_RESOURCE_CATALOG.modelTypeOf(item) === group.modelType,
      ).map((item) => ({
        key: item.id,
        name: item.name,
        kind: 'plotResource' as const,
        modelType: BUILTIN_RESOURCE_CATALOG.modelTypeOf(item),
        resource: item,
      }));
    case 'material':
      return BUILTIN_MATERIALS.map((item) => ({
        key: item.id,
        name: item.name,
        kind: 'material' as const,
        modelType: null,
        material: item,
      }));
    case 'label':
      return BUILTIN_LABELS.map((item) => ({
        key: item.id,
        name: item.name,
        kind: 'label' as const,
        modelType: null,
        label: item,
      }));
    default:
      return [];
  }
}

/** 展开分组配置：`subdivideBy` 的分组按字段自动拆成多个三级分类。 */
function expandGroups(config: LibraryTabConfig): LibraryGroup[] {
  const groups: LibraryGroup[] = [];
  for (const group of config.groups ?? []) {
    const items = groupSourceItems(group);
    if (group.subdivideBy) {
      const field = group.subdivideBy;
      const names = [...new Set(items.map((item) => itemField(item, field)))].filter(Boolean);
      names.forEach((name) => {
        groups.push({
          key: `${group.id}.${name}`,
          name,
          items: items.filter((item) => itemField(item, field) === name),
        });
      });
      continue;
    }
    groups.push({ key: group.id, name: group.name, items });
  }
  return groups;
}

/** 界面可见的资源库页签（按界面过滤），分组与卡片全部由 JSON 解析得到。 */
export function libraryTabs(panel: 'panel' | 'manager'): LibraryTab[] {
  return BUILTIN_RESOURCE_CATALOG.libraryTabs
    .filter((tab) => !tab.panels || tab.panels.includes(panel))
    .map((tab) => {
      const groups = expandGroups(tab);
      return {
        key: tab.id,
        name: tab.name,
        placeholder: tab.placeholder ?? '该分类暂无内容',
        groups,
        items: groups.flatMap((group) => group.items),
      };
    });
}

/** 按 key 查找页签。 */
export function libraryTabOf(tabs: LibraryTab[], key: string): LibraryTab | undefined {
  return tabs.find((item) => item.key === key);
}

/** 取页签在指定三级分类下的卡片；不传或为「全部」时返回页签全部卡片。 */
export function libraryGroupItems(tab: LibraryTab | undefined, groupKey: string): LibraryItem[] {
  if (!tab) return [];
  if (groupKey === LIBRARY_ALL_GROUP) return tab.items;
  return tab.groups.find((group) => group.key === groupKey)?.items ?? [];
}