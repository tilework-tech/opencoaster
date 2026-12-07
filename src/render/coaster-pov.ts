import type { Snapshot } from '../worker/snapshot';
import {
  buildAllPovTracksFromSnapshot,
  isSplashCapableRide,
  isWaterChannelRide,
  PovWaterSplashDetector,
  trackLayoutFingerprint,
} from './coaster-pov-camera';
import type { PovCameraFrame, PovTrackSpline, Vec3 } from './coaster-pov-camera';
import {
  BILLBOARD_VERTEX_STRIDE,
  buildAllTracksMesh,
  buildDynamicCarsAndCockpitMesh,
  buildPathsMesh,
  buildTerrainMesh,
  buildWaterMesh,
  collectPovBillboards,
  collectPovLights,
  defaultTrackColors,
  LIT_VERTEX_STRIDE,
  pathsLayoutFingerprint,
  PovMaterial,
  terrainHeightAt3D,
  terrainLayoutFingerprint,
} from './coaster-pov-mesh';
import type { LitMeshData, PovLightPoint, WaterMeshData } from './coaster-pov-mesh';
import type { PovWorldModelProvider } from './coaster-pov-models';
import type { MapData } from './renderer';
import type { SpritePages } from './sprite-pages';

let cachedModelsModule: PovWorldModelProvider | null = null;
let pendingModelsPromise: Promise<PovWorldModelProvider> | null = null;

function loadPovWorldModels(): Promise<PovWorldModelProvider> {
  if (cachedModelsModule) return Promise.resolve(cachedModelsModule);
  if (!pendingModelsPromise) {
    pendingModelsPromise = import('./coaster-pov-models').then((mod) => {
      cachedModelsModule = mod.povWorldModels;
      return cachedModelsModule;
    });
  }
  return pendingModelsPromise;
}

export type PovLightingPreset = 'day' | 'golden-hour';

export interface PovRenderParams {
  snapshot: Snapshot;
  map: MapData;
  pages: SpritePages;
  frame: PovCameraFrame;
  activeSpline: PovTrackSpline | null;
  activeLeadCarRowIndex: number;
  lighting: PovLightingPreset;
  showCarOverlay: boolean;
  timeSec: number;
  onSplash?: (intensity: number) => void;
}

const FOV_Y_RAD = (68 * Math.PI) / 180;
export const POV_NEAR_PLANE = 0.035;
const NEAR_PLANE = POV_NEAR_PLANE;
const FAR_PLANE = 340;
const SHADOW_MAP_SIZE = 512;
const SHADOW_ORTHO_RADIUS = 36;

/** Builds column-major 4x4 perspective projection matrix. */
function perspectiveMat4(fovY: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovY * 0.5);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / Math.max(0.1, aspect),
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) * nf,
    -1,
    0,
    0,
    2 * far * near * nf,
    0,
  ]);
}

/** Builds column-major 4x4 orthographic projection matrix for directional sun shadow mapping. */
function orthoMat4(
  left: number,
  right: number,
  bottom: number,
  top: number,
  near: number,
  far: number,
): Float32Array {
  const rl = 1 / (right - left);
  const tb = 1 / (top - bottom);
  const fn = 1 / (far - near);
  return new Float32Array([
    2 * rl,
    0,
    0,
    0,
    0,
    2 * tb,
    0,
    0,
    0,
    0,
    -2 * fn,
    0,
    -(right + left) * rl,
    -(top + bottom) * tb,
    -(far + near) * fn,
    1,
  ]);
}

/** Builds column-major 4x4 OpenGL view matrix from orthonormal (right, up, forward) and eye. */
function viewMat4(eye: Vec3, right: Vec3, up: Vec3, forward: Vec3): Float32Array {
  const bx = -forward.x;
  const by = -forward.y;
  const bz = -forward.z;
  return new Float32Array([
    right.x,
    up.x,
    bx,
    0,
    right.y,
    up.y,
    by,
    0,
    right.z,
    up.z,
    bz,
    0,
    -(right.x * eye.x + right.y * eye.y + right.z * eye.z),
    -(up.x * eye.x + up.y * eye.y + up.z * eye.z),
    -(bx * eye.x + by * eye.y + bz * eye.z),
    1,
  ]);
}

function multiplyMat4(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4]!;
    const b1 = b[col * 4 + 1]!;
    const b2 = b[col * 4 + 2]!;
    const b3 = b[col * 4 + 3]!;
    out[col * 4] = a[0]! * b0 + a[4]! * b1 + a[8]! * b2 + a[12]! * b3;
    out[col * 4 + 1] = a[1]! * b0 + a[5]! * b1 + a[9]! * b2 + a[13]! * b3;
    out[col * 4 + 2] = a[2]! * b0 + a[6]! * b1 + a[10]! * b2 + a[14]! * b3;
    out[col * 4 + 3] = a[3]! * b0 + a[7]! * b1 + a[11]! * b2 + a[15]! * b3;
  }
  return out;
}

/** Builds a texel-snapped directional sun shadow ViewProj matrix focused ahead of the rider camera. */
function buildSunShadowViewProj(eye: Vec3, camForward: Vec3, golden: number): Float32Array {
  // Match exact shader sun direction (points FROM scene TOWARD sun)
  const rawLx = 0.55 * (1 - golden) + -0.74 * golden;
  const rawLy = 0.68 * (1 - golden) + 0.19 * golden;
  const rawLz = -0.48 * (1 - golden) + -0.66 * golden;
  const lLen = Math.hypot(rawLx, rawLy, rawLz) || 1;
  const lx = rawLx / lLen;
  const ly = rawLy / lLen;
  const lz = rawLz / lLen;

  // Light looks FROM sun TOWARD scene (-L)
  const fwd: Vec3 = { x: -lx, y: -ly, z: -lz };
  // Right = normalize(fwd x (0, 1, 0))
  const rx0 = -fwd.z;
  const rz0 = fwd.x;
  const rLen = Math.hypot(rx0, rz0) || 1;
  const right: Vec3 = { x: rx0 / rLen, y: 0, z: rz0 / rLen };
  // Up = right x fwd
  const up: Vec3 = {
    x: right.y * fwd.z - right.z * fwd.y,
    y: right.z * fwd.x - right.x * fwd.z,
    z: right.x * fwd.y - right.y * fwd.x,
  };

  // Focus shadow box ahead of the rider so nearby tracks, trees, stations & supports cast razor-crisp shadows
  const hLen = Math.hypot(camForward.x, camForward.z) || 1;
  const rawCx = eye.x + (camForward.x / hLen) * 16;
  const rawCy = Math.max(0.5, eye.y * 0.45);
  const rawCz = eye.z + (camForward.z / hLen) * 16;

  // Snap center in light space to shadow texel grid so shadows stay rock-solid during camera motion!
  const texelWorld = (SHADOW_ORTHO_RADIUS * 2) / SHADOW_MAP_SIZE;
  const lsX =
    Math.round((rawCx * right.x + rawCy * right.y + rawCz * right.z) / texelWorld) * texelWorld;
  const lsY = Math.round((rawCx * up.x + rawCy * up.y + rawCz * up.z) / texelWorld) * texelWorld;
  const lsZ = rawCx * fwd.x + rawCy * fwd.y + rawCz * fwd.z;
  const cx = right.x * lsX + up.x * lsY + fwd.x * lsZ;
  const cy = right.y * lsX + up.y * lsY + fwd.y * lsZ;
  const cz = right.z * lsX + up.z * lsY + fwd.z * lsZ;

  const lightEye: Vec3 = { x: cx + lx * 55, y: cy + ly * 55, z: cz + lz * 55 };
  const lightView = viewMat4(lightEye, right, up, fwd);
  const lightProj = orthoMat4(
    -SHADOW_ORTHO_RADIUS,
    SHADOW_ORTHO_RADIUS,
    -SHADOW_ORTHO_RADIUS,
    SHADOW_ORTHO_RADIUS,
    4,
    130,
  );
  return multiplyMat4(lightProj, lightView);
}

// ============================================================================
// GLSL ES 3.00 SHADERS
// ============================================================================

const SHADOW_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uShadowViewProj;
void main() {
  gl_Position = uShadowViewProj * vec4(aPos, 1.0);
}`;

const SHADOW_FS = `#version 300 es
precision highp float;
void main() {}`;

const SKY_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vNdc;
void main() {
  vec2 p = POS[gl_VertexID];
  vNdc = p;
  gl_Position = vec4(p, 0.99999, 1.0);
}`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uAspect;
uniform float uTanHalfFov;
uniform float uGolden;
uniform float uTime;
out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm3(vec2 p) {
  float v = 0.0;
  float amp = 0.56;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += amp * noise2(p);
    p = rot * p * 2.08 + vec2(11.3, 7.1);
    amp *= 0.48;
  }
  return v;
}

float fbm2(vec2 p) {
  return noise2(p) * 0.66 + noise2(p * 2.13 + vec2(7.4, -5.2)) * 0.34;
}

