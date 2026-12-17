import * as THREE from 'three';
import type { SunSettings } from '@scene/shared';

export interface SunState {
  /** 太阳方向（单位向量，指向太阳）。 */
  direction: THREE.Vector3;
  /** 方位角（度，自北顺时针）。 */
  azimuth: number;
  /** 高度角（度）。 */
  elevation: number;
  /** 高度角正弦值，用于昼夜判定。 */
  sinElevation: number;
  /** 白昼程度：0 表示完全黑夜，1 表示太阳接近天顶。 */
  daylight: number;
  /** 黑夜程度：0 表示白昼，1 表示完全黑夜。 */
  night: number;
  /** 太阳光颜色（随高度角从暖橙渐变到正午白）。 */
  lightColor: THREE.Color;
  /** 太阳光强度（已按高度角衰减）。 */
  lightIntensity: number;
}

/**
 * 由一天中的时间推导太阳方向（移植自 tidewater 的 sunDirectionFromTime）。
 * @param hours 0~24 小时
 * @param latitudeDeg 纬度（默认 24°，与 tidewater 一致）
 * @param declinationDeg 赤纬（默认 6°）
 */
export function sunDirectionFromTime(
  hours: number,
  latitudeDeg = 24,
  declinationDeg = 6,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  const phi = THREE.MathUtils.degToRad(latitudeDeg);
  const declination = THREE.MathUtils.degToRad(declinationDeg);
  const hourAngle = THREE.MathUtils.degToRad((hours - 12) * 15);
  const east = -Math.cos(declination) * Math.sin(hourAngle);
  const north =
    Math.cos(phi) * Math.sin(declination) -
    Math.sin(phi) * Math.cos(declination) * Math.cos(hourAngle);
  const up =
    Math.sin(phi) * Math.sin(declination) +
    Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle);
  return out.set(east, up, -north).normalize();
}

const SUN_COLOR_STOPS: { at: number; color: string }[] = [
  { at: -0.14, color: '#ff5a1c' },
  { at: -0.04, color: '#ff7430' },
  { at: 0.04, color: '#ff9a4d' },
  { at: 0.14, color: '#ffbe7d' },
  { at: 0.3, color: '#ffdcb4' },
  { at: 0.55, color: '#fff1dc' },
  { at: 1.0, color: '#fffaf2' },
];

const NIGHT_LIGHT_COLOR = new THREE.Color('#7f9dc9');

function sampleSunColor(sinElevation: number, out: THREE.Color): THREE.Color {
  const value = THREE.MathUtils.clamp(sinElevation, SUN_COLOR_STOPS[0].at, 1);
  let index = 0;
  for (let i = 0; i < SUN_COLOR_STOPS.length - 1; i += 1) {
    if (value >= SUN_COLOR_STOPS[i].at) index = i;
  }
  const lower = SUN_COLOR_STOPS[index];
  const upper = SUN_COLOR_STOPS[Math.min(index + 1, SUN_COLOR_STOPS.length - 1)];
  const span = Math.max(upper.at - lower.at, 1e-4);
  const t = THREE.MathUtils.clamp((value - lower.at) / span, 0, 1);
  return out.set(lower.color).lerp(new THREE.Color(upper.color), t);
}

/** 由太阳配置推导完整的光照状态（方向 / 颜色 / 强度 / 昼夜系数）。 */
export function resolveSunState(sun: SunSettings, out?: SunState): SunState {
  const state: SunState = out ?? {
    direction: new THREE.Vector3(),
    azimuth: 0,
    elevation: 0,
    sinElevation: 0,
    daylight: 0,
    night: 0,
    lightColor: new THREE.Color(),
    lightIntensity: 0,
  };

  const hours = Number.isFinite(sun.timeOfDay) ? sun.timeOfDay : 12;
  sunDirectionFromTime(THREE.MathUtils.clamp(hours, 0, 24), 24, 6, state.direction);

  const sinElevation = THREE.MathUtils.clamp(state.direction.y, -1, 1);
  state.sinElevation = sinElevation;
  state.elevation = THREE.MathUtils.radToDeg(Math.asin(sinElevation));
  state.azimuth =
    (THREE.MathUtils.radToDeg(Math.atan2(state.direction.x, -state.direction.z)) + 360) % 360;
  state.daylight = THREE.MathUtils.smoothstep(sinElevation, -0.08, 0.14);
  state.night = 1 - THREE.MathUtils.smoothstep(sinElevation, -0.16, 0.02);

  sampleSunColor(sinElevation, state.lightColor);
  state.lightColor.lerp(NIGHT_LIGHT_COLOR, state.night * 0.85);

  const altitude = Math.max(sinElevation, 0);
  const falloff = Math.pow(altitude, 0.45);
  state.lightIntensity = sun.intensity * (falloff + state.night * 0.06);
  return state;
}