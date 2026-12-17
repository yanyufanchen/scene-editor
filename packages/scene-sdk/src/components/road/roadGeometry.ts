/**
 * 道路几何工具兼容入口。
 *
 * 低层剖面扫掠与路径采样统一实现在 `roadPlotBuilder`，
 * 这里保留 `roadGeometry` 命名以服务 SceneSDK 的道路 / 人行道绘制预览。
 */
export {
  buildEdgeGeometry,
  buildPathSamples,
  pathFrames,
} from './roadPlotBuilder';