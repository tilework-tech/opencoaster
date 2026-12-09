import type { Atmosphere, Rgb } from './night-lighting';

/**
 * Shared look of open water in the isometric park view (lakes, rivers, terrace pools and the
 * top of Aquarium tanks) for the WebGL2 shader and the Canvas2D painter.
 *
 * The surface is lit in view space: `x` and `y` are view tile axes (screen right-down and
 * left-down) and `z` is up. The camera looks down at the classic 2:1 dimetric angle and the sun
 * stays fixed at the upper left of the screen in every rotation, matching `terrainLightFactor`.
 */

/** Unit vector from the water toward the camera. */
export const WATER_VIEW_DIR = [0.6124, 0.6124, 0.5] as const;
/** Unit vector from the water toward the sun (upper left on screen, about 45 degrees high). */
export const WATER_SUN_DIR = [-0.5755, 0.397, 0.7146] as const;
/**
 * Normal a wave facet needs to flash the sun at the camera. The true half vector needs very
 * steep facets for a sun to the side, so glints use a normal leaned a little toward the sun's
 * compass direction: ripple faces turned to the upper left sparkle, as they would on a choppy lake.
 */
export const WATER_GLINT_NORMAL = (() => {
  const lean = 0.26 / Math.hypot(WATER_SUN_DIR[0], WATER_SUN_DIR[1]);
  const x = WATER_SUN_DIR[0] * lean;
  const y = WATER_SUN_DIR[1] * lean;
  const len = Math.hypot(x, y, 1);
  return [x / len, y / len, 1 / len] as const;
})();

/** Earthy low-chroma water body colours (0..1). */
export const WATER_DEEP = [0.2, 0.29, 0.295] as const;
export const WATER_MID = [0.27, 0.37, 0.365] as const;
export const WATER_SHALLOW = [0.3, 0.39, 0.36] as const;
export const WATER_FOAM = [0.82, 0.84, 0.8] as const;
/** Day sky colour seen reflected in the surface, before the scene tint is applied. */
export const WATER_DAY_SKY = [0.56, 0.64, 0.66] as const;
export const WATER_DAY_SUN = [1.0, 0.96, 0.86] as const;

/** Lake bed tone where terrain lies under water (multiplies the terrain texture). */
export const WATER_BED_TINT = [0.8, 0.8, 0.7] as const;

export interface WaterSkyLight {
  /** Reflected sky colour, 0..1. */
  sky: [number, number, number];
  /** Specular sun colour scaled by strength, 0..1+. */
  sun: [number, number, number];
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/**
 * Reflected sky and sun colours for the time of day. The whole scene is later multiplied by
 * `atmosphere.tint`, so this only adds what the reflection shows beyond that: the upper sky's
 * hue (`tintTop` relative to `tint`) and a sun that fades out at dusk and night.
 */
export function waterSkyLight(atmosphere: Atmosphere): WaterSkyLight {
  const tint: Rgb = atmosphere.tint;
  const top: Rgb = atmosphere.tintTop ?? tint;
  const sky: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const ratio = Math.max(0.55, Math.min(1.6, (top[c]! + 8) / (tint[c]! + 8)));
    sky[c] = clamp01(WATER_DAY_SKY[c]! * ratio);
  }
  const sunStrength = 1 - clamp01(atmosphere.light * 1.25);
  const tintLum = (tint[0] + tint[1] + tint[2]) / (3 * 255);
  const sun: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) sun[c] = WATER_DAY_SUN[c]! * sunStrength * Math.min(1, tintLum + 0.2);
  return { sky, sun };
}

const glslVec3 = (v: readonly number[]): string =>
  `vec3(${v.map((n) => (Number.isInteger(n) ? n.toFixed(1) : n.toFixed(5))).join(', ')})`;

/**
 * GLSL helpers for the water surface. Needs the `uWaterSky` / `uWaterSun` uniforms.
 */
