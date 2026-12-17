import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { ViewHelper } from 'three/examples/jsm/helpers/ViewHelper.js';

/**
 * 极坐标轴辅助控制器（右上角方向指示器）。
 *
 * 封装 three.js 的 ViewHelper，参考 threejsEditor 的用法：
 * - 在视口右上角绘制 X/Y/Z 坐标轴方向指示。
 * - 点击指示器上的轴或轴端点，可将相机平滑旋转到对应正交视角。
 * - 动画期间由外部配合禁用 OrbitControls，结束后自动恢复。
 */
export class ViewerHelper {
  private readonly helper: ViewHelper;
  private readonly renderer: WebGPURenderer;
  private visible = true;

  constructor(camera: THREE.Camera, renderer: WebGPURenderer, domElement: HTMLElement) {
    this.renderer = renderer;
    this.helper = new ViewHelper(camera, domElement);
    this.helper.setLabels('X', 'Y', 'Z');
  }

  get animating(): boolean {
    return this.helper.animating;
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
  }

  setCenter(center: THREE.Vector3): void {
    this.helper.center.copy(center);
  }

  /** 每帧调用：推进视角动画并在主渲染后绘制方向指示器。 */
  render(delta: number): void {
    if (!this.visible) return;
    if (this.helper.animating) this.helper.update(delta);

    const renderer = this.renderer;
    const autoClear = renderer.autoClear;
    const toneMapping = renderer.toneMapping;
    const outputColorSpace = renderer.outputColorSpace;

    // WebGPU 下若开启色调映射/输出色彩空间转换，renderer.render() 会先写入内部
    // framebuffer target，再用全屏 quad 覆盖整块画布。叠加渲染时这块 target 是空的，
    // 于是整个视口被清成黑屏。这里与 RenderPipeline 内部做法一致，临时关闭两者，
    // 让指示器直接叠加到已渲染好的画布上。
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.ColorManagement.workingColorSpace;
    renderer.autoClear = false;
    this.helper.render(renderer as unknown as THREE.WebGLRenderer);
    renderer.autoClear = autoClear;
    renderer.outputColorSpace = outputColorSpace;
    renderer.toneMapping = toneMapping;
  }

  /** 处理指针按下事件，命中指示器时返回 true 并启动视角动画。 */
  handleClick(event: MouseEvent): boolean {
    if (!this.visible) return false;
    return this.helper.handleClick(event);
  }

  dispose(): void {
    this.helper.dispose();
  }
}