void main() {
  vec3 rd = normalize(
    uCamForward +
    uCamRight * (vNdc.x * uAspect * uTanHalfFov) +
    uCamUp * (vNdc.y * uTanHalfFov)
  );
  float elev = clamp(rd.y, -0.35, 1.0);

  // RCT3 sunlit summer sky: crisp cobalt zenith -> clear azure mid -> warm luminous pale horizon
  vec3 dayZenith = vec3(0.08, 0.34, 0.78);
  vec3 dayMid = vec3(0.28, 0.62, 0.94);
  vec3 dayHorizon = vec3(0.84, 0.93, 0.99);
  vec3 daySky = mix(dayHorizon, dayMid, smoothstep(0.0, 0.28, max(0.0, elev)));
  daySky = mix(daySky, dayZenith, smoothstep(0.22, 0.84, max(0.0, elev)));

  // Golden Hour palette (deep twilight indigo -> dusky rose-plum -> fiery coral -> liquid gold)
  vec3 ghZenith = vec3(0.07, 0.09, 0.25);
  vec3 ghUpper = vec3(0.35, 0.16, 0.36);
  vec3 ghMid = vec3(0.92, 0.38, 0.20);
  vec3 ghHorizon = vec3(1.00, 0.78, 0.42);
  vec3 ghSky = mix(ghHorizon, ghMid, smoothstep(0.0, 0.17, max(0.0, elev)));
  ghSky = mix(ghSky, ghUpper, smoothstep(0.14, 0.42, max(0.0, elev)));
  ghSky = mix(ghSky, ghZenith, smoothstep(0.36, 0.82, max(0.0, elev)));

  vec3 sunDayDir = normalize(vec3(0.55, 0.68, -0.48));
  vec3 sunGhDir = normalize(vec3(-0.74, 0.145, -0.66));
  vec3 sunDir = normalize(mix(sunDayDir, sunGhDir, uGolden));

  vec3 sky = mix(daySky, ghSky, uGolden);

  // Subtle warm atmospheric scatter band hugging the daytime horizon
  float horizBand = exp(-max(0.0, elev) * 9.5);
  float sunDot = max(0.0, dot(rd, sunDir));
  sky += mix(vec3(0.10, 0.09, 0.04) * horizBand * (0.4 + 0.6 * sunDot), vec3(0.0), uGolden);

  // Solar scattering & crisp sun disc
  vec3 dayGlow = vec3(1.0, 0.96, 0.84) * (pow(sunDot, 14.0) * 0.20 + pow(sunDot, 320.0) * 1.05);
  vec3 ghGlow =
    vec3(1.0, 0.56, 0.22) * pow(sunDot, 5.0) * 0.48 +
    vec3(1.0, 0.84, 0.48) * pow(sunDot, 28.0) * 0.58 +
    vec3(1.0, 0.97, 0.84) * smoothstep(0.9985, 0.99945, sunDot) * 1.6;
  sky += mix(dayGlow, ghGlow, uGolden);

  // Dual-layer procedural clouds (high wispy cirrus + crisp sunlit volumetric cumulus puffs!)
  if (rd.y > 0.015) {
    float horizonFade = smoothstep(0.015, 0.16, rd.y);
    // Layer 1: High-altitude wispy cirrus streaks
    vec2 cirrusUv = rd.xz / (rd.y + 0.28) * vec2(1.4, 3.2) + vec2(uTime * 0.008, -uTime * 0.004);
    float warp = noise2(cirrusUv * 0.65);
    float cirrus = fbm2(cirrusUv + vec2(warp * 1.1, -warp * 0.55));
    float cirrusMask = smoothstep(0.56, 0.80, cirrus) * horizonFade * 0.40;
    vec3 cirrusCol = mix(vec3(0.95, 0.98, 1.0), vec3(1.0, 0.78, 0.52), uGolden);
    sky = mix(sky, cirrusCol, cirrusMask);

    // Layer 2: Crisp sculpted sunlit cumulus clouds with sun-offset volumetric base shading
    vec2 cumUv = rd.xz / (rd.y + 0.14) * 1.65 + vec2(uTime * 0.014, -uTime * 0.007);
    float baseShape = fbm3(cumUv);
    float puffDetail = fbm2(cumUv * 2.65 + vec2(4.2, -3.1));
    float density = baseShape * 0.72 + puffDetail * 0.28;
    float cumMask = smoothstep(0.52, 0.69, density) * horizonFade;

    if (cumMask > 0.01) {
      // Sample slightly toward sun ONLY inside visible cumulus pixels for crisp volumetric shading
      vec2 sunStep = sunDir.xz * 0.12;
      float sunSample = fbm3(cumUv + sunStep) * 0.72 + noise2((cumUv + sunStep) * 2.65 + vec2(4.2, -3.1)) * 0.28;
      float selfLit = clamp(0.54 + (density - sunSample) * 3.4 + (density - 0.54) * 1.1, 0.0, 1.0);

      vec3 dayCloudShade = vec3(0.66, 0.77, 0.89);
      vec3 dayCloudLit = vec3(1.0, 0.995, 0.97);
      vec3 dayCloud = mix(dayCloudShade, dayCloudLit, selfLit);

      vec3 ghCloudBase = mix(vec3(0.28, 0.14, 0.28), vec3(0.98, 0.50, 0.24), pow(sunDot, 2.0) * 0.8 + 0.25);
      vec3 ghCloudLit = mix(ghCloudBase, vec3(1.0, 0.88, 0.56), clamp(selfLit * 0.65 + pow(sunDot, 5.0) * 0.65, 0.0, 1.0));
      sky = mix(sky, mix(dayCloud, ghCloudLit, uGolden), cumMask * 0.92);
    }
  }

  // Soft pastoral horizon haze below eye horizon
  vec3 belowColor = mix(vec3(0.56, 0.68, 0.54), vec3(0.26, 0.16, 0.18), uGolden);
  sky = mix(belowColor, sky, smoothstep(-0.16, 0.01, rd.y));

  outColor = vec4(sky, 1.0);
}`;

const LIT_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aMat;

uniform mat4 uViewProj;
uniform mat4 uShadowViewProj;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out float vMat;
out vec4 vShadowPos;

void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  vColor = aColor;
  vMat = aMat;
  vShadowPos = uShadowViewProj * vec4(aPos + normalize(aNormal) * 0.055, 1.0);
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const LIT_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in float vMat;
in vec4 vShadowPos;

uniform vec3 uCamEye;
uniform float uGolden;
uniform float uTime;
uniform sampler2DShadow uShadowMap;
uniform float uShadowTexel;

out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.12);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float sampleShadow(vec4 sp, float dist) {
  vec3 proj = sp.xyz / max(0.0001, sp.w);
  proj = proj * 0.5 + 0.5;
  if (proj.x <= 0.01 || proj.x >= 0.99 || proj.y <= 0.01 || proj.y >= 0.99 || proj.z >= 0.998 || proj.z <= 0.001) {
    return 1.0;
  }
  float refZ = proj.z - 0.0020;
  float s;
  if (dist > 18.0) {
    // Hardware 2x2 bilinear PCF in a single tap at mid/far distance
    s = texture(uShadowMap, vec3(proj.xy, refZ));
  } else {
    float t = uShadowTexel * 0.72;
    s =
      texture(uShadowMap, vec3(proj.xy + vec2( t,  t), refZ)) * 0.5 +
      texture(uShadowMap, vec3(proj.xy + vec2(-t, -t), refZ)) * 0.5;
  }
  // Softly fade shadows near shadow-box edge so there is never a hard cutoff line
  float edge = max(abs(proj.x - 0.5), abs(proj.y - 0.5)) * 2.0;
  float fade = smoothstep(0.82, 0.98, edge);
  return mix(s, 1.0, fade);
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamEye - vWorldPos);
  float dist = length(uCamEye - vWorldPos);

  vec3 sunDayDir = normalize(vec3(0.55, 0.68, -0.48));
  vec3 sunGhDir = normalize(vec3(-0.74, 0.19, -0.66));
  vec3 L = normalize(mix(sunDayDir, sunGhDir, uGolden));

  vec3 albedo = vColor;
  bool isEmissive = (vMat > 6.5 && vMat < 7.5);
  bool isFoliage = (vMat > 7.5 && vMat < 8.5);
  bool isGlass = (vMat > 8.5 && vMat < 9.5);
  bool isMasonry = (vMat > 9.5 && vMat < 10.5);
  bool isPaint = (vMat > 10.5);

  // Orient double-sided procedural faces toward camera, but NEVER invert smooth foliage
  // crown normals into pitch-black underside slivers at grazing silhouettes!
  if (isFoliage) {
    N = normalize(vec3(N.x, max(N.y, -0.14), N.z));
  } else if (dot(N, V) < 0.0) {
    N = -N;
  }

  float detailFade = 1.0 - smoothstep(12.0, 42.0, dist);

  // Crisp multi-frequency procedural surface detail by material (fast organic noise — zero voxel blocks!)
  if (vMat < 0.5) {
    // Terrain: sunlit RCT3 meadow grass with warm sunlit patches, clover tufts & crisp close-up grass blades
    vec2 wp = vWorldPos.xz;
    float macroPatch =
      0.5 +
      0.30 * sin(wp.x * 0.24 + cos(wp.y * 0.19) * 1.4) +
      0.20 * cos(wp.y * 0.31 - sin(wp.x * 0.27) * 1.1);
    float midTuft = noise2(wp * 3.4);
    float bladeGrain = 0.0;
    if (detailFade > 0.01) {
      float fineBlade = noise2(wp * vec2(26.0, 29.0) + vec2(4.1, 2.7)) - 0.5;
      float microTuft = sin(wp.x * 42.0 + fineBlade * 6.0) * cos(wp.y * 39.0 - fineBlade * 5.0) * 0.22;
      bladeGrain = (fineBlade * 0.68 + microTuft) * detailFade;
    }
    float isGreenTurf = smoothstep(0.02, 0.12, albedo.g - max(albedo.r * 0.92, albedo.b));
    // Calibrate isometric turf to warm sunlit RCT3 meadow green (R/G ~ 0.72-0.78, zero cold blue-grey!)
    vec3 warmMeadow = albedo * mix(vec3(1.0), vec3(1.30, 1.13, 0.54), isGreenTurf * (1.0 - uGolden * 0.7));
    vec3 sunlitPatchCol = mix(warmMeadow * vec3(0.84, 0.90, 0.84), warmMeadow * vec3(1.18, 1.11, 0.78), clamp(macroPatch, 0.0, 1.0));
    albedo = mix(albedo, sunlitPatchCol, isGreenTurf);
    float microMod = (midTuft - 0.5) * 0.36 + bladeGrain;
    albedo *= (1.0 + microMod);
  } else if (vMat < 1.5) {
    // Cliff walls: crisp horizontal terracotta/rock geological strata & crevice shadows
    float layer = vWorldPos.y * 14.0 + sin(vWorldPos.x * 2.5 + vWorldPos.z * 2.5) * 0.6;
    float band = fract(layer);
    float ledge = band < 0.14 ? -0.16 : (band < 0.28 ? 0.10 : 0.0);
    float rockGrain = detailFade > 0.01 ? (noise2(vWorldPos.xz * 12.0 + vWorldPos.y * 14.0) - 0.5) * 0.14 * detailFade : 0.0;
    float strata = sin(layer * 6.28318) * 0.06 + ledge + rockGrain;
    albedo *= (1.0 + strata);
  } else if (vMat < 2.5) {
    // Footpaths: crisp brick/cobblestone paving seams & tactile aggregate micro-grain
    float rowOff = step(0.5, fract(vWorldPos.z * 2.25)) * 0.5;
    vec2 brickUv = fract(vec2(vWorldPos.x * 4.5 + rowOff, vWorldPos.z * 4.5));
    float seam = smoothstep(0.0, 0.075, brickUv.x) * smoothstep(0.0, 0.075, brickUv.y);
    float tileTone = (hash21(floor(vec2(vWorldPos.x * 4.5 + rowOff, vWorldPos.z * 4.5))) - 0.5) * 0.11;
    float agg = detailFade > 0.01 ? (noise2(vWorldPos.xz * 24.0) - 0.5) * 0.10 * detailFade : 0.0;
    albedo *= (mix(0.84, 1.04, seam) + tileTone + agg);
  } else if (vMat > 4.5 && vMat < 5.5) {
    // Timber wood planks & organic bark grain (stations, wooden coasters, tree trunks)
    float grain = sin((vWorldPos.x * 1.2 + vWorldPos.y * 2.8 + vWorldPos.z * 1.2) * 24.0) * 0.06;
    float plank = smoothstep(0.0, 0.06, fract((vWorldPos.x + vWorldPos.z) * 5.0));
    float barkNoise = detailFade > 0.01 ? (noise2(vec2((vWorldPos.x + vWorldPos.z) * 14.0, vWorldPos.y * 9.0)) - 0.5) * 0.15 * detailFade : 0.0;
    albedo *= (mix(0.88, 1.03, plank) + grain + barkNoise);
  } else if (vMat > 5.5 && vMat < 6.5) {
    // Water flume channel shimmer
    float rip = sin(vWorldPos.x * 12.0 + uTime * 5.0) * cos(vWorldPos.z * 12.0 - uTime * 4.0);
    albedo += vec3(0.07, 0.09, 0.11) * rip;
  } else if (isFoliage) {
    // Crisp organic RCT3 leafy canopy dapple: distinct leaf clusters + deep leafy crevices + sunlit leaf flecks
    vec2 leafUvA = vWorldPos.xz * 6.4 + vec2(vWorldPos.y * 5.1, -vWorldPos.y * 4.2);
    float nA = noise2(leafUvA);
    float nB = detailFade > 0.01 ? noise2(vWorldPos.xz * 21.0 + vec2(-vWorldPos.y * 17.5, vWorldPos.y * 19.0)) : 0.5;
    float leafCluster = smoothstep(0.22, 0.78, nA * 0.62 + nB * 0.38);
    float leafSpeck = (nB - 0.5) * 0.44 * detailFade;
    float dapple = mix(0.68, 1.26, leafCluster) + leafSpeck;
    albedo *= dapple;
    albedo += vec3(0.07, 0.06, 0.01) * smoothstep(0.64, 0.92, nB) * max(0.0, N.y * 0.6 + 0.4) * (1.0 - uGolden * 0.5);
  } else if (isMasonry) {
    // Dressed stone/brick/concrete footing micro-variation
    vec2 mUv = fract(vec2(vWorldPos.x + vWorldPos.z, vWorldPos.y) * 5.0);
    float mortar = smoothstep(0.0, 0.07, mUv.x) * smoothstep(0.0, 0.07, mUv.y);
    float stoneGrain = detailFade > 0.01 ? (noise2(vWorldPos.xz * 16.0 + vWorldPos.y * 14.0) - 0.5) * 0.12 * detailFade : 0.0;
    albedo *= (mix(0.89, 1.04, mortar) + stoneGrain);
  }

  vec3 viewDir = normalize(vWorldPos - uCamEye);
  // Warm golden sunlight vs cool sky-blue shadow bounce (fixes cold blue-grey daylight grass!)
  vec3 sunColor = mix(vec3(1.24, 1.11, 0.83), vec3(1.24, 0.64, 0.28), uGolden);
  vec3 skyFill = mix(vec3(0.32, 0.48, 0.72), vec3(0.24, 0.18, 0.36), uGolden);
  vec3 groundFill = mix(vec3(0.24, 0.30, 0.18), vec3(0.18, 0.11, 0.13), uGolden);
  vec3 hemi = mix(groundFill, skyFill, N.y * 0.5 + 0.5);

  vec3 color;
  if (isEmissive) {
    // Self-illuminated warm lantern glass, fairground chasing bulbs, beacons & lit windows
    color = albedo * mix(1.12, 1.52, uGolden) + vec3(0.24, 0.15, 0.04) * uGolden;
  } else {
    // Directional cast shadow map modulation (skip far distance outside shadow box for speed)
    float shadowVis = dist < 54.0 ? sampleShadow(vShadowPos, dist) : 1.0;
    // Slightly soften self-shadowing inside dense foliage so backlit crowns still glow vibrantly
    float effectiveShadow = isFoliage ? mix(0.50, 1.0, shadowVis) : mix(0.28, 1.0, shadowVis);
    // Keep foreground rider cockpit cleanly lit without near-field self-shadow acne
    if (dist < 0.85) effectiveShadow = mix(1.0, effectiveShadow, smoothstep(0.45, 0.85, dist));

    float wrapAmt = isFoliage ? 0.42 : 0.16;
    float wrapDiff = max(0.0, (dot(N, L) + wrapAmt) / (1.0 + wrapAmt));
    float hemiWeight = isFoliage ? mix(0.56, 0.46, uGolden) : mix(0.46, 0.44, uGolden);
    float sunWeight = isFoliage ? mix(0.96, 1.02, uGolden) : mix(0.98, 1.05, uGolden);
    color = albedo * (hemi * hemiWeight + sunColor * wrapDiff * sunWeight * effectiveShadow);

    // Subtle sunlit daylight crown translucency & warm rim highlight on foliage!
    if (isFoliage) {
      float crownRim = pow(1.0 - max(0.0, dot(N, V)), 2.2) * max(0.0, N.y * 0.6 + 0.4);
      float sunBack = pow(max(0.0, dot(viewDir, L)), 3.0);
      color += albedo * vec3(0.32, 0.36, 0.08) * (crownRim * 0.35 + sunBack * 0.42) * effectiveShadow * (1.0 - uGolden * 0.4);
    }

    // Crisp specular highlights on steel rails, glossy cars, glass panes, water channels & painted rides
    float specPower = isGlass ? 72.0 : ((vMat > 2.5 && vMat < 4.5) ? 54.0 : (isPaint ? 26.0 : 16.0));
    float specStrength = isGlass
      ? 0.88
      : (vMat > 3.5 && vMat < 4.5)
        ? 0.72
        : (vMat > 2.5 && vMat < 3.5)
          ? 0.66
          : (vMat > 5.5 && vMat < 6.5)
            ? 0.44
            : isPaint
              ? 0.22
              : 0.04;
    vec3 H = normalize(L + V);
    float spec = pow(max(0.0, dot(N, H)), specPower) * specStrength * effectiveShadow;
    color += sunColor * spec;

    // Sky/sunset Fresnel reflections on glass panels, aquarium walls & glossy fiberglass cars
    if (isGlass) {
      float fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.4);
      vec3 reflSky = mix(vec3(0.56, 0.82, 0.99), vec3(1.0, 0.62, 0.30), uGolden);
      color = mix(color, reflSky, clamp(fresnel * 0.56, 0.0, 0.68));
    } else if (vMat > 3.5 && vMat < 4.5) {
      float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.0);
      vec3 reflSky = mix(vec3(0.68, 0.85, 0.99), vec3(1.0, 0.68, 0.36), uGolden);
      color = mix(color, reflSky, clamp(fresnel * 0.24, 0.0, 0.28));
    }

    // Golden Hour warm backlit rim lighting & foliage sun translucency
    if (uGolden > 0.01) {
      float rim = pow(1.0 - max(0.0, dot(N, V)), 2.8);
      float sunAlign = max(0.0, dot(-V, L)) * 0.65 + 0.35;
      if (isFoliage) {
        float backLight = pow(max(0.0, dot(viewDir, L)), 3.0);
        color += vec3(0.36, 0.20, 0.05) * backLight * uGolden;
        color += vec3(0.95, 0.55, 0.22) * rim * sunAlign * 0.26 * uGolden;
      } else if (vMat > 2.5) {
        color += vec3(1.0, 0.64, 0.28) * rim * sunAlign * 0.36 * uGolden;
      }
    }
  }

  // Warm pale atmospheric perspective / sunset horizon silhouette fog
  float sunFogAmt = pow(max(0.0, dot(viewDir, L)), 4.0);
  vec3 dayFog = mix(vec3(0.79, 0.90, 0.98), vec3(0.93, 0.95, 0.92), sunFogAmt * 0.45);
  vec3 ghFog = mix(vec3(0.50, 0.26, 0.34), vec3(0.99, 0.64, 0.32), sunFogAmt * 0.85 + 0.15);
  vec3 fogCol = mix(dayFog, ghFog, uGolden);

  // Darken distant coasters, rides & conifer silhouettes slightly in Golden Hour before fogging
  float silhouetteFade = smoothstep(18.0, 62.0, dist) * uGolden;
  if (!isEmissive && (vMat > 2.5 || isFoliage)) {
    color = mix(color, color * vec3(0.34, 0.25, 0.36), silhouetteFade * (isFoliage ? 0.58 : 0.48));
  }

  float fogDensity = mix(0.0052, 0.0095, uGolden);
  float fogFactor = 1.0 - exp(-dist * fogDensity);
  float maxFog = isEmissive ? 0.50 : 0.94;
  color = mix(color, fogCol, clamp(fogFactor, 0.0, maxFog));

  // Gentle highlight rolloff so bright sunlit crowns & chrome sparkle cleanly without hard clipping
  color = color / (1.0 + max(vec3(0.0), color - 0.88) * 0.42);

  outColor = vec4(color, 1.0);
}`;