export const WATER_LOOK_GLSL = `
float waterHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 waterNoised(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 du = 6.0 * f * (1.0 - f);
  float a = waterHash2(i);
  float b = waterHash2(i + vec2(1.0, 0.0));
  float c = waterHash2(i + vec2(0.0, 1.0));
  float d = waterHash2(i + vec2(1.0, 1.0));
  float k1 = b - a;
  float k2 = c - a;
  float k4 = a - b - c + d;
  return vec3(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y, du * vec2(k1 + k4 * u.y, k2 + k4 * u.x));
}
// Surface slope (dh/dx, dh/dy) in view tile units. Wind ripples run as long, thin streaks along
// the screen horizontal (view axis x - y) and travel toward the viewer; a slow swell and a noise
// warp keep any two patches of a lake from matching.
vec2 waterSlope(vec2 p, float t) {
  vec2 ca = vec2(p.x - p.y, p.x + p.y) * 0.7071;
  float warp = sin(ca.x * 0.53 + ca.y * 0.19 + t * 0.05) * 1.3;
  float phase = ca.y * 2.3 - t * 0.5 + warp * 1.4;
  vec2 gca = vec2(0.0, 2.3 * 0.034 * cos(phase));
  vec3 r1 = waterNoised(ca * vec2(1.1, 4.2) + vec2(t * 0.05, -t * 0.42) + warp * 0.8);
  gca += r1.yz * vec2(1.1, 4.2) * 0.021;
  // The fine octave only where it is bigger than a pixel.
  float fine = 1.0 - smoothstep(0.06, 0.1, fwidth(ca.y));
  if (fine > 0.0) {
    float b1 = ca.y * 10.5 + ca.x * 1.7 - t * 0.9 + r1.x * 5.0 + warp;
    gca += vec2(1.7, 10.5) * cos(b1) * (0.0055 * fine);
  }
  return vec2(gca.x + gca.y, gca.y - gca.x) * 0.7071;
}
struct WaterLight {
  vec3 colour;
  float alpha;
};
// Lit water over a body colour: sky reflection (Fresnel), sun glints on facets turned toward the
// sun, and a soft diffuse swell. depthMix 0 = shallow (bed visible), 1 = deep.
WaterLight waterLight(vec2 p, float t, vec3 body, float depthMix, float strength) {
  vec2 g = waterSlope(p, t) * strength;
  vec3 n = normalize(vec3(-g, 1.0));
  const vec3 viewDir = ${glslVec3(WATER_VIEW_DIR)};
  const vec3 glintN = ${glslVec3(WATER_GLINT_NORMAL)};
  float ndv = clamp(dot(n, viewDir), 0.0, 1.0);
  float m = 1.0 - ndv;
  float m2 = m * m;
  float fresnel = 0.04 + 0.96 * m2 * m2 * m;
  float reflectMix = clamp(fresnel * 2.4, 0.0, 0.55);
  vec3 col = mix(body, uWaterSky, reflectMix);
  float facing = clamp(dot(n, glintN), 0.0, 1.0);
  float spark = 0.0;
  if (facing > 0.971) {
    // Short horizontal glints that flash and fade on facets facing the sun.
    vec2 gp = vec2(p.x - p.y, p.x + p.y) * vec2(4.0, 13.0);
    vec2 cell = floor(gp);
    float seed = waterHash2(cell);
    float life = fract(seed * 7.13 + t * (0.18 + seed * 0.3));
    vec2 off = fract(vec2(seed * 13.7, seed * 29.3)) * 0.5 + 0.25;
    vec2 dd = (fract(gp) - off) * vec2(2.6, 2.0);
    spark = step(0.78, seed) * exp(-dot(dd, dd) * 12.0) * smoothstep(0.5, 0.15, abs(life - 0.5))
      * smoothstep(0.971, 0.986, facing) * 1.4;
    spark += smoothstep(0.986, 0.997, facing) * 0.6;
  }
  col += uWaterSun * spark * 0.75;
  float alpha = mix(0.66, 0.97, depthMix);
  alpha = max(alpha, reflectMix * 1.3);
  alpha = max(alpha, clamp(spark, 0.0, 1.0));
  return WaterLight(col, clamp(alpha, 0.0, 1.0));
}
// Cheap bed caustics: ridged, drifting value noise that forms a loose web of light.
float waterBedCaustic(vec2 p, float t) {
  vec2 q = p * 2.4 + vec2(sin(p.y * 1.7 + t * 0.4), sin(p.x * 1.9 - t * 0.35)) * 0.5;
  float ridge = 1.0 - abs(waterNoised(q + vec2(t * 0.06, t * 0.05)).x * 2.0 - 1.0);
  return ridge * ridge * ridge * ridge;
}
// Broken, drifting shoreline foam: band is 1 at the waterline and 0 a short way out.
float waterFoam(vec2 p, float t, float band) {
  if (band < 0.02) return 0.0;
  vec2 ca = vec2(p.x - p.y, p.x + p.y) * 0.7071;
  float lace = waterNoised(ca * vec2(5.0, 9.0) + vec2(t * 0.09, -t * 0.12)).x;
  lace = lace * 0.7 + waterNoised(ca * vec2(11.0, 19.0) - vec2(t * 0.13, t * 0.05)).x * 0.5;
  return smoothstep(0.6, 0.95, band * (0.5 + lace));
}
`;

export const WATER_FOAM_GLSL = glslVec3(WATER_FOAM);
export const WATER_DEEP_GLSL = glslVec3(WATER_DEEP);
export const WATER_MID_GLSL = glslVec3(WATER_MID);
export const WATER_SHALLOW_GLSL = glslVec3(WATER_SHALLOW);
export const WATER_BED_TINT_GLSL = glslVec3(WATER_BED_TINT);
