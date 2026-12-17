import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF, GLTFParser, GLTFLoaderPlugin } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

export const DRACO_DECODER_PATH = 'https://www.gstatic.com/draco/v1/decoders/';

export const SUPPORTED_MODEL_EXTS = ['.glb', '.gltf', '.obj'];

const SPECULAR_GLOSSINESS = 'KHR_materials_pbrSpecularGlossiness';

interface SpecularGlossinessDef {
  diffuseFactor?: number[];
  diffuseTexture?: {
    index: number;
    texCoord?: number;
    extensions?: Record<string, unknown>;
  };
  glossinessFactor?: number;
}

class SpecularGlossinessPlugin implements GLTFLoaderPlugin {
  readonly name = SPECULAR_GLOSSINESS;

  constructor(private readonly parser: GLTFParser) {}

  getMaterialType(materialIndex: number): typeof THREE.MeshStandardMaterial | null {
    return this.definition(materialIndex) ? THREE.MeshStandardMaterial : null;
  }

  extendMaterialParams(
    materialIndex: number,
    materialParams: Record<string, unknown>,
  ): Promise<void> {
    const def = this.definition(materialIndex);
    if (!def) return Promise.resolve();

    const diffuse = def.diffuseFactor ?? [1, 1, 1, 1];
    materialParams.color = new THREE.Color(diffuse[0], diffuse[1], diffuse[2]);

    const opacity = diffuse[3] ?? 1;
    materialParams.opacity = opacity;
    if (opacity < 1) materialParams.transparent = true;

    materialParams.metalness = 0;
    materialParams.roughness = THREE.MathUtils.clamp(
      1 - (def.glossinessFactor ?? 1),
      0.15,
      1,
    );

    if (!def.diffuseTexture) return Promise.resolve();

    return this.parser
      .assignTexture(materialParams, 'map', def.diffuseTexture, THREE.SRGBColorSpace)
      .then(() => undefined);
  }

  private definition(materialIndex: number): SpecularGlossinessDef | null {
    const material = this.parser.json?.materials?.[materialIndex];
    const extension = material?.extensions?.[SPECULAR_GLOSSINESS] as
      | SpecularGlossinessDef
      | undefined;
    return extension ?? null;
  }
}

let dracoLoader: DRACOLoader | null = null;

function getDracoLoader(): DRACOLoader {
  if (!dracoLoader) {
    dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(DRACO_DECODER_PATH);
  }
  return dracoLoader;
}

export function createGLTFLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  loader.setDRACOLoader(getDracoLoader());
  loader.register((parser) => new SpecularGlossinessPlugin(parser));
  return loader;
}

export async function loadModelObject(url: string, ext: string): Promise<THREE.Object3D> {
  const normalizedExt = ext.toLowerCase();

  if (normalizedExt === '.glb' || normalizedExt === '.gltf') {
    const gltf = await new Promise<GLTF>((resolve, reject) => {
      createGLTFLoader().load(
        url,
        (result) => resolve(result),
        undefined,
        (reason) =>
          reject(
            new Error(
              `模型解析失败：${(reason as unknown as Error)?.message ?? '格式不正确'}`,
            ),
          ),
      );
    });
    return gltf.scene;
  }

  if (normalizedExt === '.obj') {
    return new Promise<THREE.Object3D>((resolve, reject) => {
      new OBJLoader().load(
        url,
        (object) => resolve(object),
        undefined,
        (reason) =>
          reject(
            new Error(
              `模型解析失败：${(reason as unknown as Error)?.message ?? '格式不正确'}`,
            ),
          ),
      );
    });
  }

  throw new Error(
    `暂不支持 ${normalizedExt || '该格式'} 的在线预览，请使用 glb / gltf / obj 模型`,
  );
}