const WATER_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uViewProj;
out vec3 vWorldPos;
void main() {
  vWorldPos = aPos;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const WATER_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
uniform vec3 uCamEye;
uniform float uGolden;
uniform float uTime;
out vec4 outColor;

void main() {
  vec3 V = normalize(uCamEye - vWorldPos);
  float dist = length(uCamEye - vWorldPos);

  // Multi-directional rotated organic ripples (eliminates regular grid checkerboard pattern!)
  vec2 p = vWorldPos.xz;
  float w1 = sin(dot(p, vec2(2.7, 1.9)) + uTime * 2.2);
  float w2 = cos(dot(p, vec2(-2.1, 3.3)) - uTime * 1.8);
  float w3 = sin(dot(p, vec2(4.9, -4.1)) + uTime * 3.1) * 0.55;
  vec3 N = normalize(vec3((w1 + w3) * 0.055, 1.0, (w2 - w3) * 0.055));

  vec3 sunDayDir = normalize(vec3(0.55, 0.68, -0.48));
  vec3 sunGhDir = normalize(vec3(-0.74, 0.19, -0.66));
  vec3 L = normalize(mix(sunDayDir, sunGhDir, uGolden));

  float fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.6);
  float caustic = pow(max(0.0, 1.0 - abs(w1 * 0.45 + w2 * 0.45 + w3 * 0.25)), 3.2);
  vec3 deepCol = mix(vec3(0.11, 0.36, 0.48), vec3(0.10, 0.15, 0.30), uGolden);
  vec3 reflCol = mix(vec3(0.42, 0.72, 0.92), vec3(0.98, 0.58, 0.30), uGolden);
  vec3 color = mix(deepCol, reflCol, clamp(0.28 + fresnel * 0.68, 0.0, 0.94));
  color += mix(vec3(0.10, 0.22, 0.24), vec3(0.20, 0.14, 0.07), uGolden) * caustic * 0.45;

  vec3 H = normalize(L + V);
  float sparkle = pow(max(0.0, dot(N, H)), 110.0);
  color += mix(vec3(1.0, 0.98, 0.90), vec3(1.0, 0.82, 0.45), uGolden) * sparkle * 1.45;

  vec3 viewDir = normalize(vWorldPos - uCamEye);
  float sunFogAmt = pow(max(0.0, dot(viewDir, L)), 4.0);
  vec3 fogCol = mix(
    mix(vec3(0.79, 0.90, 0.98), vec3(0.93, 0.95, 0.92), sunFogAmt * 0.45),
    mix(vec3(0.50, 0.26, 0.34), vec3(0.99, 0.64, 0.32), sunFogAmt * 0.85 + 0.15),
    uGolden
  );
  float fogFactor = 1.0 - exp(-dist * mix(0.0052, 0.0095, uGolden));
  color = mix(color, fogCol, clamp(fogFactor, 0.0, 0.94));

  outColor = vec4(color, 0.86);
}`;

const BILLBOARD_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aAnchor;
layout(location = 1) in vec2 aOffset;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aTint;

uniform mat4 uViewProj;
uniform vec3 uCamEye;

out vec2 vUv;
out vec3 vTint;
out vec3 vWorldPos;

void main() {
  // Cylindrical Y-axis billboarding: sprites stay upright and face camera horizontally
  vec2 toCam = uCamEye.xz - aAnchor.xz;
  float len = length(toCam);
  vec3 right = len > 0.001
    ? vec3(toCam.y / len, 0.0, -toCam.x / len)
    : vec3(1.0, 0.0, 0.0);
  vec3 worldPos = aAnchor + right * aOffset.x + vec3(0.0, aOffset.y, 0.0);
  vWorldPos = worldPos;
  vUv = aUv;
  vTint = aTint;
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}`;

const BILLBOARD_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vTint;
in vec3 vWorldPos;

uniform sampler2D uAtlas;
uniform vec3 uCamEye;
uniform float uGolden;

out vec4 outColor;

void main() {
  vec4 tex = texture(uAtlas, vUv);
  if (tex.a < 0.35) discard;

  vec3 color = tex.rgb * vTint;
  float dist = length(uCamEye - vWorldPos);
  vec3 viewDir = normalize(vWorldPos - uCamEye);
  vec3 sunGhDir = normalize(vec3(-0.74, 0.145, -0.66));
  float sunAlign = max(0.0, dot(viewDir, sunGhDir));

  // Warm sunset wash + moody silhouetted distant pine trees & rides in Golden Hour
  if (uGolden > 0.01) {
    vec3 warmLit = color * vec3(1.08, 0.80, 0.62);
    vec3 silhouette = color * vec3(0.28, 0.20, 0.30);
    float silFactor = smoothstep(8.0, 46.0, dist) * (0.55 + 0.45 * pow(sunAlign, 2.0));
    color = mix(color, mix(warmLit, silhouette, silFactor), uGolden);
  }

  vec3 dayFog = vec3(0.79, 0.90, 0.98);
  vec3 ghFog = mix(vec3(0.50, 0.26, 0.34), vec3(0.99, 0.64, 0.32), pow(sunAlign, 4.0) * 0.85 + 0.15);
  vec3 fogCol = mix(dayFog, ghFog, uGolden);
  float fogFactor = 1.0 - exp(-dist * mix(0.0052, 0.0095, uGolden));
  color = mix(color, fogCol, clamp(fogFactor, 0.0, 0.94));

  outColor = vec4(color, 1.0);
}`;

const LIGHT_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aCenter;
layout(location = 1) in vec2 aCorner;
layout(location = 2) in float aRadius;
layout(location = 3) in float aStrength;

uniform mat4 uViewProj;
uniform vec3 uCamRight;
uniform vec3 uCamUp;

out vec2 vLocal;
out float vStrength;

void main() {
  vec3 worldPos = aCenter + (uCamRight * aCorner.x + uCamUp * aCorner.y) * aRadius;
  vLocal = aCorner;
  vStrength = aStrength;
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}`;

const LIGHT_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
in float vStrength;
uniform float uIntensity;
out vec4 outColor;

void main() {
  float r = length(vLocal);
  if (r > 1.0) discard;
  float core = exp(-r * r * 18.0) * 0.92;
  float mid = exp(-r * r * 5.2) * 0.58;
  float halo = pow(max(0.0, 1.0 - r), 2.8) * 0.42;
  vec3 col = vec3(1.0, 0.90, 0.62) * core + vec3(1.0, 0.64, 0.22) * mid + vec3(0.98, 0.42, 0.12) * halo;
  float alpha = clamp((core + mid + halo) * vStrength * uIntensity, 0.0, 0.92);
  outColor = vec4(col * alpha, alpha);
}`;

const SPLASH_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aCorner;
layout(location = 2) in vec4 aParams; // x=size, y=alpha, z=kind, w=seed

uniform mat4 uViewProj;
uniform vec3 uCamRight;
uniform vec3 uCamUp;

out vec2 vLocal;
out vec3 vMeta; // x=alpha, y=kind, z=seed

void main() {
  vec3 worldPos = aPos + (uCamRight * aCorner.x + uCamUp * aCorner.y) * aParams.x;
  vLocal = aCorner;
  vMeta = aParams.yzw;
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}`;

const SPLASH_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
in vec3 vMeta; // x=alpha, y=kind, z=seed

uniform float uGolden;
uniform float uTime;

out vec4 outColor;

void main() {
  float alpha = vMeta.x;
  float kind = vMeta.y;
  float seed = vMeta.z;
  float r = length(vLocal);
  if (r > 1.0 || alpha <= 0.002) discard;

  float angle = atan(vLocal.y, vLocal.x);
  vec3 crestCol = mix(vec3(0.96, 0.99, 1.0), vec3(1.0, 0.91, 0.78), uGolden);
  vec3 aquaCol = mix(vec3(0.46, 0.80, 0.94), vec3(0.70, 0.64, 0.68), uGolden);

  if (kind < 0.5) {
    // Kind 0: Billowing bow-wave water plume & frothy spray curtain
    float lobes =
      sin(angle * 3.0 + seed * 12.4 + uTime * 2.5) * 0.16 +
      cos(angle * 5.0 - seed * 7.8) * 0.11 +
      sin((vLocal.x - vLocal.y) * 8.0 + seed * 19.0) * 0.08;
    float nr = r + lobes;
    if (nr > 0.94) discard;
    float body = smoothstep(0.94, 0.22, nr);
    float foamGrain =
      0.55 +
      0.45 * sin(vLocal.x * 16.0 + seed * 13.0) * cos(vLocal.y * 16.0 - seed * 9.0);
    float sunLit = clamp(0.48 + vLocal.y * 0.44 + foamGrain * 0.34, 0.0, 1.0);
    vec3 col = mix(aquaCol, crestCol, sunLit);
    float a = body * body * alpha * (0.58 + 0.24 * foamGrain);
    outColor = vec4(col, a);
  } else if (kind < 1.5) {
    // Kind 1: Crisp sparkling airborne water droplet / spray bead
    float core = smoothstep(0.84, 0.06, r);
    float glint = pow(max(0.0, 1.0 - length(vLocal - vec2(-0.18, 0.22)) * 2.0), 3.0);
    vec3 col = mix(aquaCol * 1.12, crestCol, clamp(core + glint * 0.9, 0.0, 1.0));
    float a = clamp(core * alpha * 0.95, 0.0, 0.96);
    outColor = vec4(col, a);
  } else {
    // Kind 2: Frothy whitewater trough wake foam
    float breakup =
      sin(angle * 4.0 + seed * 15.0) * 0.18 + cos(angle * 7.0 - seed * 9.0) * 0.10;
    float nr = r + breakup;
    if (nr > 0.92) discard;
    float foam = smoothstep(0.92, 0.24, nr);
    vec3 col = mix(aquaCol * 1.06, crestCol, 0.74 + 0.24 * foam);
    float a = foam * alpha * 0.56;
    outColor = vec4(col, a);
  }
}`;

const LENS_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const LENS_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform float uAspect;
uniform float uWetness;
uniform float uImpactAge;
uniform float uGolden;
out vec4 outColor;

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float dropletLayer(vec2 uv, vec2 grid, float trickle, float sizeScale) {
  vec2 st = uv * grid;
  // Subtle gravity trickle downward over time
  vec2 colId = floor(vec2(st.x, 0.0));
  vec2 colHash = hash22(colId + 17.3);
  st.y += trickle * (0.45 + colHash.x * 0.95);
  vec2 cell = floor(st);
  vec2 f = fract(st) - 0.5;
  vec2 rnd = hash22(cell + grid * 1.37);
  if (rnd.x < 0.52) return 0.0;

  vec2 center = (rnd - 0.5) * 0.58;
  vec2 d = f - center;
  // Slightly teardrop-elongated water bead with organic asymmetry
  d.y *= 0.78;
  float rad = (0.048 + rnd.y * rnd.y * 0.075) * sizeScale;
  float dist = length(d) / rad;
  if (dist > 1.2) return 0.0;

  // Refractive water bead: delicate translucent dome + bright lower specular crescent
  float dome = smoothstep(1.0, 0.42, dist) * 0.16;
  float crescent = smoothstep(0.88, 0.18, length(d / rad - vec2(-0.16, -0.36))) * smoothstep(1.02, 0.6, dist) * 0.78;
  float edge = smoothstep(1.02, 0.88, dist) * smoothstep(0.68, 0.92, dist) * 0.28;
  return dome + crescent + edge;
}

void main() {
  if (uWetness <= 0.001) discard;

  vec2 centered = (vUv - 0.5) * vec2(uAspect, 1.0);
  float edgeDist = length(centered);
  // Keep central sightline crisp and unobstructed; concentrate mist & beads toward outer lens
  float outerMask = smoothstep(0.32, 0.76, edgeDist);
  float trickle = uImpactAge * 0.42;

  vec2 aspectUv = vec2(vUv.x * uAspect, vUv.y);
  float medDrops = dropletLayer(aspectUv, vec2(5.8, 4.8), trickle * 0.85, 0.95);
  float fineDrops = dropletLayer(aspectUv + vec2(3.1, 1.7), vec2(11.5, 9.6), trickle * 0.55, 0.85);
  float drops = (medDrops * 0.78 + fineDrops * 0.58) * (0.12 + 0.88 * outerMask);

  // Brief translucent peripheral spray mist right on splashdown impact
  float impactMist = exp(-uImpactAge * 3.4) * outerMask * 0.26;
  float alpha = clamp((drops * 0.52 + impactMist) * uWetness, 0.0, 0.42);
  if (alpha <= 0.003) discard;

  vec3 mistCol = mix(vec3(0.86, 0.96, 1.0), vec3(1.0, 0.90, 0.76), uGolden);
  vec3 beadCol = mix(vec3(0.96, 0.99, 1.0), vec3(1.0, 0.96, 0.88), uGolden);
  vec3 col = mix(mistCol, beadCol, clamp(drops * 1.5, 0.0, 1.0));
  outColor = vec4(col, alpha);
}`;

