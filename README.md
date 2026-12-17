# 场景搭建编辑器

桌面端三维场景搭建编辑器，基于 Electron + Three.js + Vue 3，用于搭建城市级三维场景：建筑、植被、家具、道路与人行道路网、标绘（围栏 / 管道 / 流光路引）、标签、地形等。

## 功能概览

- 三维视口编辑：选择 / 移动 / 旋转 / 缩放工具，聚焦、拾取、包围盒高亮
- 参数化模型：建筑、植被（乔木 / 灌木 / 草地）、家具（车辆等）由参数驱动几何重建
- 道路系统：道路与人行道路网，节点 + 边拓扑，剖面配置驱动，支持绘制工具与自动衔接
- 标绘工具：围栏、管道、流光路引等沿线生成类模型
- 材质编辑：材质库、材质预览球、材质应用到模型与使用统计
- 标签系统：文字 / 图标标签，预览与批量管理
- 地形：高度笔刷编辑、地形纹理与整体配置
- 资源管理：内置资源库 + 自定义资产导入、缩略图生成、资源索引
- 工程管理：新建 / 打开 / 保存 / 删除工程、导出场景 JSON
- 撤销 / 重做：基于 `EditorAction` 的操作栈
- 独立预览：导出预览包，通过本地预览服务在独立窗口浏览场景
- 桌面打包：electron-builder 生成安装程序

## 技术栈

| 层次 | 技术 |
|------|------|
| 渲染 | three ^0.187.0（含 examples/jsm、WebGPU 后处理） |
| 前端 | Vue 3.5、Pinia 2.2、Vue Router 4（hash 路由）、Naive UI 2.39 |
| 桌面 | Electron ^36.0.0（主进程 commonjs，vite 打包） |
| 语言 | TypeScript ^5.6.3（注释统一中文） |
| 数据校验 | zod（`@scene/shared` 中的场景 schema） |
| 包管理 | pnpm workspace（`packageManager: pnpm@10.7.0`） |

## 仓库结构

```
.
├── packages
│   ├── shared              # @scene/shared：纯数据 / 拓扑层，不依赖 three
│   │   └── src
│   │       ├── types       # scene / op / events / ipc / resources
│   │       ├── constants.ts / defaults.ts / schema.ts
│   │       ├── roadProfile.ts    # 道路剖面配置
│   │       ├── roadNetwork.ts    # 路网拓扑（节点 + 边）
│   │       └── op.ts             # EditorAction 应用 / 反转
│   ├── scene-sdk           # @scene/sdk：Three.js 渲染核心，提供 view / editor 两个入口
│   │   └── src
│   │       ├── core / scene / view / editor / library
│   │       ├── components   # building / vegetation / furniture / road / parametric / utils
│   │       └── resources    # 内置资源清单
│   ├── editor              # @scene/editor：Vue3 编辑器 UI
│   │   └── src
│   │       ├── views        # Login / Home / Editor
│   │       ├── components   # 视口、场景树、属性面板、资源面板、材质/地形/标签等
│   │       ├── stores       # project（核心）/ ui / auth
│   │       ├── services     # desktop IPC 门面、history、library、assets…
│   │       └── router
│   ├── desktop             # @scene/desktop：Electron 主进程
│   │   └── src
│   │       ├── main.ts / preload.ts
│   │       ├── ipc            # project / asset / preview / thumbnail / dialog / log
│   │       ├── preview        # 预览服务、预览窗口、构建
│   │       └── assets         # asset:// 协议与资产存储
│   └── preview-template    # @scene/preview-template：独立预览页
├── demo                    # 参考实现（道路方案、传送带分叉、WebGPU 水体等）
└── pnpm-workspace.yaml
```

依赖方向：

```
@scene/shared  ← 纯数据，被所有人依赖
     ↑
@scene/sdk     ← 依赖 shared + three(peer)
     ↑
@scene/editor  ← 依赖 sdk + shared + vue 生态
@scene/preview-template ← 依赖 sdk/view
@scene/desktop ← 依赖 shared（主进程），加载 editor/dist 产物
```

## 环境要求

- Node.js >= 18
- pnpm 10.x（建议通过 `corepack enable` 或 `npm i -g pnpm@10` 安装）