const MAX_SPLASH_PARTICLES = 512;
const SPLASH_VERTEX_STRIDE = 9; // pos(3) + corner(2) + size(1) + alpha(1) + kind(1) + seed(1)
const SPLASH_CORNERS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, -1],
  [1, 1],
  [-1, 1],
];

/**
 * Zero-GC ring-buffer 3D water splash, bow-spray, wake foam & camera-lens wetness simulation.
 * Pre-allocates all typed arrays once on construction so 60 FPS Ride POV incurs zero GC churn.
 */
class PovWaterSplashSystem {
  private readonly px = new Float32Array(MAX_SPLASH_PARTICLES);
  private readonly py = new Float32Array(MAX_SPLASH_PARTICLES);
  private readonly pz = new Float32Array(MAX_SPLASH_PARTICLES);
  private readonly vx = new Float32Array(MAX_SPLASH_PARTICLES);
  private readonly vy = new Float32Array(MAX_SPLASH_PARTICLES);
  private readonly vz = new Float32Array(MAX_SPLASH_PARTICLES);
  private readonly age = new Float32Array(MAX_SPLASH_PARTICLES);
  private readonly maxAge = new Float32Array(MAX_SPLASH_PARTICLES);
  private readonly size0 = new Float32Array(MAX_SPLASH_PARTICLES);
  private readonly size1 = new Float32Array(MAX_SPLASH_PARTICLES);
  private readonly kind = new Uint8Array(MAX_SPLASH_PARTICLES);
  private readonly seed = new Float32Array(MAX_SPLASH_PARTICLES);
  private readonly active = new Uint8Array(MAX_SPLASH_PARTICLES);

  private readonly vertexScratch = new Float32Array(
    MAX_SPLASH_PARTICLES * 6 * SPLASH_VERTEX_STRIDE,
  );
  private readonly detector = new PovWaterSplashDetector();

  private cursor = 0;
  private rngState = 0x51a54f1d;
  private lastTimeSec = -1;
  private lastRideId = -1;
  private continuousAccum = 0;
  private wakeAccum = 0;
  private burstTailRemaining = 0;
  private burstTailIntensity = 0;
  private burstTailAccum = 0;

  lensWetness = 0;
  lensImpactAge = 0;
  activeCount = 0;

  private rand(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  reset(): void {
    this.active.fill(0);
    this.detector.reset();
    this.lastTimeSec = -1;
    this.lastRideId = -1;
    this.continuousAccum = 0;
    this.wakeAccum = 0;
    this.burstTailRemaining = 0;
    this.burstTailIntensity = 0;
    this.burstTailAccum = 0;
    this.lensWetness = 0;
    this.lensImpactAge = 0;
    this.activeCount = 0;
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge: number,
    size0: number,
    size1: number,
    kind: number,
  ): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_SPLASH_PARTICLES;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.age[i] = 0;
    this.maxAge[i] = maxAge;
    this.size0[i] = size0;
    this.size1[i] = size1;
    this.kind[i] = kind;
    this.seed[i] = this.rand();
    this.active[i] = 1;
  }

  private emitBowPlumeWave(
    frame: PovCameraFrame,
    intensity: number,
    plumeCount: number,
    dropletCount: number,
    foamCount: number,
  ): void {
    const { position: pos, forward: F, right: R, up: U } = frame;
    const boatSpeedTiles = Math.max(1.0, frame.speedKmh / (3.6 * 6.0));

    // Twin symmetric bow-wave spray curtains erupting upward & outward from left/right of boat nose!
    for (let k = 0; k < plumeCount; k++) {
      const side = (k & 1) === 0 ? -1 : 1;
      const fOff = 0.42 + this.rand() * 0.34;
      const rOff = side * (0.14 + this.rand() * 0.14);
      const uOff = 0.02 + this.rand() * 0.07;
      const outSpeed = (0.72 + this.rand() * 1.45) * (0.65 + 0.45 * intensity);
      const upSpeed = (1.15 + this.rand() * 1.75) * (0.65 + 0.45 * intensity);
      const fwdCarry = boatSpeedTiles * (0.32 + this.rand() * 0.42);
      this.spawn(
        pos.x + F.x * fOff + R.x * rOff + U.x * uOff,
        pos.y + F.y * fOff + R.y * rOff + U.y * uOff,
        pos.z + F.z * fOff + R.z * rOff + U.z * uOff,
        R.x * (side * outSpeed) + U.x * upSpeed + F.x * fwdCarry,
        R.y * (side * outSpeed) + U.y * upSpeed + F.y * fwdCarry,
        R.z * (side * outSpeed) + U.z * upSpeed + F.z * fwdCarry,
        0.48 + this.rand() * 0.58,
        0.075 + this.rand() * 0.06,
        0.24 + this.rand() * 0.22 * intensity,
        0,
      );
    }

    // Sparkling high-arc airborne droplets twinkling in sunlight
    for (let k = 0; k < dropletCount; k++) {
      const side = (k & 1) === 0 ? -1 : 1;
      const fOff = 0.48 + this.rand() * 0.3;
      const rOff = side * (0.12 + this.rand() * 0.16);
      const uOff = 0.04 + this.rand() * 0.08;
      const outSpeed = (0.55 + this.rand() * 1.95) * (0.65 + 0.45 * intensity);
      const upSpeed = (1.55 + this.rand() * 2.1) * (0.65 + 0.45 * intensity);
      const fwdCarry = boatSpeedTiles * (0.42 + this.rand() * 0.55);
      this.spawn(
        pos.x + F.x * fOff + R.x * rOff + U.x * uOff,
        pos.y + F.y * fOff + R.y * rOff + U.y * uOff,
        pos.z + F.z * fOff + R.z * rOff + U.z * uOff,
        R.x * (side * outSpeed) + U.x * upSpeed + F.x * fwdCarry,
        R.y * (side * outSpeed) + U.y * upSpeed + F.y * fwdCarry,
        R.z * (side * outSpeed) + U.z * upSpeed + F.z * fwdCarry,
        0.45 + this.rand() * 0.65,
        0.022 + this.rand() * 0.02,
        0.036 + this.rand() * 0.028,
        1,
      );
    }

    // Frothy trough churn surging along both sides of the hull
    for (let k = 0; k < foamCount; k++) {
      const side = (k & 1) === 0 ? -1 : 1;
      const fOff = 0.16 + this.rand() * 0.52;
      const rOff = side * (0.16 + this.rand() * 0.16);
      const uOff = 0.015 + this.rand() * 0.04;
      const outSpeed = 0.25 + this.rand() * 0.55;
      const upSpeed = 0.22 + this.rand() * 0.48;
      const fwdCarry = boatSpeedTiles * (0.15 + this.rand() * 0.25);
      this.spawn(
        pos.x + F.x * fOff + R.x * rOff + U.x * uOff,
        pos.y + F.y * fOff + R.y * rOff + U.y * uOff,
        pos.z + F.z * fOff + R.z * rOff + U.z * uOff,
        R.x * (side * outSpeed) + U.x * upSpeed + F.x * fwdCarry,
        R.y * (side * outSpeed) + U.y * upSpeed + F.y * fwdCarry,
        R.z * (side * outSpeed) + U.z * upSpeed + F.z * fwdCarry,
        0.35 + this.rand() * 0.4,
        0.06 + this.rand() * 0.04,
        0.16 + this.rand() * 0.1,
        2,
      );
    }
  }