仓库根目录的 [.npmrc](.npmrc) 已配置国内镜像（registry、electron、electron-builder 二进制），国内网络可直接安装。

## 快速开始

```bash
pnpm install        # 安装全部 workspace 依赖
pnpm dev            # 并行启动 editor(vite) + desktop(electron)
```

`pnpm dev` 会先等待 `http://127.0.0.1:5173` 就绪，再启动 Electron 加载该 dev 地址。

只调试其中一端：

```bash
pnpm dev:editor     # 仅启动编辑器前端（127.0.0.1:5173）
pnpm dev:desktop    # 仅启动 Electron 主进程
```

编辑器前端在纯浏览器环境打开时会自动回退到 `localStorage` 实现的本地 API，便于不启动桌面壳调试 UI。

## 构建与打包

```bash
pnpm build          # sdk → preview-template → editor → desktop 依次构建
pnpm build:exe      # 构建并打包 Electron 安装程序
pnpm typecheck      # 全包类型检查（pnpm -r typecheck）
```

单包命令：

```bash
pnpm build:sdk
pnpm build:editor
pnpm build:preview
pnpm build:desktop
```

> 注意：`@scene/editor` 通过 `@scene/sdk` 的 `dist` 产物消费类型与代码。修改 `packages/shared` 或 `packages/scene-sdk` 后，需要重新执行 `pnpm build:sdk`，编辑器才能拿到最新产物。

## 架构说明

### 编辑器与 SDK 的职责边界

- `@scene/editor`：UI、场景 JSON 编辑、历史 / 撤销、文件读写（通过 IPC）
- `@scene/sdk`：3D 渲染、几何重建、拾取 / 相机 / 地形笔刷 / 绘制预览

编辑器通过 `createEditor`（`@scene/sdk/editor`）获得 `SceneSDK` 实例，挂载到视口容器；UI 与 SDK 之间不直接互相修改，而是通过 Pinia store（`project`）与 `EditorAction` 事件同步。

### 核心数据流

场景数据序列化为 `SceneJSON`（`version=4`）：模型列表 + 材质列表 + 地形 + 全局配置。

一次编辑操作的闭环：

```
生成 EditorAction → 应用到 SceneJSON → 记录历史 → syncAction 同步到 SDK（重建几何 / 更新状态）
```

`services/history.ts` 维护撤销 / 重做栈，`shared/op.ts` 提供 `applyEditorAction` 与 `invertEditorAction`。

路网模型采用「单模型 + `props.network` 存节点 / 边」的结构，几何在渲染时重建，因此道路绘制只需更新网络数据并触发一次 `model.update`。

### 进程通信

- 渲染进程通过 `preload.ts` 暴露的 `window.sceneApi` 调用主进程能力，类型定义在 `shared/types/ipc.ts`。
- 主进程注册自定义 `asset://` 协议供渲染进程访问本地资产文件。
- `editor/services/desktop.ts` 负责统一封装 IPC 调用并处理 `IpcResult`，浏览器环境自动回退到本地实现。

## 键盘快捷键

| 快捷键 | 功能 |
|--------|------|
| `Q` / `W` / `E` / `R` | 切换 选择 / 移动 / 旋转 / 缩放 工具 |
| `F` | 聚焦选中对象 |
| `Delete` / `Backspace` | 删除选中模型 |
| `Esc` | 退出地形编辑 / 取消选中 |
| `Ctrl+Z` | 撤销 |
| `Ctrl+Shift+Z` 或 `Ctrl+Y` | 重做 |
| `Ctrl+S` | 保存工程 |

## 开发约定

- 代码注释统一使用中文，不使用 emoji。
- 类型定义集中在 `@scene/shared`，SDK 与 editor 通过它共享类型。
- 组件类模型采用「参数化生成」模式：由 `SceneModel.params / props / resourceId` 驱动几何重建。
- 公共几何 / 工具优先复用 `packages/scene-sdk/src/components/utils` 中的已有实现。
- 阅读代码请以 `packages/<pkg>/src` 下源码为准，不要修改 `node_modules` 中的 workspace 符号链接副本。