  updateAndBuildVertices(
    spline: PovTrackSpline | null,
    frame: PovCameraFrame,
    map: MapData,
    timeSec: number,
    onSplash?: (intensity: number) => void,
  ): { data: Float32Array; vertexCount: number } {
    if (!spline || !isSplashCapableRide(spline)) {
      if (this.activeCount > 0 || this.lensWetness > 0 || this.lastRideId !== -1) {
        this.reset();
      }
      return { data: this.vertexScratch, vertexCount: 0 };
    }

    if (spline.rideId !== this.lastRideId) {
      this.reset();
      this.lastRideId = spline.rideId;
    }

    const dt =
      this.lastTimeSec < 0 ? 0.016 : Math.max(0.001, Math.min(0.05, timeSec - this.lastTimeSec));
    this.lastTimeSec = timeSec;

    // 1. Detect splashdown impact on water drops
    const trigger = this.detector.update(spline, frame, timeSec, map);
    if (trigger) {
      this.emitBowPlumeWave(frame, trigger.intensity, 88, 68, 28);
      this.burstTailRemaining = 0.36 * trigger.intensity;
      this.burstTailIntensity = trigger.intensity;
      this.burstTailAccum = 0;
      this.lensWetness = Math.min(1, Math.max(this.lensWetness, 0.62 + 0.38 * trigger.intensity));
      this.lensImpactAge = 0;
      onSplash?.(trigger.intensity);
    }

    // 2. Sustained heavy bow-wave spray tail while plowing through the splashdown pool
    if (this.burstTailRemaining > 0) {
      this.burstTailRemaining = Math.max(0, this.burstTailRemaining - dt);
      this.burstTailAccum += dt * 48;
      while (this.burstTailAccum >= 1) {
        this.burstTailAccum -= 1;
        this.emitBowPlumeWave(frame, this.burstTailIntensity * 0.85, 4, 4, 2);
      }
    }

    // 3. Continuous speed-scaled bow spray & wake foam while cruising on water channel rides
    if (isWaterChannelRide(spline) && frame.speedKmh > 3) {
      const speedNorm = Math.max(0.15, Math.min(1.0, frame.speedKmh / 42));
      const chuteBoost = frame.pitchDeg < -5 ? 1.85 : 1.0;
      const { position: pos, forward: F, right: R, up: U } = frame;
      const boatSpeedTiles = frame.speedKmh / (3.6 * 6.0);

      this.continuousAccum += dt * (18 + 38 * speedNorm) * chuteBoost;
      while (this.continuousAccum >= 1) {
        this.continuousAccum -= 1;
        const side = this.rand() < 0.5 ? -1 : 1;
        const fOff = 0.54 + this.rand() * 0.18;
        const rOff = side * (0.15 + this.rand() * 0.06);
        const uOff = 0.02 + this.rand() * 0.03;
        const outSpeed = (0.28 + this.rand() * 0.45) * speedNorm * chuteBoost;
        const upSpeed = (0.42 + this.rand() * 0.62) * speedNorm * chuteBoost;
        const fwdCarry = boatSpeedTiles * (0.25 + this.rand() * 0.32);
        this.spawn(
          pos.x + F.x * fOff + R.x * rOff + U.x * uOff,
          pos.y + F.y * fOff + R.y * rOff + U.y * uOff,
          pos.z + F.z * fOff + R.z * rOff + U.z * uOff,
          R.x * (side * outSpeed) + U.x * upSpeed + F.x * fwdCarry,
          R.y * (side * outSpeed) + U.y * upSpeed + F.y * fwdCarry,
          R.z * (side * outSpeed) + U.z * upSpeed + F.z * fwdCarry,
          0.26 + this.rand() * 0.24,
          0.018 + this.rand() * 0.014,
          0.032 + this.rand() * 0.02,
          1,
        );
      }

      this.wakeAccum += dt * (14 + 22 * speedNorm);
      while (this.wakeAccum >= 1) {
        this.wakeAccum -= 1;
        const side = this.rand() < 0.5 ? -1 : 1;
        const fOff = 0.24 + this.rand() * 0.42;
        const rOff = side * (0.145 + this.rand() * 0.045);
        const uOff = 0.012 + this.rand() * 0.018;
        const outSpeed = (0.08 + this.rand() * 0.16) * speedNorm;
        const upSpeed = (0.05 + this.rand() * 0.12) * speedNorm;
        const fwdCarry = boatSpeedTiles * 0.12;
        this.spawn(
          pos.x + F.x * fOff + R.x * rOff + U.x * uOff,
          pos.y + F.y * fOff + R.y * rOff + U.y * uOff,
          pos.z + F.z * fOff + R.z * rOff + U.z * uOff,
          R.x * (side * outSpeed) + U.x * upSpeed + F.x * fwdCarry,
          R.y * (side * outSpeed) + U.y * upSpeed + F.y * fwdCarry,
          R.z * (side * outSpeed) + U.z * upSpeed + F.z * fwdCarry,
          0.2 + this.rand() * 0.2,
          0.032 + this.rand() * 0.018,
          0.072 + this.rand() * 0.036,
          2,
        );
      }
    }

    // 4. Decay camera-lens droplets smoothly over ~1.85 seconds
    if (this.lensWetness > 0) {
      this.lensImpactAge += dt;
      this.lensWetness = Math.max(0, this.lensWetness - dt / 1.85);
    }

    // 5. Integrate active particles & pack pre-allocated vertex buffer
    let live = 0;
    let vo = 0;
    const out = this.vertexScratch;
    const gravity = 5.4;

    for (let i = 0; i < MAX_SPLASH_PARTICLES; i++) {
      if (this.active[i] === 0) continue;
      const nextAge = this.age[i]! + dt;
      const life = this.maxAge[i]!;
      if (nextAge >= life) {
        this.active[i] = 0;
        continue;
      }
      this.age[i] = nextAge;
      const k = this.kind[i]!;
      const drag =
        k === 0 ? Math.exp(-1.55 * dt) : k === 2 ? Math.exp(-2.8 * dt) : Math.exp(-0.75 * dt);
      const gravScale = k === 2 ? 0.35 : k === 0 ? 0.88 : 1.05;

      const nvx = this.vx[i]! * drag;
      const nvy = this.vy[i]! * drag - gravity * gravScale * dt;
      const nvz = this.vz[i]! * drag;
      this.vx[i] = nvx;
      this.vy[i] = nvy;
      this.vz[i] = nvz;

      const nx = this.px[i]! + nvx * dt;
      const ny = this.py[i]! + nvy * dt;
      const nz = this.pz[i]! + nvz * dt;
      this.px[i] = nx;
      this.py[i] = ny;
      this.pz[i] = nz;

      const t = nextAge / life;
      const fadeIn = Math.min(1, nextAge / 0.045);
      const fadeOut = (1 - t) * (1 - t);
      const alpha = fadeIn * fadeOut;
      const size = this.size0[i]! + (this.size1[i]! - this.size0[i]!) * Math.sqrt(t);
      const sd = this.seed[i]!;

      for (let c = 0; c < 6; c++) {
        const corner = SPLASH_CORNERS[c]!;
        out[vo++] = nx;
        out[vo++] = ny;
        out[vo++] = nz;
        out[vo++] = corner[0];
        out[vo++] = corner[1];
        out[vo++] = size;
        out[vo++] = alpha;
        out[vo++] = k;
        out[vo++] = sd;
      }
      live++;
    }

    this.activeCount = live;
    return { data: out, vertexCount: live * 6 };
  }
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Failed to create WebGL2 shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) ?? 'Unknown shader error';
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader compile error: ${info}`);
  }
  return shader;
}

function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('Failed to create WebGL2 program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) ?? 'Unknown link error';
    gl.deleteProgram(prog);
    throw new Error(`WebGL2 program link error: ${info}`);
  }
  return prog;
}

interface StaticBuffer {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  vertexCount: number;
}

/**
 * Self-contained, lightweight WebGL2 3D Perspective Coaster Cam renderer.
 * Zero external packages, zero runtime cost when closed, cleanly releases all GL resources on dispose.
 */
export class CoasterPovWebGL2Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly shadowProg: WebGLProgram;
  private readonly skyProg: WebGLProgram;
  private readonly litProg: WebGLProgram;
  private readonly waterProg: WebGLProgram;
  private readonly billboardProg: WebGLProgram;
  private readonly lightProg: WebGLProgram;
  private readonly splashProg: WebGLProgram;
  private readonly lensProg: WebGLProgram;

  private readonly shadowFbo: WebGLFramebuffer | null;
  private readonly shadowTex: WebGLTexture | null;
  private readonly shadowLoc: WebGLUniformLocation | null;

  private readonly emptyVao: WebGLVertexArrayObject;
  private terrainBuf: StaticBuffer | null = null;
  private pathsBuf: StaticBuffer | null = null;
  private waterBuf: StaticBuffer | null = null;
  private trackBuf: StaticBuffer | null = null;
  private worldPropsBuf: StaticBuffer | null = null;

  private readonly dynamicVao: WebGLVertexArrayObject;
  private readonly dynamicVbo: WebGLBuffer;
  private readonly dynamicPropsVao: WebGLVertexArrayObject;
  private readonly dynamicPropsVbo: WebGLBuffer;
  private readonly billboardVao: WebGLVertexArrayObject;
  private readonly billboardVbo: WebGLBuffer;
  private readonly lightVao: WebGLVertexArrayObject;
  private readonly lightVbo: WebGLBuffer;
  private readonly splashVao: WebGLVertexArrayObject;
  private readonly splashVbo: WebGLBuffer;
  private readonly waterSplash = new PovWaterSplashSystem();

  private readonly pageTextures = new Map<number, WebGLTexture>();
  private lastPagesVersion = -1;
  private cachedMap: MapData | null = null;
  private cachedTerrainFingerprint = '';
  private cachedPathsFingerprint = '';
  private cachedTrackFingerprint = '';
  private cachedPropsFingerprint = '';
  private cachedDynamicPropsKey = '';
  private cachedDynamicPropsCount = 0;
  private cachedShadowKey = '';
  private cachedShadowViewProj: Float32Array | null = null;
  private cachedSplines: Map<number, PovTrackSpline> = new Map();
  private cachedLights: PovLightPoint[] = [];
  private cachedLightsTick = -1;
  private worldModels: PovWorldModelProvider | null = cachedModelsModule;
  private readonly modelsReadyPromise: Promise<void>;
  private disposed = false;

  // Cached uniform locations
  private readonly skyLoc: Record<string, WebGLUniformLocation | null>;
  private readonly litLoc: Record<string, WebGLUniformLocation | null>;
  private readonly waterLoc: Record<string, WebGLUniformLocation | null>;
  private readonly bbLoc: Record<string, WebGLUniformLocation | null>;
  private readonly lightLoc: Record<string, WebGLUniformLocation | null>;
  private readonly splashLoc: Record<string, WebGLUniformLocation | null>;
  private readonly lensLoc: Record<string, WebGLUniformLocation | null>;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    onModelsReady?: () => void,
  ) {
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      depth: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl;

    // Code-split lazy load of OpenCoaster's pure 3D world model registry (zero startup bundle cost)
    this.modelsReadyPromise = loadPovWorldModels()
      .then((models) => {
        if (this.disposed) return;
        this.worldModels = models;
        this.cachedPropsFingerprint = '';
        this.cachedDynamicPropsKey = '';
        this.cachedLightsTick = -1;
        onModelsReady?.();
      })
      .catch(() => {
        // Fallback gracefully to sprite billboards if lazy chunk fails to load
      });

    this.shadowProg = linkProgram(gl, SHADOW_VS, SHADOW_FS);
    this.skyProg = linkProgram(gl, SKY_VS, SKY_FS);
    this.litProg = linkProgram(gl, LIT_VS, LIT_FS);
    this.waterProg = linkProgram(gl, WATER_VS, WATER_FS);
    this.billboardProg = linkProgram(gl, BILLBOARD_VS, BILLBOARD_FS);
    this.lightProg = linkProgram(gl, LIGHT_VS, LIGHT_FS);
    this.splashProg = linkProgram(gl, SPLASH_VS, SPLASH_FS);
    this.lensProg = linkProgram(gl, LENS_VS, LENS_FS);

    // Directional sun depth shadow map FBO (hardware bilinear PCF via sampler2DShadow!)
    const shadowTex = gl.createTexture();
    const shadowFbo = gl.createFramebuffer();
    if (shadowTex && shadowFbo) {
      gl.bindTexture(gl.TEXTURE_2D, shadowTex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.DEPTH_COMPONENT16,
        SHADOW_MAP_SIZE,
        SHADOW_MAP_SIZE,
        0,
        gl.DEPTH_COMPONENT,
        gl.UNSIGNED_SHORT,
        null,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
        this.shadowFbo = shadowFbo;
        this.shadowTex = shadowTex;
      } else {
        gl.deleteFramebuffer(shadowFbo);
        gl.deleteTexture(shadowTex);
        this.shadowFbo = null;
        this.shadowTex = null;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
    } else {
      this.shadowFbo = null;
      this.shadowTex = null;
    }

    this.shadowLoc = gl.getUniformLocation(this.shadowProg, 'uShadowViewProj');
    this.skyLoc = {
      uCamForward: gl.getUniformLocation(this.skyProg, 'uCamForward'),
      uCamRight: gl.getUniformLocation(this.skyProg, 'uCamRight'),
      uCamUp: gl.getUniformLocation(this.skyProg, 'uCamUp'),
      uAspect: gl.getUniformLocation(this.skyProg, 'uAspect'),
      uTanHalfFov: gl.getUniformLocation(this.skyProg, 'uTanHalfFov'),
      uGolden: gl.getUniformLocation(this.skyProg, 'uGolden'),
      uTime: gl.getUniformLocation(this.skyProg, 'uTime'),
    };
    this.litLoc = {
      uViewProj: gl.getUniformLocation(this.litProg, 'uViewProj'),
      uShadowViewProj: gl.getUniformLocation(this.litProg, 'uShadowViewProj'),
      uCamEye: gl.getUniformLocation(this.litProg, 'uCamEye'),
      uGolden: gl.getUniformLocation(this.litProg, 'uGolden'),
      uTime: gl.getUniformLocation(this.litProg, 'uTime'),
      uShadowMap: gl.getUniformLocation(this.litProg, 'uShadowMap'),
      uShadowTexel: gl.getUniformLocation(this.litProg, 'uShadowTexel'),
    };
    this.waterLoc = {
      uViewProj: gl.getUniformLocation(this.waterProg, 'uViewProj'),
      uCamEye: gl.getUniformLocation(this.waterProg, 'uCamEye'),
      uGolden: gl.getUniformLocation(this.waterProg, 'uGolden'),
      uTime: gl.getUniformLocation(this.waterProg, 'uTime'),
    };
    this.bbLoc = {
      uViewProj: gl.getUniformLocation(this.billboardProg, 'uViewProj'),
      uCamEye: gl.getUniformLocation(this.billboardProg, 'uCamEye'),
      uGolden: gl.getUniformLocation(this.billboardProg, 'uGolden'),
      uAtlas: gl.getUniformLocation(this.billboardProg, 'uAtlas'),
    };
    this.lightLoc = {
      uViewProj: gl.getUniformLocation(this.lightProg, 'uViewProj'),
      uCamRight: gl.getUniformLocation(this.lightProg, 'uCamRight'),
      uCamUp: gl.getUniformLocation(this.lightProg, 'uCamUp'),
      uIntensity: gl.getUniformLocation(this.lightProg, 'uIntensity'),
    };
    this.splashLoc = {
      uViewProj: gl.getUniformLocation(this.splashProg, 'uViewProj'),
      uCamRight: gl.getUniformLocation(this.splashProg, 'uCamRight'),
      uCamUp: gl.getUniformLocation(this.splashProg, 'uCamUp'),
      uGolden: gl.getUniformLocation(this.splashProg, 'uGolden'),
      uTime: gl.getUniformLocation(this.splashProg, 'uTime'),
    };
    this.lensLoc = {
      uAspect: gl.getUniformLocation(this.lensProg, 'uAspect'),
      uWetness: gl.getUniformLocation(this.lensProg, 'uWetness'),
      uImpactAge: gl.getUniformLocation(this.lensProg, 'uImpactAge'),
      uGolden: gl.getUniformLocation(this.lensProg, 'uGolden'),
    };

    this.emptyVao = gl.createVertexArray()!;

    // Dynamic cars & cockpit VAO
    this.dynamicVao = gl.createVertexArray()!;
    this.dynamicVbo = gl.createBuffer()!;
    this.configureLitVao(this.dynamicVao, this.dynamicVbo);

    // Dynamic 3D animated rides, tower cabins & live zoo animals VAO
    this.dynamicPropsVao = gl.createVertexArray()!;
    this.dynamicPropsVbo = gl.createBuffer()!;
    this.configureLitVao(this.dynamicPropsVao, this.dynamicPropsVbo);

    // Dynamic billboard VAO
    this.billboardVao = gl.createVertexArray()!;
    this.billboardVbo = gl.createBuffer()!;
    gl.bindVertexArray(this.billboardVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.billboardVbo);
    const bbBytes = BILLBOARD_VERTEX_STRIDE * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, bbBytes, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, bbBytes, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, bbBytes, 20);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, bbBytes, 28);
    gl.bindVertexArray(null);

    // Dynamic additive lights VAO (center3 + corner2 + radius1 + strength1 = 7 floats)
    this.lightVao = gl.createVertexArray()!;
    this.lightVbo = gl.createBuffer()!;
    gl.bindVertexArray(this.lightVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lightVbo);
    const lBytes = 7 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, lBytes, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, lBytes, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, lBytes, 20);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, lBytes, 24);
    gl.bindVertexArray(null);

    // Pre-allocated streaming water splash VAO (pos3 + corner2 + params4 = 9 floats)
    this.splashVao = gl.createVertexArray()!;
    this.splashVbo = gl.createBuffer()!;
    gl.bindVertexArray(this.splashVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.splashVbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      MAX_SPLASH_PARTICLES * 6 * SPLASH_VERTEX_STRIDE * 4,
      gl.STREAM_DRAW,
    );
    const sBytes = SPLASH_VERTEX_STRIDE * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, sBytes, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, sBytes, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, sBytes, 20);
    gl.bindVertexArray(null);
  }

  private configureLitVao(vao: WebGLVertexArrayObject, vbo: WebGLBuffer): void {
    const gl = this.gl;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    const stride = LIT_VERTEX_STRIDE * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 36);
    gl.bindVertexArray(null);
  }

  private uploadStaticLitMesh(mesh: LitMeshData): StaticBuffer {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    const vbo = gl.createBuffer()!;
    this.configureLitVao(vao, vbo);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    return { vao, vbo, vertexCount: mesh.vertexCount };
  }

  private uploadStaticWaterMesh(mesh: WaterMeshData): StaticBuffer {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    const vbo = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);
    return { vao, vbo, vertexCount: mesh.vertexCount };
  }

  private deleteStaticBuffer(buf: StaticBuffer | null): void {
    if (!buf) return;
    this.gl.deleteVertexArray(buf.vao);
    this.gl.deleteBuffer(buf.vbo);
  }

  private syncAtlasTextures(pages: SpritePages): void {
    if (pages.version === this.lastPagesVersion) return;
    this.lastPagesVersion = pages.version;
    const gl = this.gl;
    for (const [pageIdx, image] of pages.loadedPages) {
      if (this.pageTextures.has(pageIdx)) continue;
      if (pages.pageInfos[pageIdx]?.category === 'ride-thumbs') continue;
      const tex = gl.createTexture();
      if (!tex) continue;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      this.pageTextures.set(pageIdx, tex);
    }
  }

  /** Resolves once the lazy-loaded 3D park model registry is ready. */
  awaitModels(): Promise<void> {
    return this.modelsReadyPromise;
  }

  /** Whether the lazy-loaded 3D park models have finished loading. */
  get modelsLoaded(): boolean {
    return this.worldModels !== null;
  }

  /** Whether 3D water splash particles or camera-lens wetness are currently active. */
  get splashActive(): boolean {
    return this.waterSplash.activeCount > 0 || this.waterSplash.lensWetness > 0.001;
  }

  /** Current camera-lens splash wetness intensity in [0, 1]. */
  get lensWetness(): number {
    return this.waterSplash.lensWetness;
  }

  /** Resets transient water splash particles and lens wetness (e.g. when switching rides). */
  resetSplash(): void {
    this.waterSplash.reset();
  }

  /** Returns cached splines for all tracked rides in the snapshot (rebuilt only on track edit). */
  getSplines(snapshot: Snapshot, map: MapData): Map<number, PovTrackSpline> {
    const fp = trackLayoutFingerprint(snapshot);
    if (map !== this.cachedMap || fp !== this.cachedTrackFingerprint) {
      this.cachedSplines = buildAllPovTracksFromSnapshot(snapshot);
      this.cachedTrackFingerprint = fp;
      this.deleteStaticBuffer(this.trackBuf);
      this.trackBuf = this.uploadStaticLitMesh(buildAllTracksMesh(this.cachedSplines, map));
    }
    return this.cachedSplines;
  }

  render(params: PovRenderParams): void {
    if (this.disposed) return;
    const {
      snapshot,
      map,
      pages,
      frame,
      activeSpline,
      activeLeadCarRowIndex,
      lighting,
      showCarOverlay,
      timeSec,
      onSplash,
    } = params;
    const gl = this.gl;

    const wantFallbackBarriers = this.worldModels === null;

    // Live cache freshness: rebuild terrain/water when terrain or map changes, and rebuild
    // paths independently whenever pathCount or path elements change (including live edits!)
    const mapChanged = map !== this.cachedMap;
    const terrainFp = terrainLayoutFingerprint(map, wantFallbackBarriers);
    if (mapChanged || terrainFp !== this.cachedTerrainFingerprint) {
      this.deleteStaticBuffer(this.terrainBuf);
      this.terrainBuf = this.uploadStaticLitMesh(buildTerrainMesh(map, wantFallbackBarriers));
      this.cachedTerrainFingerprint = terrainFp;
      this.deleteStaticBuffer(this.waterBuf);
      this.waterBuf = this.uploadStaticWaterMesh(buildWaterMesh(map));
    }

    const pathsFp = pathsLayoutFingerprint(map);
    if (mapChanged || pathsFp !== this.cachedPathsFingerprint) {
      this.deleteStaticBuffer(this.pathsBuf);
      const pathsMesh = buildPathsMesh(map);
      this.pathsBuf = pathsMesh.vertexCount > 0 ? this.uploadStaticLitMesh(pathsMesh) : null;
      this.cachedPathsFingerprint = pathsFp;
      this.cachedLightsTick = -1;
    }

    if (mapChanged) {
      this.cachedMap = map;
      this.cachedTrackFingerprint = '';
      this.cachedPropsFingerprint = '';
      this.cachedDynamicPropsKey = '';
      this.cachedLightsTick = -1;
    }

    // Rebuild cached static 3D park models (trees, landmarks, stalls, huts, lamps, barriers)
    // ONLY when park layout changes — never per frame!
    const models = this.worldModels;
    if (models) {
      const propsFp = models.staticPropsFingerprint(map, snapshot);
      if (propsFp !== this.cachedPropsFingerprint) {
        this.cachedPropsFingerprint = propsFp;
        this.deleteStaticBuffer(this.worldPropsBuf);
        const propsMesh = models.buildStaticPropsMesh(map, snapshot);
        this.worldPropsBuf = propsMesh.vertexCount > 0 ? this.uploadStaticLitMesh(propsMesh) : null;
      }
    }

    const splines = this.getSplines(snapshot, map);
    this.syncAtlasTextures(pages);

    const w = this.canvas.width;
    const h = this.canvas.height;
    if (w === 0 || h === 0) return;

    const aspect = w / Math.max(1, h);
    const tanHalfFov = Math.tan(FOV_Y_RAD * 0.5);
    const golden = lighting === 'golden-hour' ? 1.0 : 0.0;

    // Refresh cached dynamic 3D animated rides & zoo animals before shadow + main pass
    if (models) {
      const animBucket = Math.floor(timeSec * 4);
      const camCellX = Math.floor(frame.eye.x / 6);
      const camCellZ = Math.floor(frame.eye.z / 6);
      const dynKey = `${snapshot.tick}|${snapshot.rides.count}|${snapshot.animals.count}|${animBucket}|${camCellX}|${camCellZ}`;
      if (dynKey !== this.cachedDynamicPropsKey) {
        this.cachedDynamicPropsKey = dynKey;
        const dynProps = models.buildDynamicPropsMesh(snapshot, map, frame.eye, timeSec);
        this.cachedDynamicPropsCount = dynProps.vertexCount;
        if (dynProps.vertexCount > 0) {
          gl.bindVertexArray(this.dynamicPropsVao);
          gl.bindBuffer(gl.ARRAY_BUFFER, this.dynamicPropsVbo);
          gl.bufferData(gl.ARRAY_BUFFER, dynProps.vertices, gl.DYNAMIC_DRAW);
        }
      }
    }

    const proj = perspectiveMat4(FOV_Y_RAD, aspect, NEAR_PLANE, FAR_PLANE);
    const view = viewMat4(frame.eye, frame.camRight, frame.camUp, frame.camForward);
    const viewProj = multiplyMat4(proj, view);

    // Cache directional shadow map by 4-tile snapped frustum cell + park fingerprints (avoids redundant redraws!)
    const hLen = Math.hypot(frame.camForward.x, frame.camForward.z) || 1;
    const focusCellX = Math.round((frame.eye.x + (frame.camForward.x / hLen) * 16) / 4);
    const focusCellZ = Math.round((frame.eye.z + (frame.camForward.z / hLen) * 16) / 4);
    const focusCellY = Math.round(Math.max(0.5, frame.eye.y * 0.45) / 3);
    const shadowKey = `${focusCellX}|${focusCellY}|${focusCellZ}|${golden}|${this.cachedTrackFingerprint}|${this.cachedPropsFingerprint}`;
    if (!this.cachedShadowViewProj || shadowKey !== this.cachedShadowKey) {
      this.cachedShadowKey = shadowKey;
      this.cachedShadowViewProj = buildSunShadowViewProj(frame.eye, frame.camForward, golden);

      // ----------------------------------------------------------------------
      // Pass 0: Real-Time Directional Sun Shadow Map (grounded shadows under trees, tracks, supports, stalls!)
      // ----------------------------------------------------------------------
      if (this.shadowFbo && this.shadowTex) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
        gl.viewport(0, 0, SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
        gl.colorMask(false, false, false, false);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.depthMask(true);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(2.2, 4.0);
        gl.useProgram(this.shadowProg);
        gl.uniformMatrix4fv(this.shadowLoc, false, this.cachedShadowViewProj);

        if (this.trackBuf && this.trackBuf.vertexCount > 0) {
          gl.bindVertexArray(this.trackBuf.vao);
          gl.drawArrays(gl.TRIANGLES, 0, this.trackBuf.vertexCount);
        }
        if (this.worldPropsBuf && this.worldPropsBuf.vertexCount > 0) {
          gl.bindVertexArray(this.worldPropsBuf.vao);
          gl.drawArrays(gl.TRIANGLES, 0, this.worldPropsBuf.vertexCount);
        }
        if (models && this.cachedDynamicPropsCount > 0) {
          gl.bindVertexArray(this.dynamicPropsVao);
          gl.drawArrays(gl.TRIANGLES, 0, this.cachedDynamicPropsCount);
        }

        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.colorMask(true, true, true, true);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
    }
    const shadowViewProj = this.cachedShadowViewProj;

    gl.viewport(0, 0, w, h);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(0.28, 0.62, 0.94, 1);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    // ------------------------------------------------------------------------
    // Pass 1: Lit 3D Terrain, Countryside, Footpaths, Coaster Tracks, Props & Trains
    // Drawn BEFORE the procedural sky dome so Early-Z skips sky cloud shading behind opaque world!
    // ------------------------------------------------------------------------
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.useProgram(this.litProg);
    gl.uniformMatrix4fv(this.litLoc.uViewProj!, false, viewProj);
    gl.uniformMatrix4fv(this.litLoc.uShadowViewProj!, false, shadowViewProj);
    gl.uniform3f(this.litLoc.uCamEye!, frame.eye.x, frame.eye.y, frame.eye.z);
    gl.uniform1f(this.litLoc.uGolden!, golden);
    gl.uniform1f(this.litLoc.uTime!, timeSec);
    gl.uniform1f(this.litLoc.uShadowTexel!, 1.35 / SHADOW_MAP_SIZE);
    if (this.shadowTex) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.uniform1i(this.litLoc.uShadowMap!, 1);
    }

    if (this.terrainBuf && this.terrainBuf.vertexCount > 0) {
      // Push terrain slightly back in depth so footpaths, curbs, and ground tracks never Z-fight at distance
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.25, 2.0);
      gl.bindVertexArray(this.terrainBuf.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.terrainBuf.vertexCount);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    if (this.pathsBuf && this.pathsBuf.vertexCount > 0) {
      gl.bindVertexArray(this.pathsBuf.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.pathsBuf.vertexCount);
    }

    if (this.trackBuf && this.trackBuf.vertexCount > 0) {
      gl.bindVertexArray(this.trackBuf.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.trackBuf.vertexCount);
    }

    // Cached static 3D park models (trees, landmarks, stalls, huts, lamps, benches, zoo barriers)
    if (this.worldPropsBuf && this.worldPropsBuf.vertexCount > 0) {
      gl.bindVertexArray(this.worldPropsBuf.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.worldPropsBuf.vertexCount);
    }

    // Dynamic 3D animated flat rides, rising tower cabins & live 3D zoo animals
    if (models && this.cachedDynamicPropsCount > 0) {
      gl.bindVertexArray(this.dynamicPropsVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.cachedDynamicPropsCount);
    }

    // Dynamic cars across park + toggleable sculpted Front-Car Nose & Lap-Bar
    const carsMesh = buildDynamicCarsAndCockpitMesh(
      snapshot,
      splines,
      frame,
      activeSpline,
      activeLeadCarRowIndex,
      showCarOverlay,
    );
    if (carsMesh.vertexCount > 0) {
      gl.bindVertexArray(this.dynamicVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dynamicVbo);
      gl.bufferData(gl.ARRAY_BUFFER, carsMesh.vertices, gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, carsMesh.vertexCount);
    }

    // ------------------------------------------------------------------------
    // Pass 2: Procedural Sky Dome & Layered Cumulus/Cirrus Clouds (Early-Z at far plane!)
    // ------------------------------------------------------------------------
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.useProgram(this.skyProg);
    gl.uniform3f(
      this.skyLoc.uCamForward!,
      frame.camForward.x,
      frame.camForward.y,
      frame.camForward.z,
    );
    gl.uniform3f(this.skyLoc.uCamRight!, frame.camRight.x, frame.camRight.y, frame.camRight.z);
    gl.uniform3f(this.skyLoc.uCamUp!, frame.camUp.x, frame.camUp.y, frame.camUp.z);
    gl.uniform1f(this.skyLoc.uAspect!, aspect);
    gl.uniform1f(this.skyLoc.uTanHalfFov!, tanHalfFov);
    gl.uniform1f(this.skyLoc.uGolden!, golden);
    gl.uniform1f(this.skyLoc.uTime!, timeSec);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);

    // ------------------------------------------------------------------------
    // Pass 3: 3D Perspective Atlas Billboards (Guests, Staff, Balloons + unmapped fallbacks)
    // ------------------------------------------------------------------------
    const batches = collectPovBillboards(snapshot, map, pages, frame.eye, frame.camForward, models);
    if (batches.length > 0) {
      gl.useProgram(this.billboardProg);
      gl.uniformMatrix4fv(this.bbLoc.uViewProj!, false, viewProj);
      gl.uniform3f(this.bbLoc.uCamEye!, frame.eye.x, frame.eye.y, frame.eye.z);
      gl.uniform1f(this.bbLoc.uGolden!, golden);
      gl.uniform1i(this.bbLoc.uAtlas!, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindVertexArray(this.billboardVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.billboardVbo);

      for (const batch of batches) {
        const tex = this.pageTextures.get(batch.page);
        if (!tex || batch.vertexCount === 0) continue;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.bufferData(gl.ARRAY_BUFFER, batch.vertices, gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, batch.vertexCount);
      }
    }

    // ------------------------------------------------------------------------
    // Pass 4: Shimmering Translucent 3D Water Planes
    // ------------------------------------------------------------------------
    if (this.waterBuf && this.waterBuf.vertexCount > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(this.waterProg);
      gl.uniformMatrix4fv(this.waterLoc.uViewProj!, false, viewProj);
      gl.uniform3f(this.waterLoc.uCamEye!, frame.eye.x, frame.eye.y, frame.eye.z);
      gl.uniform1f(this.waterLoc.uGolden!, golden);
      gl.uniform1f(this.waterLoc.uTime!, timeSec);
      gl.bindVertexArray(this.waterBuf.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.waterBuf.vertexCount);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // ------------------------------------------------------------------------
    // Pass 4.5: Water-Ride 3D Bow-Wave Splash Plumes, Spray Droplets & Wake Foam
    // ------------------------------------------------------------------------
    const splashBatch = this.waterSplash.updateAndBuildVertices(
      activeSpline,
      frame,
      map,
      timeSec,
      onSplash,
    );
    if (splashBatch.vertexCount > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(this.splashProg);
      gl.uniformMatrix4fv(this.splashLoc.uViewProj!, false, viewProj);
      gl.uniform3f(this.splashLoc.uCamRight!, frame.camRight.x, frame.camRight.y, frame.camRight.z);
      gl.uniform3f(this.splashLoc.uCamUp!, frame.camUp.x, frame.camUp.y, frame.camUp.z);
      gl.uniform1f(this.splashLoc.uGolden!, golden);
      gl.uniform1f(this.splashLoc.uTime!, timeSec);
      gl.bindVertexArray(this.splashVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.splashVbo);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        splashBatch.data.subarray(0, splashBatch.vertexCount * SPLASH_VERTEX_STRIDE),
      );
      gl.drawArrays(gl.TRIANGLES, 0, splashBatch.vertexCount);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // ------------------------------------------------------------------------
    // Pass 5: Golden Hour Glowing Amber Pathway Lamp Halos & Park Lights
    // ------------------------------------------------------------------------
    if (golden > 0.01) {
      if (this.cachedLightsTick !== Math.floor(snapshot.tick / 20)) {
        this.cachedLightsTick = Math.floor(snapshot.tick / 20);
        this.cachedLights = collectPovLights(snapshot, map, models !== null);
      }
      if (this.cachedLights.length > 0) {
        const lightData = new Float32Array(this.cachedLights.length * 6 * 7);
        let lo = 0;
        const corners: ReadonlyArray<[number, number]> = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, -1],
          [1, 1],
          [-1, 1],
        ];
        for (const light of this.cachedLights) {
          const flicker = 0.88 + 0.12 * Math.sin(timeSec * 3.1 + light.phase);
          const strength = light.strength * flicker;
          for (const [cx, cy] of corners) {
            lightData[lo++] = light.x;
            lightData[lo++] = light.y;
            lightData[lo++] = light.z;
            lightData[lo++] = cx;
            lightData[lo++] = cy;
            lightData[lo++] = light.radius;
            lightData[lo++] = strength;
          }
        }
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.depthMask(false);
        gl.useProgram(this.lightProg);
        gl.uniformMatrix4fv(this.lightLoc.uViewProj!, false, viewProj);
        gl.uniform3f(
          this.lightLoc.uCamRight!,
          frame.camRight.x,
          frame.camRight.y,
          frame.camRight.z,
        );
        gl.uniform3f(this.lightLoc.uCamUp!, frame.camUp.x, frame.camUp.y, frame.camUp.z);
        gl.uniform1f(this.lightLoc.uIntensity!, 0.92 * golden);
        gl.bindVertexArray(this.lightVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.lightVbo);
        gl.bufferData(gl.ARRAY_BUFFER, lightData, gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, this.cachedLights.length * 6);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
    }

    // ------------------------------------------------------------------------
    // Pass 6: Translucent Camera-Lens Water Droplets & Splash Mist Overlay
    // ------------------------------------------------------------------------
    if (this.waterSplash.lensWetness > 0.001) {
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.lensProg);
      gl.uniform1f(this.lensLoc.uAspect!, aspect);
      gl.uniform1f(this.lensLoc.uWetness!, this.waterSplash.lensWetness);
      gl.uniform1f(this.lensLoc.uImpactAge!, this.waterSplash.lensImpactAge);
      gl.uniform1f(this.lensLoc.uGolden!, golden);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);
    }

    gl.bindVertexArray(null);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    this.deleteStaticBuffer(this.terrainBuf);
    this.deleteStaticBuffer(this.pathsBuf);
    this.deleteStaticBuffer(this.waterBuf);
    this.deleteStaticBuffer(this.trackBuf);
    this.deleteStaticBuffer(this.worldPropsBuf);
    this.terrainBuf = null;
    this.pathsBuf = null;
    this.waterBuf = null;
    this.trackBuf = null;
    this.worldPropsBuf = null;

    gl.deleteVertexArray(this.emptyVao);
    gl.deleteVertexArray(this.dynamicVao);
    gl.deleteBuffer(this.dynamicVbo);
    gl.deleteVertexArray(this.dynamicPropsVao);
    gl.deleteBuffer(this.dynamicPropsVbo);
    gl.deleteVertexArray(this.billboardVao);
    gl.deleteBuffer(this.billboardVbo);
    gl.deleteVertexArray(this.lightVao);
    gl.deleteBuffer(this.lightVbo);
    gl.deleteVertexArray(this.splashVao);
    gl.deleteBuffer(this.splashVbo);

    for (const tex of this.pageTextures.values()) gl.deleteTexture(tex);
    this.pageTextures.clear();

    if (this.shadowFbo) gl.deleteFramebuffer(this.shadowFbo);
    if (this.shadowTex) gl.deleteTexture(this.shadowTex);
    gl.deleteProgram(this.shadowProg);
    gl.deleteProgram(this.skyProg);
    gl.deleteProgram(this.litProg);
    gl.deleteProgram(this.waterProg);
    gl.deleteProgram(this.billboardProg);
    gl.deleteProgram(this.lightProg);
    gl.deleteProgram(this.splashProg);
    gl.deleteProgram(this.lensProg);
  }
}

/**
 * Lightweight 3D software Canvas2D fallback when WebGL2 is unavailable.
 * Projects the sunlit sky, cumulus clouds, rolling countryside hills, distant treelines,
 * 3D coaster tracks with ties/supports, and sculpted front car smoothly in perspective.
 */
export class CoasterPovCanvas2DFallback {
  private readonly ctx: CanvasRenderingContext2D | null;
  private cachedFingerprint = '';
  private cachedSplines: Map<number, PovTrackSpline> = new Map();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d');
  }

  getSplines(snapshot: Snapshot): Map<number, PovTrackSpline> {
    const fp = trackLayoutFingerprint(snapshot);
    if (fp !== this.cachedFingerprint) {
      this.cachedFingerprint = fp;
      this.cachedSplines = buildAllPovTracksFromSnapshot(snapshot);
    }
    return this.cachedSplines;
  }

  render(params: PovRenderParams): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (w === 0 || h === 0) return;

    const { frame, lighting, snapshot, map, activeSpline, activeLeadCarRowIndex, showCarOverlay } =
      params;
    const golden = lighting === 'golden-hour';

    // Camera-pitch-aware horizon height + heading parallax for rolling countryside hills & clouds
    const pitchFrac = Math.max(-0.42, Math.min(0.42, frame.camForward.y * 0.72));
    const horizonY = h * (0.52 + pitchFrac);
    const headingAngle = Math.atan2(frame.camForward.z, frame.camForward.x);

    // Rich sunlit sky & warm meadow ground gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, Math.max(1, horizonY));
    if (golden) {
      skyGrad.addColorStop(0, '#141a46');
      skyGrad.addColorStop(0.55, '#c44b2c');
      skyGrad.addColorStop(1, '#ffd278');
    } else {
      skyGrad.addColorStop(0, '#1658c4');
      skyGrad.addColorStop(0.55, '#5ca8f2');
      skyGrad.addColorStop(1, '#d8eefc');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, Math.max(0, horizonY + 2));

    // Crisp sunlit cumulus cloud puffs drifting across upper sky (separate subpaths so zero notch artifacts!)
    if (horizonY > 24) {
      const fillPuff = (px: number, py: number, prx: number, pry: number) => {
        ctx.beginPath();
        ctx.ellipse(px, py, prx, pry, 0, 0, Math.PI * 2);
        ctx.fill();
      };
      for (let i = 0; i < 8; i++) {
        const baseX = ((((i * 0.19 - headingAngle * 0.22) % 1) + 1) % 1) * (w + 260) - 130;
        const cy = horizonY * (0.18 + (i % 4) * 0.16);
        const rx = w * (0.062 + (i % 3) * 0.024);
        const ry = rx * 0.34;
        // Soft cool-shaded cumulus belly underneath
        ctx.fillStyle = golden ? 'rgba(218, 128, 92, 0.42)' : 'rgba(182, 206, 232, 0.56)';
        fillPuff(baseX, cy + ry * 0.28, rx * 1.02, ry * 0.72);
        // Bright sunlit cumulus crown puffs
        ctx.fillStyle = golden ? 'rgba(255, 204, 138, 0.62)' : 'rgba(255, 253, 248, 0.88)';
        fillPuff(baseX - rx * 0.48, cy + ry * 0.22, rx * 0.62, ry * 0.72);
        fillPuff(baseX + rx * 0.52, cy + ry * 0.18, rx * 0.66, ry * 0.76);
        fillPuff(baseX, cy - ry * 0.06, rx * 0.88, ry * 0.94);
      }
    }

    // Layered rolling countryside hills & misty ridges along the horizon
    const drawHillLayer = (
      baseY: number,
      amp: number,
      freq: number,
      phase: number,
      fill: string,
    ) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(0, h);
      const steps = 40;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const a = u * Math.PI * 2 * freq + headingAngle * (1.2 + freq * 0.4) + phase;
        const y =
          baseY -
          (Math.sin(a) * 0.55 + Math.cos(a * 1.9 + phase) * 0.32 + Math.sin(a * 3.1) * 0.13 + 0.8) *
            amp;
        ctx.lineTo(u * w, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    };
    drawHillLayer(horizonY + 8, h * 0.06, 1.1, 0.4, golden ? '#6f4a50' : '#96b9ab');
    drawHillLayer(horizonY + 14, h * 0.042, 1.7, 2.1, golden ? '#4e3f35' : '#6b9d50');

    // Warm sunlit park meadow ground below horizon
    const groundGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    if (golden) {
      groundGrad.addColorStop(0, '#44462c');
      groundGrad.addColorStop(1, '#202619');
    } else {
      groundGrad.addColorStop(0, '#72a846');
      groundGrad.addColorStop(0.45, '#598d36');
      groundGrad.addColorStop(1, '#3e6b27');
    }
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, horizonY + 8, w, Math.max(0, h - horizonY));

    // Project 3D track splines in software perspective
    const splines = this.getSplines(snapshot);
    const aspect = w / Math.max(1, h);
    const proj = perspectiveMat4(FOV_Y_RAD, aspect, NEAR_PLANE, FAR_PLANE);
    const view = viewMat4(frame.eye, frame.camRight, frame.camUp, frame.camForward);
    const vp = multiplyMat4(proj, view);

    const projectPt = (x: number, y: number, z: number): [number, number] | null => {
      const cw = vp[3]! * x + vp[7]! * y + vp[11]! * z + vp[15]!;
      if (cw <= NEAR_PLANE) return null;
      const cx = (vp[0]! * x + vp[4]! * y + vp[8]! * z + vp[12]!) / cw;
      const cy = (vp[1]! * x + vp[5]! * y + vp[9]! * z + vp[13]!) / cw;
      return [(cx * 0.5 + 0.5) * w, (0.5 - cy * 0.5) * h];
    };

    const rgbCss = (r: number, g: number, b: number): string =>
      `rgb(${Math.max(0, Math.min(255, Math.round(r * 255)))},${Math.max(
        0,
        Math.min(255, Math.round(g * 255)),
      )},${Math.max(0, Math.min(255, Math.round(b * 255)))})`;

    ctx.lineWidth = Math.max(2, w / 420);
    for (const spline of splines.values()) {
      const cols = defaultTrackColors(spline.style, spline.rideId, spline.trackColourIndex);
      const isWater = spline.style === 'water' || spline.style === 'trough';
      const rise = spline.railRiseTiles;
      const halfGauge = isWater ? 0.2 : spline.style === 'wood' ? 0.155 : 0.145;

      // Ground supports & crossties in Canvas2D fallback for grounded depth
      ctx.strokeStyle = rgbCss(
        cols.support[0] * 0.85,
        cols.support[1] * 0.85,
        cols.support[2] * 0.85,
      );
      ctx.lineWidth = Math.max(1.5, w / 640);
      ctx.beginPath();
      for (let i = 0; i < spline.count; i += 6) {
        const o = i * 3;
        const sx = spline.pos[o]!;
        const sy = spline.pos[o + 1]!;
        const sz = spline.pos[o + 2]!;
        if ((sx - frame.eye.x) ** 2 + (sz - frame.eye.z) ** 2 > 1800) continue;
        const gY = terrainHeightAt3D(map, sx, sz);
        if (sy - gY > 0.25 && spline.up[o + 1]! > 0.3) {
          const pTop = projectPt(sx, sy - 0.06, sz);
          const pBot = projectPt(sx, gY, sz);
          if (pTop && pBot) {
            ctx.moveTo(pTop[0], pTop[1]);
            ctx.lineTo(pBot[0], pBot[1]);
          }
        }
      }
      ctx.stroke();

      // Track crossties
      if (!isWater) {
        ctx.strokeStyle = rgbCss(cols.spine[0] * 0.82, cols.spine[1] * 0.82, cols.spine[2] * 0.82);
        ctx.lineWidth = Math.max(1.5, w / 520);
        ctx.beginPath();
        for (let i = 0; i < spline.count; i += 2) {
          const o = i * 3;
          const dx = spline.pos[o]! - frame.eye.x;
          const dz = spline.pos[o + 2]! - frame.eye.z;
          if (dx * dx + dz * dz > 900) continue;
          const pL = projectPt(
            spline.pos[o]! - spline.right[o]! * halfGauge + spline.up[o]! * (rise - 0.03),
            spline.pos[o + 1]! -
              spline.right[o + 1]! * halfGauge +
              spline.up[o + 1]! * (rise - 0.03),
            spline.pos[o + 2]! -
              spline.right[o + 2]! * halfGauge +
              spline.up[o + 2]! * (rise - 0.03),
          );
          const pR = projectPt(
            spline.pos[o]! + spline.right[o]! * halfGauge + spline.up[o]! * (rise - 0.03),
            spline.pos[o + 1]! +
              spline.right[o + 1]! * halfGauge +
              spline.up[o + 1]! * (rise - 0.03),
            spline.pos[o + 2]! +
              spline.right[o + 2]! * halfGauge +
              spline.up[o + 2]! * (rise - 0.03),
          );
          if (pL && pR) {
            ctx.moveTo(pL[0], pL[1]);
            ctx.lineTo(pR[0], pR[1]);
          }
        }
        ctx.stroke();
      }
      ctx.lineWidth = Math.max(2, w / 420);

      // Water flume channel blue ribbon fill in Canvas2D fallback (culled to nearby visible segments)
      if (isWater) {
        ctx.fillStyle = golden ? 'rgba(64, 128, 168, 0.78)' : 'rgba(42, 152, 214, 0.85)';
        ctx.beginPath();
        for (let i = 0; i < spline.count - 1; i++) {
          const a = i * 3;
          const dx = spline.pos[a]! - frame.eye.x;
          const dz = spline.pos[a + 2]! - frame.eye.z;
          if (dx * dx + dz * dz > 1024) continue;
          const b = (i + 1) * 3;
          const p0 = projectPt(
            spline.pos[a]! - spline.right[a]! * 0.19,
            spline.pos[a + 1]! + 0.01,
            spline.pos[a + 2]! - spline.right[a + 2]! * 0.19,
          );
          const p1 = projectPt(
            spline.pos[a]! + spline.right[a]! * 0.19,
            spline.pos[a + 1]! + 0.01,
            spline.pos[a + 2]! + spline.right[a + 2]! * 0.19,
          );
          const p2 = projectPt(
            spline.pos[b]! + spline.right[b]! * 0.19,
            spline.pos[b + 1]! + 0.01,
            spline.pos[b + 2]! + spline.right[b + 2]! * 0.19,
          );
          const p3 = projectPt(
            spline.pos[b]! - spline.right[b]! * 0.19,
            spline.pos[b + 1]! + 0.01,
            spline.pos[b + 2]! - spline.right[b + 2]! * 0.19,
          );
          if (!p0 || !p1 || !p2 || !p3) continue;
          ctx.moveTo(p0[0], p0[1]);
          ctx.lineTo(p1[0], p1[1]);
          ctx.lineTo(p2[0], p2[1]);
          ctx.lineTo(p3[0], p3[1]);
          ctx.closePath();
        }
        ctx.fill();
      }

      ctx.strokeStyle = golden
        ? rgbCss(
            Math.min(1, cols.rail[0] * 1.05 + 0.12),
            cols.rail[1] * 0.85 + 0.05,
            cols.rail[2] * 0.65,
          )
        : rgbCss(cols.rail[0], cols.rail[1], cols.rail[2]);

      for (const side of [-halfGauge, halfGauge]) {
        ctx.beginPath();
        let drawing = false;
        for (let i = 0; i < spline.count; i++) {
          const o = i * 3;
          const pt = projectPt(
            spline.pos[o]! + spline.right[o]! * side + spline.up[o]! * rise,
            spline.pos[o + 1]! + spline.right[o + 1]! * side + spline.up[o + 1]! * rise,
            spline.pos[o + 2]! + spline.right[o + 2]! * side + spline.up[o + 2]! * rise,
          );
          if (!pt) {
            drawing = false;
            continue;
          }
          if (!drawing) {
            ctx.moveTo(pt[0], pt[1]);
            drawing = true;
          } else {
            ctx.lineTo(pt[0], pt[1]);
          }
        }
        ctx.stroke();
      }
    }

    // Software 3D depth-sorted rasterizer for sculpted dynamic cars & front-car cockpit
    const carsMesh = buildDynamicCarsAndCockpitMesh(
      snapshot,
      splines,
      frame,
      activeSpline,
      activeLeadCarRowIndex,
      showCarOverlay,
    );
    if (carsMesh.vertexCount >= 3) {
      const sunX = golden ? -0.74 : 0.55;
      const sunY = golden ? 0.145 : 0.68;
      const sunZ = golden ? -0.66 : -0.48;
      const sunInv = 1 / Math.hypot(sunX, sunY, sunZ);
      const lx = sunX * sunInv;
      const ly = sunY * sunInv;
      const lz = sunZ * sunInv;

      const tris: Array<{
        depth: number;
        ax: number;
        ay: number;
        bx: number;
        by: number;
        cx: number;
        cy: number;
        style: string;
      }> = [];
      const v = carsMesh.vertices;
      const triCount = Math.floor(carsMesh.vertexCount / 3);
      for (let t = 0; t < triCount; t++) {
        const o0 = t * 3 * LIT_VERTEX_STRIDE;
        const o1 = o0 + LIT_VERTEX_STRIDE;
        const o2 = o1 + LIT_VERTEX_STRIDE;

        const ax = v[o0]!;
        const ay = v[o0 + 1]!;
        const az = v[o0 + 2]!;
        const bx = v[o1]!;
        const by = v[o1 + 1]!;
        const bz = v[o1 + 2]!;
        const cx = v[o2]!;
        const cy = v[o2 + 1]!;
        const cz = v[o2 + 2]!;

        const p0 = projectPt(ax, ay, az);
        const p1 = projectPt(bx, by, bz);
        const p2 = projectPt(cx, cy, cz);
        if (!p0 || !p1 || !p2) continue;

        // Fast viewport frustum culling for distant off-screen park trains
        if (
          (p0[0] < -80 && p1[0] < -80 && p2[0] < -80) ||
          (p0[0] > w + 80 && p1[0] > w + 80 && p2[0] > w + 80) ||
          (p0[1] < -80 && p1[1] < -80 && p2[1] < -80) ||
          (p0[1] > h + 80 && p1[1] > h + 80 && p2[1] > h + 80)
        ) {
          continue;
        }

        const d0 =
          (ax - frame.eye.x) * frame.camForward.x +
          (ay - frame.eye.y) * frame.camForward.y +
          (az - frame.eye.z) * frame.camForward.z;
        const d1 =
          (bx - frame.eye.x) * frame.camForward.x +
          (by - frame.eye.y) * frame.camForward.y +
          (bz - frame.eye.z) * frame.camForward.z;
        const d2 =
          (cx - frame.eye.x) * frame.camForward.x +
          (cy - frame.eye.y) * frame.camForward.y +
          (cz - frame.eye.z) * frame.camForward.z;
        const avgDepth = (d0 + d1 + d2) / 3;
        if (avgDepth <= NEAR_PLANE || avgDepth > 48) continue;
        // Max-biased depth prevents elongated hood polygons from sorting in front of foreground restraints
        const depth = Math.max(d0, d1, d2) * 0.65 + avgDepth * 0.35;

        const mx = (ax + bx + cx) / 3;
        const my = (ay + by + cy) / 3;
        const mz = (az + bz + cz) / 3;
        const vx = frame.eye.x - mx;
        const vy = frame.eye.y - my;
        const vz = frame.eye.z - mz;

        let nx = (v[o0 + 3]! + v[o1 + 3]! + v[o2 + 3]!) / 3;
        let ny = (v[o0 + 4]! + v[o1 + 4]! + v[o2 + 4]!) / 3;
        let nz = (v[o0 + 5]! + v[o1 + 5]! + v[o2 + 5]!) / 3;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;
        const vInv = 1 / (Math.hypot(vx, vy, vz) || 1);
        const vnx = vx * vInv;
        const vny = vy * vInv;
        const vnz = vz * vInv;
        if (nx * vnx + ny * vny + nz * vnz < 0) {
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }

        const ar = (v[o0 + 6]! + v[o1 + 6]! + v[o2 + 6]!) / 3;
        const ag = (v[o0 + 7]! + v[o1 + 7]! + v[o2 + 7]!) / 3;
        const ab = (v[o0 + 8]! + v[o1 + 8]! + v[o2 + 8]!) / 3;
        const mat = v[o0 + 9]!;

        let r: number;
        let g: number;
        let b: number;
        if (mat === PovMaterial.Emissive) {
          r = Math.min(1, ar * 1.15);
          g = Math.min(1, ag * 1.15);
          b = Math.min(1, ab * 1.15);
        } else {
          const hemiT = ny * 0.5 + 0.5;
          const diff = Math.max(0, (nx * lx + ny * ly + nz * lz + 0.26) / 1.26);
          const hx = lx + vnx;
          const hy = ly + vny;
          const hz = lz + vnz;
          const hInv = 1 / (Math.hypot(hx, hy, hz) || 1);
          const ndh = Math.max(0, (nx * hx + ny * hy + nz * hz) * hInv);
          const specStr =
            mat === PovMaterial.GlossCar
              ? 0.45
              : mat === PovMaterial.Glass
                ? 0.65
                : mat === PovMaterial.SteelTrack
                  ? 0.38
                  : 0.1;
          const spec = Math.pow(ndh, 24) * specStr;
          const ambR = (golden ? 0.22 : 0.34) + hemiT * (golden ? 0.08 : 0.16);
          const ambG = (golden ? 0.14 : 0.38) + hemiT * (golden ? 0.06 : 0.2);
          const ambB = (golden ? 0.2 : 0.42) + hemiT * (golden ? 0.14 : 0.28);
          const sunR = golden ? 1.08 : 0.82;
          const sunG = golden ? 0.6 : 0.78;
          const sunB = golden ? 0.3 : 0.72;
          r = ar * (ambR + sunR * diff) + spec;
          g = ag * (ambG + sunG * diff) + spec * (golden ? 0.75 : 0.96);
          b = ab * (ambB + sunB * diff) + spec * (golden ? 0.45 : 0.9);
        }

        tris.push({
          depth,
          ax: p0[0],
          ay: p0[1],
          bx: p1[0],
          by: p1[1],
          cx: p2[0],
          cy: p2[1],
          style: rgbCss(r, g, b),
        });
      }

      tris.sort((a, b) => b.depth - a.depth);
      ctx.lineWidth = 0.65;
      for (const tri of tris) {
        ctx.fillStyle = tri.style;
        ctx.beginPath();
        ctx.moveTo(tri.ax, tri.ay);
        ctx.lineTo(tri.bx, tri.by);
        ctx.lineTo(tri.cx, tri.cy);
        ctx.closePath();
        ctx.fill();
        if (tri.depth < 1.5) {
          ctx.strokeStyle = tri.style;
          ctx.stroke();
        }
      }
    }
  }

  dispose(): void {
    // Nothing to release for 2D context
  }
}
