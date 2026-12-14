import { CanvasTunnels } from './coaster-pov-tunnels';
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
  buildWaterField,
  splitOceanFromLitMesh,
  buildWaterMesh,
  collectPovBillboards,
  collectPovLights,
  defaultTrackColors,
  LIT_VERTEX_STRIDE,
  pathsLayoutFingerprint,
  PovMaterial,
  povFallbackSupportColumns,
  PovWaterKind,
  terrainLayoutFingerprint,
  WATER_VERTEX_STRIDE,
  waterLayoutFingerprint,
} from './coaster-pov-mesh';
import { HifiCarBakery } from './coaster-pov-car-bakery';
import { PovClearanceField } from './coaster-pov-clearance';
import { colorHifiCar } from './coaster-pov-vehicles';
import { colorTrackKit, type TrackKitInstance } from './coaster-pov-track-kit';
import {
  boundsInFrustum,
  boxInFrustum,
  buildTriangleBlockBounds,
  CULL_BLOCK_TRIANGLES,
  frustumPlanes,
  indexTriangleList,
  instanceBoxBounds,
  sphereInFrustum,
  vertexBounds,
  visibleBlockRanges,
} from './coaster-pov-culling';
import type { PovHifiCarInstance } from './coaster-pov-mesh';
import type { LitMeshData, PovLightPoint, WaterMeshData } from './coaster-pov-mesh';
import {
  detectPovHorizonBiome,
  POV_HORIZON_BIOME_INDEX,
  POV_HORIZON_CANVAS,
  POV_HORIZON_DAY_BELOW,
  POV_HORIZON_DAY_FOG,
  POV_HORIZON_GOLDEN_BELOW,
  type PovHorizonBiome,
  type PovHorizonSilhouette,
} from './coaster-pov-horizon';
import type { PovWorldModelProvider } from './coaster-pov-models';
import {
  getInstancedFoliageArchetypes,
  getInstancedFurnitureArchetypes,
  INST_ATTR_STRIDE,
  INST_MESH_VERTEX_STRIDE,
} from './coaster-pov-foliage';
import type {
  IndexedInstMesh,
  InstancedFoliageKind,
  InstancedFurnitureKind,
  InstancedPlacement,
  PovInstancedSceneData,
} from './coaster-pov-foliage';
import { createFoliageAtlasTexture, createWorldMaterialTextureArray } from './coaster-pov-textures';
import { POV_WATER_GLSL, POV_WATER_LOOK } from './coaster-pov-water';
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

const IDENTITY_MAT4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const FOV_Y_RAD = (68 * Math.PI) / 180;
export const POV_NEAR_PLANE = 0.035;
const NEAR_PLANE = POV_NEAR_PLANE;
const FAR_PLANE = 340;
const SHADOW_MAP_SIZE = 768;
const SHADOW_ORTHO_RADIUS = 40;
const INST_LOD0_DIST = 16;
const INST_GROUND_LOD0_DIST = 14;
const INST_LOD1_DIST = 175;
/** Bolted track hardware is drawn at full detail within this many tiles of the rider. */
const TRACK_KIT_NEAR_DIST = 8;
/** Two-digit lowercase hex for each byte value. */
const HEX_BYTE: readonly string[] = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, '0'),
);

/** `#rrggbb` for linear 0–1 channels, rounded and clamped like the Canvas2D `rgb()` colours. */
function cssHexColor(r: number, g: number, b: number): string {
  return (
    '#' +
    HEX_BYTE[Math.max(0, Math.min(255, Math.round(r * 255)))]! +
    HEX_BYTE[Math.max(0, Math.min(255, Math.round(g * 255)))]! +
    HEX_BYTE[Math.max(0, Math.min(255, Math.round(b * 255)))]!
  );
}

/** Projected Canvas2D triangles in reusable typed storage. */
class CanvasTriangleList {
  xy = new Float64Array(0);
  depth = new Float64Array(0);
  style: string[] = [];
  private order = new Uint32Array(0);
  private tmp = new Uint32Array(0);

  reserve(n: number): this {
    if (this.depth.length < n) {
      const cap = Math.max(n, this.depth.length * 2);
      this.xy = new Float64Array(cap * 6);
      this.depth = new Float64Array(cap);
      this.order = new Uint32Array(cap);
      this.tmp = new Uint32Array(cap);
    }
    return this;
  }

  /**
   * Indices of the first `n` triangles by descending depth, equal depths in index order (the
   * order a stable `sort((a, b) => b.depth - a.depth)` gives). Bottom-up merge sort.
   */
  sortByDepthDescending(n: number): Uint32Array {
    let src = this.order;
    let dst = this.tmp;
    for (let i = 0; i < n; i++) src[i] = i;
    const d = this.depth;
    for (let width = 1; width < n; width *= 2) {
      for (let lo = 0; lo < n; lo += width * 2) {
        const mid = Math.min(lo + width, n);
        const hi = Math.min(lo + width * 2, n);
        let a = lo;
        let b = mid;
        let o = lo;
        while (a < mid && b < hi) {
          dst[o++] = d[src[a]!]! >= d[src[b]!]! ? src[a++]! : src[b++]!;
        }
        while (a < mid) dst[o++] = src[a++]!;
        while (b < hi) dst[o++] = src[b++]!;
      }
      const t = src;
      src = dst;
      dst = t;
    }
    return src;
  }
}

/** Canvas2D draws car triangles up to this view depth (tiles). */
const CANVAS_CAR_MAX_DEPTH = 48;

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

/** Builds a texel-snapped directional sun shadow ViewProj matrix centered on the rider so 360° head-look stays shadow-stable. */
function buildSunShadowViewProj(eye: Vec3, golden: number): Float32Array {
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

  // Center shadow box on the rider car so 360° head-look (including looking back at trailing cars!)
  // keeps crisp grounded shadows and never triggers redundant shadow-map redraws.
  const rawCx = eye.x;
  const rawCy = Math.max(0.5, eye.y * 0.45);
  const rawCz = eye.z;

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

const INST_SHADOW_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 2) in vec2 aUv;
layout(location = 5) in vec4 aInstPosScale;
layout(location = 6) in vec4 aInstRotLean;

uniform mat4 uShadowViewProj;
out vec2 vUv;

void main() {
  float cy = cos(aInstRotLean.x);
  float sy = sin(aInstRotLean.x);
  vec3 sPos = vec3(aPos.x * aInstPosScale.w, aPos.y * aInstRotLean.y, aPos.z * aInstPosScale.w);
  vec3 worldPos = aInstPosScale.xyz + vec3(
    sPos.x * cy - sPos.z * sy + sPos.y * aInstRotLean.z,
    sPos.y,
    sPos.x * sy + sPos.z * cy + sPos.y * aInstRotLean.w
  );
  vUv = aUv;
  gl_Position = uShadowViewProj * vec4(worldPos, 1.0);
}`;

const INST_SHADOW_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uFoliageAtlas;
uniform float uAlphaCutout;
void main() {
  if (uAlphaCutout > 0.5 && texture(uFoliageAtlas, vUv).a < 0.42) discard;
}`;

const INST_OPAQUE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in float aMat;
layout(location = 5) in vec4 aInstPosScale;
layout(location = 6) in vec4 aInstRotLean;
layout(location = 7) in vec4 aInstTint;

uniform mat4 uViewProj;
uniform mat4 uShadowViewProj;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out vec3 vColor;
out float vMat;
out vec4 vShadowPos;

void main() {
  float cy = cos(aInstRotLean.x);
  float sy = sin(aInstRotLean.x);
  vec3 sPos = vec3(aPos.x * aInstPosScale.w, aPos.y * aInstRotLean.y, aPos.z * aInstPosScale.w);
  vec3 worldPos = aInstPosScale.xyz + vec3(
    sPos.x * cy - sPos.z * sy + sPos.y * aInstRotLean.z,
    sPos.y,
    sPos.x * sy + sPos.z * cy + sPos.y * aInstRotLean.w
  );
  vec3 worldN = normalize(vec3(
    aNormal.x * cy - aNormal.z * sy,
    aNormal.y,
    aNormal.x * sy + aNormal.z * cy
  ));
  vWorldPos = worldPos;
  vNormal = worldN;
  vUv = aUv;
  vColor = aColor;
  vMat = aMat;
  vShadowPos = uShadowViewProj * vec4(worldPos + worldN * 0.055, 1.0);
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}`;

const INST_OPAQUE_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
precision highp sampler2DArray;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in vec3 vColor;
in float vMat;
in vec4 vShadowPos;

uniform vec3 uCamEye;
uniform float uGolden;
uniform vec3 uHorizonFog;
uniform sampler2DShadow uShadowMap;
uniform float uShadowTexel;
uniform sampler2DArray uMatTextures;

out vec4 outColor;

float sampleShadow(vec4 sp, float dist) {
  vec3 proj = sp.xyz / max(0.0001, sp.w);
  proj = proj * 0.5 + 0.5;
  if (proj.x <= 0.01 || proj.x >= 0.99 || proj.y <= 0.01 || proj.y >= 0.99 || proj.z >= 0.998 || proj.z <= 0.001) {
    return 1.0;
  }
  float refZ = proj.z - 0.0020;
  float s;
  if (dist > 18.0) {
    s = texture(uShadowMap, vec3(proj.xy, refZ));
  } else {
    float t = uShadowTexel * 0.72;
    s =
      texture(uShadowMap, vec3(proj.xy + vec2( t,  t), refZ)) * 0.5 +
      texture(uShadowMap, vec3(proj.xy + vec2(-t, -t), refZ)) * 0.5;
  }
  float edge = max(abs(proj.x - 0.5), abs(proj.y - 0.5)) * 2.0;
  return mix(s, 1.0, smoothstep(0.82, 0.98, edge));
}

vec3 bumpFromHeight(vec3 N, vec3 pos, float h) {
  vec3 dpdx = dFdx(pos);
  vec3 dpdy = dFdy(pos);
  float dhdx = dFdx(h);
  float dhdy = dFdy(h);
  vec3 r1 = cross(dpdy, N);
  vec3 r2 = cross(N, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
  return normalize(abs(det) * N - grad);
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamEye - vWorldPos);
  bool isLeaf = (vMat > 7.5 && vMat < 8.5);
  // Thin two-sided leaflets keep their sky-facing normal (lit from above, sun shows through from
  // below) instead of turning toward a viewer underneath, which shaded them as dark undersides
  if (isLeaf) N = normalize(vec3(N.x, max(N.y, 0.2), N.z));
  else if (dot(N, V) < 0.0) N = -N;
  float dist = length(uCamEye - vWorldPos);

  vec3 sunDayDir = normalize(vec3(0.55, 0.68, -0.48));
  vec3 sunGhDir = normalize(vec3(-0.74, 0.19, -0.66));
  vec3 L = normalize(mix(sunDayDir, sunGhDir, uGolden));

  vec3 albedo = vColor;
  bool isEmissive = (vMat > 6.5 && vMat < 7.5);
  bool isWood = (vMat > 4.5 && vMat < 5.5);
  bool isMasonry = (vMat > 9.5 && vMat < 10.5);
  bool isSteel = (vMat > 2.5 && vMat < 3.5);

  if (isWood) {
    // Bark texture on tree trunks & limbs, weathered timber planks on benches/bins; the bark's
    // luminance doubles as a height field so ridges and fissures catch the light up close
    float layer = abs(N.y) < 0.72 ? 1.0 : 2.0;
    vec3 barkTex = texture(uMatTextures, vec3(vUv, layer)).rgb * 2.0;
    albedo *= mix(vec3(1.0), barkTex, 0.85);
    float relief = (1.0 - smoothstep(3.0, 14.0, dist)) * (layer < 1.5 ? 1.0 : 0.0);
    N = bumpFromHeight(N, vWorldPos, dot(barkTex, vec3(0.3333)) * 0.0045 * relief);
  } else if (isMasonry) {
    vec3 stoneTex = texture(uMatTextures, vec3(vUv, 3.0)).rgb * 2.0;
    albedo *= mix(vec3(1.0), stoneTex, 0.78);
  }

  vec3 sunColor = mix(vec3(1.24, 1.11, 0.83), vec3(1.24, 0.64, 0.28), uGolden);
  vec3 skyFill = mix(vec3(0.32, 0.48, 0.72), vec3(0.24, 0.18, 0.36), uGolden);
  vec3 groundFill = mix(vec3(0.24, 0.30, 0.18), vec3(0.18, 0.11, 0.13), uGolden);
  vec3 hemi = mix(groundFill, skyFill, N.y * 0.5 + 0.5);

  vec3 color;
  if (isEmissive) {
    color = albedo * mix(1.15, 1.56, uGolden) + vec3(0.26, 0.16, 0.04) * uGolden;
  } else {
    float shadowVis = dist < 54.0 ? sampleShadow(vShadowPos, dist) : 1.0;
    float effectiveShadow = mix(isLeaf ? 0.55 : 0.32, 1.0, shadowVis);
    float wrap = isLeaf ? 0.45 : 0.16;
    float wrapDiff = max(0.0, (dot(N, L) + wrap) / (1.0 + wrap));
    color = albedo * (hemi * mix(0.46, 0.44, uGolden) + sunColor * wrapDiff * mix(0.98, 1.05, uGolden) * effectiveShadow);
    if (isLeaf) {
      // Sun glowing through thin palm leaflets
      vec3 vd = normalize(vWorldPos - uCamEye);
      float back = pow(max(0.0, dot(vd, L)), 2.6);
      color += albedo * vec3(0.34, 0.4, 0.1) * back * 0.6 * effectiveShadow;
      vec3 Hh = normalize(L + V);
      color += sunColor * pow(max(0.0, dot(N, Hh)), 20.0) * 0.07 * effectiveShadow;
    }
    if (isSteel) {
      vec3 H = normalize(L + V);
      float spec = pow(max(0.0, dot(N, H)), 48.0) * 0.58 * effectiveShadow;
      color += sunColor * spec;
    }
  }

  vec3 viewDir = normalize(vWorldPos - uCamEye);
  float sunFogAmt = pow(max(0.0, dot(viewDir, L)), 4.0);
  vec3 dayFog = mix(uHorizonFog, vec3(0.93, 0.95, 0.92), sunFogAmt * 0.45);
  vec3 ghFog = mix(vec3(0.50, 0.26, 0.34), vec3(0.99, 0.64, 0.32), sunFogAmt * 0.85 + 0.15);
  vec3 fogCol = mix(dayFog, ghFog, uGolden);
  float fogFactor = 1.0 - exp(-dist * mix(0.0052, 0.0095, uGolden));
  color = mix(color, fogCol, clamp(fogFactor, 0.0, isEmissive ? 0.50 : 0.94));
  color = color / (1.0 + max(vec3(0.0), color - 0.88) * 0.42);
  outColor = vec4(color, 1.0);
}`;

const INST_FOLIAGE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 5) in vec4 aInstPosScale;
layout(location = 6) in vec4 aInstRotLean;
layout(location = 7) in vec4 aInstTint;

uniform mat4 uViewProj;
uniform mat4 uShadowViewProj;
uniform float uTime;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out vec3 vColor;
out vec4 vShadowPos;

void main() {
  float cy = cos(aInstRotLean.x);
  float sy = sin(aInstRotLean.x);
  vec3 sPos = vec3(aPos.x * aInstPosScale.w, aPos.y * aInstRotLean.y, aPos.z * aInstPosScale.w);
  vec3 worldPos = aInstPosScale.xyz + vec3(
    sPos.x * cy - sPos.z * sy + sPos.y * aInstRotLean.z,
    sPos.y,
    sPos.x * sy + sPos.z * cy + sPos.y * aInstRotLean.w
  );
  // Subtle organic wind breeze flutter in upper canopy (rooted firmly at ground!)
  float windAmp = clamp(sPos.y - 0.18, 0.0, 2.2) * 0.015;
  float breeze = sin(uTime * 1.7 + aInstTint.w + worldPos.x * 0.42 + worldPos.z * 0.36);
  worldPos.x += breeze * windAmp;
  worldPos.z += cos(uTime * 1.35 + aInstTint.w + worldPos.z * 0.4) * windAmp * 0.7;

  vec3 worldN = normalize(vec3(
    aNormal.x * cy - aNormal.z * sy,
    aNormal.y,
    aNormal.x * sy + aNormal.z * cy
  ));
  vWorldPos = worldPos;
  vNormal = worldN;
  vUv = aUv;
  vColor = clamp(aColor * aInstTint.rgb, 0.0, 1.35);
  vShadowPos = uShadowViewProj * vec4(worldPos + worldN * 0.06, 1.0);
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}`;

const INST_FOLIAGE_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in vec3 vColor;
in vec4 vShadowPos;

uniform vec3 uCamEye;
uniform float uGolden;
uniform vec3 uHorizonFog;
uniform sampler2DShadow uShadowMap;
uniform float uShadowTexel;
uniform sampler2D uFoliageAtlas;

out vec4 outColor;

float sampleShadow(vec4 sp, float dist) {
  vec3 proj = sp.xyz / max(0.0001, sp.w);
  proj = proj * 0.5 + 0.5;
  if (proj.x <= 0.01 || proj.x >= 0.99 || proj.y <= 0.01 || proj.y >= 0.99 || proj.z >= 0.998 || proj.z <= 0.001) {
    return 1.0;
  }
  float refZ = proj.z - 0.0024;
  float s = texture(uShadowMap, vec3(proj.xy, refZ));
  float edge = max(abs(proj.x - 0.5), abs(proj.y - 0.5)) * 2.0;
  return mix(s, 1.0, smoothstep(0.82, 0.98, edge));
}

void main() {
  vec4 tex = texture(uFoliageAtlas, vUv);
  if (tex.a < 0.42) discard;

  vec3 N = normalize(vec3(vNormal.x, max(vNormal.y, -0.10), vNormal.z));
  vec3 V = normalize(uCamEye - vWorldPos);
  float dist = length(uCamEye - vWorldPos);

  vec3 sunDayDir = normalize(vec3(0.55, 0.68, -0.48));
  vec3 sunGhDir = normalize(vec3(-0.74, 0.19, -0.66));
  vec3 L = normalize(mix(sunDayDir, sunGhDir, uGolden));

  // Crisp botanical leaf texture modulated by crown AO & per-tree species shade (zero wavy stripes!)
  vec3 albedo = tex.rgb * vColor * 1.12;

  vec3 sunColor = mix(vec3(1.24, 1.11, 0.83), vec3(1.26, 0.65, 0.28), uGolden);
  vec3 skyFill = mix(vec3(0.32, 0.49, 0.74), vec3(0.24, 0.18, 0.36), uGolden);
  vec3 groundFill = mix(vec3(0.24, 0.31, 0.18), vec3(0.18, 0.11, 0.13), uGolden);
  vec3 hemi = mix(groundFill, skyFill, N.y * 0.5 + 0.5);

  float shadowVis = dist < 54.0 ? sampleShadow(vShadowPos, dist) : 1.0;
  float effectiveShadow = mix(0.54, 1.0, shadowVis);
  float wrapDiff = max(0.0, (dot(N, L) + 0.45) / 1.45);
  vec3 color = albedo * (hemi * mix(0.56, 0.46, uGolden) + sunColor * wrapDiff * mix(0.98, 1.04, uGolden) * effectiveShadow);

  // Warm backlit sun translucency glowing through thin botanical leaves & needles!
  vec3 viewDir = normalize(vWorldPos - uCamEye);
  float sunBack = pow(max(0.0, dot(viewDir, L)), 2.8);
  float crownRim = pow(1.0 - max(0.0, dot(N, V)), 2.2) * max(0.0, N.y * 0.6 + 0.4);
  color += albedo * vec3(0.34, 0.40, 0.10) * (sunBack * 0.55 + crownRim * 0.32) * effectiveShadow * (1.0 - uGolden * 0.35);

  // Subtle sunlit waxy leaf cuticle glint
  vec3 H = normalize(L + V);
  float leafSpec = pow(max(0.0, dot(N, H)), 18.0) * 0.08 * effectiveShadow;
  color += sunColor * leafSpec;

  if (uGolden > 0.01) {
    float rim = pow(1.0 - max(0.0, dot(N, V)), 2.6);
    float sunAlign = max(0.0, dot(-V, L)) * 0.65 + 0.35;
    color += albedo * vec3(0.95, 0.52, 0.16) * sunBack * 0.72 * uGolden;
    color += vec3(0.98, 0.58, 0.22) * rim * sunAlign * 0.28 * uGolden;
    float silhouetteFade = smoothstep(20.0, 66.0, dist) * uGolden;
    color = mix(color, color * vec3(0.36, 0.26, 0.38), silhouetteFade * 0.54);
  }

  float sunFogAmt = pow(max(0.0, dot(viewDir, L)), 4.0);
  vec3 dayFog = mix(uHorizonFog, vec3(0.93, 0.95, 0.92), sunFogAmt * 0.45);
  vec3 ghFog = mix(vec3(0.50, 0.26, 0.34), vec3(0.99, 0.64, 0.32), sunFogAmt * 0.85 + 0.15);
  vec3 fogCol = mix(dayFog, ghFog, uGolden);
  float fogFactor = 1.0 - exp(-dist * mix(0.0052, 0.0095, uGolden));
  color = mix(color, fogCol, clamp(fogFactor, 0.0, 0.94));
  color = color / (1.0 + max(vec3(0.0), color - 0.88) * 0.42);

  outColor = vec4(color, 1.0);
}`;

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
uniform vec3 uHorizonBelowDay;
uniform vec3 uHorizonBelowGolden;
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

  // Soft biome-tinted horizon haze below eye horizon
  vec3 belowColor = mix(uHorizonBelowDay, uHorizonBelowGolden, uGolden);
  sky = mix(belowColor, sky, smoothstep(-0.16, 0.01, rd.y));

  outColor = vec4(sky, 1.0);
}`;

const LIT_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aMat;
// Per-instance transform columns for instanced track hardware
layout(location = 5) in vec4 aInst0;
layout(location = 6) in vec4 aInst1;
layout(location = 7) in vec4 aInst2;
layout(location = 8) in vec4 aInst3;

uniform mat4 uViewProj;
uniform mat4 uShadowViewProj;
uniform float uInstanced;
// Rigid model transform for GPU-resident car models (identity for world-space meshes)
uniform mat4 uModel;
// 1 when the mesh is in object space: procedural textures then follow the model, not the world
uniform float uObjSpace;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out float vMat;
out vec4 vShadowPos;
out vec3 vTexPos;

void main() {
  mat4 model = uInstanced > 0.5 ? mat4(aInst0, aInst1, aInst2, aInst3) : uModel;
  vec3 worldPos = (model * vec4(aPos, 1.0)).xyz;
  vec3 worldN = mat3(model) * aNormal;
  vWorldPos = worldPos;
  vNormal = worldN;
  vColor = aColor;
  vMat = aMat;
  vTexPos = (uObjSpace > 0.5 ? aPos : worldPos) * 6.0;
  vShadowPos = uShadowViewProj * vec4(worldPos + normalize(worldN) * 0.055, 1.0);
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}`;

const LIT_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
precision highp sampler2DArray;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in float vMat;
in vec4 vShadowPos;
in vec3 vTexPos;

uniform vec3 uCamEye;
uniform float uGolden;
uniform vec3 uHorizonFog;
uniform float uHorizonBiome;
uniform float uObjSpace;
uniform float uTime;
uniform sampler2DShadow uShadowMap;
uniform float uShadowTexel;
uniform sampler2DArray uMatTextures;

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

// Perturbs N by the screen-space gradient of a scalar height field (no tangents needed)
vec3 bumpFromHeight(vec3 N, vec3 pos, float h) {
  vec3 dpdx = dFdx(pos);
  vec3 dpdy = dFdy(pos);
  float dhdx = dFdx(h);
  float dhdy = dFdy(h);
  vec3 r1 = cross(dpdy, N);
  vec3 r2 = cross(N, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
  return normalize(abs(det) * N - grad);
}

// Sky/ground environment colour seen along a reflected ray
vec3 envColor(vec3 R, float golden) {
  vec3 sky = mix(vec3(0.52, 0.72, 0.95), vec3(0.98, 0.62, 0.36), golden);
  vec3 zenith = mix(vec3(0.30, 0.52, 0.86), vec3(0.42, 0.30, 0.52), golden);
  vec3 ground = mix(vec3(0.20, 0.25, 0.16), vec3(0.20, 0.13, 0.12), golden);
  vec3 up = mix(sky, zenith, smoothstep(0.15, 0.9, R.y));
  return mix(ground, up, smoothstep(-0.06, 0.08, R.y));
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
    s = texture(uShadowMap, vec3(proj.xy, refZ));
  } else {
    float t = uShadowTexel * 0.72;
    s =
      texture(uShadowMap, vec3(proj.xy + vec2( t,  t), refZ)) * 0.5 +
      texture(uShadowMap, vec3(proj.xy + vec2(-t, -t), refZ)) * 0.5;
  }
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
  bool isPaint = (vMat > 10.5 && vMat < 11.5);
  bool isCountryside = (vMat > 11.5 && vMat < 12.5);
  bool isOcean = (vMat > 12.5 && vMat < 13.5);

  if (isFoliage) {
    N = normalize(vec3(N.x, max(N.y, -0.14), N.z));
  } else if (dot(N, V) < 0.0) {
    N = -N;
  }

  float detailFade = 1.0 - smoothstep(14.0, 48.0, dist);

  // Crisp mipmapped procedural 2D material texture array (Grass, Bark, Wood/Shingles, Masonry/Cobblestone)
  if (vMat < 0.5) {
    vec2 wp = vWorldPos.xz;
    // Dual-scale rotated mipmapped grass-blade & clover texture (multiplicative contrast — zero blotchy camo!)
    vec2 rotWp = vec2(wp.x * 0.80 - wp.y * 0.60, wp.x * 0.60 + wp.y * 0.80);
    vec3 grassTexA = texture(uMatTextures, vec3(wp * 0.58, 0.0)).rgb * 2.0;
    vec3 grassTexB = texture(uMatTextures, vec3(rotWp * 1.48, 0.0)).rgb * 2.0;
    vec3 grassDetail = clamp(grassTexA * mix(vec3(1.0), grassTexB, detailFade * 0.72), 0.42, 1.55);

    float macroPatch =
      0.5 +
      0.24 * sin(wp.x * 0.18 + cos(wp.y * 0.15) * 1.2) +
      0.18 * cos(wp.y * 0.22 - sin(wp.x * 0.21) * 1.0);
    float isGreenTurf = smoothstep(0.02, 0.12, albedo.g - max(albedo.r * 0.92, albedo.b));
    vec3 warmMeadow = albedo * mix(vec3(1.0), vec3(1.24, 1.12, 0.56), isGreenTurf * (1.0 - uGolden * 0.7));
    vec3 sunlitPatchCol = mix(warmMeadow * vec3(0.88, 0.92, 0.86), warmMeadow * vec3(1.14, 1.09, 0.82), clamp(macroPatch, 0.0, 1.0));
    albedo = mix(albedo, sunlitPatchCol, isGreenTurf);
    // Luminance-only micro-detail on non-grass ground so sand, snow and rock never pick up a green cast
    vec3 neutralDetail = vec3(dot(grassDetail, vec3(0.3333)));
    albedo *= mix(vec3(1.0), mix(neutralDetail, grassDetail, isGreenTurf), isGreenTurf * 0.92 + 0.16);
  } else if (vMat < 1.5) {
    // Cliff walls: crisp geological rock strata + stone texture
    float layer = vWorldPos.y * 14.0 + sin(vWorldPos.x * 2.5 + vWorldPos.z * 2.5) * 0.6;
    float band = fract(layer);
    float ledge = band < 0.14 ? -0.16 : (band < 0.28 ? 0.10 : 0.0);
    vec2 cliffUv = vec2((vWorldPos.x + vWorldPos.z) * 0.55, vWorldPos.y * 1.1);
    vec3 stoneTex = texture(uMatTextures, vec3(cliffUv, 3.0)).rgb * 2.0;
    albedo *= (1.0 + sin(layer * 6.28318) * 0.06 + ledge) * mix(vec3(1.0), stoneTex, 0.45);
  } else if (vMat < 2.5) {
    // Footpaths: crisp mipmapped cobblestone / running-bond brick paving texture
    vec3 paveTex = texture(uMatTextures, vec3(vWorldPos.xz * 0.85, 3.0)).rgb * 2.0;
    albedo *= mix(vec3(1.0), paveTex, 0.88);
  } else if (vMat > 4.5 && vMat < 5.5) {
    // Weathered timber planks, wood grain & shingles (triplanar world UV)
    vec3 absN = abs(N);
    vec2 woodUv = absN.y > 0.6
      ? vWorldPos.xz * 0.75
      : (absN.x > absN.z ? vec2(vWorldPos.z, vWorldPos.y) : vec2(vWorldPos.x, vWorldPos.y)) * 0.85;
    vec3 woodTex = texture(uMatTextures, vec3(woodUv, 2.0)).rgb * 2.0;
    albedo *= mix(vec3(1.0), woodTex, 0.82);
  } else if (vMat > 5.5 && vMat < 6.5) {
    // Water flume channel shimmer
    float rip = sin(vWorldPos.x * 12.0 + uTime * 5.0) * cos(vWorldPos.z * 12.0 - uTime * 4.0);
    albedo += vec3(0.07, 0.09, 0.11) * rip;
  } else if (isFoliage) {
    // Subtle natural grass/leaf micro-texture on distant countryside ridges (zero wavy stripes!)
    vec3 leafTex = texture(uMatTextures, vec3(vWorldPos.xz * 0.35 + vWorldPos.y * 0.25, 0.0)).rgb * 2.0;
    albedo *= mix(vec3(1.0), leafTex, 0.72);
  } else if (isMasonry) {
    // Dressed stone/brick/concrete footing mipmapped masonry texture
    vec3 absN = abs(N);
    vec2 mUv = absN.y > 0.65
      ? vWorldPos.xz * 0.9
      : (absN.x > absN.z ? vec2(vWorldPos.z, vWorldPos.y) : vec2(vWorldPos.x, vWorldPos.y)) * 1.1;
    vec3 masonTex = texture(uMatTextures, vec3(mUv, 3.0)).rgb * 2.0;
    albedo *= mix(vec3(1.0), masonTex, 0.85);
  } else if (isCountryside) {
    // Biome horizon ground: neutral luminance grain (never tints snow, sand or rock green),
    // per-pixel slope rock and canyon strata so peaks and mesas read crisply at any vertex density
    vec2 wp = vWorldPos.xz;
    float grain = dot(texture(uMatTextures, vec3(wp * 0.27, 0.0)).rgb, vec3(0.3333)) * 2.0;
    vec2 rockUv = vec2((vWorldPos.x + vWorldPos.z) * 0.21, vWorldPos.y * 0.42);
    float rockLum = dot(texture(uMatTextures, vec3(rockUv, 3.0)).rgb, vec3(0.3333)) * 2.0;
    float steep = smoothstep(0.84, 0.58, N.y);
    float macro = noise2(wp * 0.045);
    if (uHorizonBiome < 1.5) {
      // Tundra: crisp snow crust, exposed dark alpine granite on steep faces
      vec3 granite = vec3(0.27, 0.28, 0.32) * (0.82 + 0.36 * macro);
      albedo = mix(albedo * mix(1.0, grain, 0.08), granite * mix(1.0, rockLum, 0.6), steep * 0.9);
    } else if (uHorizonBiome < 2.5) {
      // Desert: stratified terracotta canyon bands on mesa walls, fine dune-sand grain
      float layer = vWorldPos.y * 0.62 + sin(wp.x * 0.05 + wp.y * 0.043) * 0.32;
      float band = fract(layer);
      vec3 strata = band < 0.34
        ? vec3(0.60, 0.29, 0.18)
        : (band < 0.7 ? vec3(0.73, 0.43, 0.26) : vec3(0.83, 0.62, 0.43));
      albedo = mix(albedo * mix(1.0, grain, 0.14), strata * mix(1.0, rockLum, 0.45), steep);
    } else if (uHorizonBiome < 3.5) {
      // Tropical coast: soft beach-sand and island-jungle grain
      albedo *= mix(1.0, grain, 0.16);
    } else if (uHorizonBiome < 4.5) {
      // Savanna: dry golden grass grain, weathered granite on kopje faces
      vec3 kopje = vec3(0.55, 0.47, 0.39) * (0.85 + 0.3 * macro);
      albedo = mix(albedo * mix(1.0, grain, 0.3) * (0.92 + 0.16 * macro), kopje * mix(1.0, rockLum, 0.55), steep * 0.85);
    } else {
      // Highland: heather and moss grain, dark slate on crag faces
      vec3 slate = vec3(0.27, 0.29, 0.32) * (0.84 + 0.32 * macro);
      albedo = mix(albedo * mix(1.0, grain, 0.26), slate * mix(1.0, rockLum, 0.6), steep * 0.85);
    }
  } else if (isOcean) {
    // Ocean: gentle animated swell ripples that fade out toward the horizon
    vec2 wp = vWorldPos.xz;
    float r1 = sin(wp.x * 0.62 + uTime * 1.1 + sin(wp.y * 0.21) * 2.2);
    float r2 = sin(wp.y * 0.71 - uTime * 0.9 + sin(wp.x * 0.17) * 2.0);
    float rippleFade = 1.0 - smoothstep(30.0, 160.0, dist);
    N = normalize(vec3(r1 * 0.07 * rippleFade, 1.0, r2 * 0.07 * rippleFade));
  }

  // Hand-built vehicle and track materials (object-space on GPU car models, world-space otherwise).
  // 2D value noise on a skewed projection of vTexPos (metres) keeps the per-pixel cost low.
  bool isGloss = (vMat > 3.5 && vMat < 4.5);
  bool isSteel = (vMat > 2.5 && vMat < 3.5);
  bool isRubber = (vMat > 13.5 && vMat < 14.5);
  bool isUphol = (vMat > 14.5 && vMat < 15.5);
  bool isMetal = (vMat > 15.5 && vMat < 16.5);
  vec3 Ncoat = N;
  float nearFade = 1.0 - smoothstep(2.5, 9.0, dist);
  // Wrapped so the hash keeps full float precision far from the world origin
  vec2 tp = mod(vec2(vTexPos.x + vTexPos.y * 0.61, vTexPos.z - vTexPos.y * 0.47), 97.0);
  if (isGloss && uObjSpace > 0.5) {
    // Gel-coat orange peel under a smooth clear coat (only where it can be resolved)
    if (nearFade > 0.0) N = bumpFromHeight(N, vWorldPos, noise2(tp * 160.0) * 0.00003 * nearFade);
  } else if (isSteel) {
    // Painted structural steel: mottled film build, finer variation up close
    float mott = noise2(tp * 3.1);
    if (dist < 14.0) mott = mott * 0.6 + noise2(tp * 23.0) * 0.4;
    albedo *= 0.9 + 0.18 * mott;
  } else if (isRubber) {
    float grit = noise2(tp * 260.0);
    albedo *= 0.86 + 0.26 * grit;
  } else if (isUphol) {
    // Pebble-grain vinyl
    float grain = noise2(tp * 420.0);
    albedo *= 0.9 + 0.2 * grain;
    if (nearFade > 0.0) N = bumpFromHeight(N, vWorldPos, grain * 0.000045 * nearFade);
  } else if (isMetal) {
    // Brushed / polished metal: fine directional streaks along the part
    float brush = noise2(vec2(tp.x * 900.0, tp.y * 18.0));
    albedo *= 0.9 + 0.16 * brush;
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
    float specPower = isOcean ? 110.0 : isGlass ? 72.0 : ((vMat > 2.5 && vMat < 4.5) ? 54.0 : (isPaint ? 26.0 : 16.0));
    float specStrength = isOcean
      ? 0.75
      : isGlass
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
    if (isRubber) {
      specPower = 10.0;
      specStrength = 0.05;
    } else if (isUphol) {
      specPower = 22.0;
      specStrength = 0.14;
    } else if (isMetal) {
      specPower = 96.0;
      specStrength = 1.1;
    } else if (isGloss && uObjSpace > 0.5) {
      specPower = 34.0;
      specStrength = 0.28;
    }
    float spec = pow(max(0.0, dot(N, H)), specPower) * specStrength * effectiveShadow;
    color += sunColor * spec;
    if (isGloss && uObjSpace > 0.5) {
      // Clear coat: sharp sun glint plus a Fresnel-weighted sky/ground reflection
      float coat = pow(max(0.0, dot(Ncoat, H)), 260.0) * 1.6 * effectiveShadow;
      float fres = 0.04 + 0.96 * pow(1.0 - max(0.0, dot(Ncoat, V)), 5.0);
      color += sunColor * coat;
      color = mix(color, envColor(reflect(-V, Ncoat), uGolden), clamp(fres * 0.55 + 0.03, 0.0, 0.38));
    } else if (isMetal) {
      float fres = 0.5 + 0.5 * pow(1.0 - max(0.0, dot(N, V)), 5.0);
      vec3 env = envColor(reflect(-V, N), uGolden);
      color = mix(color, env * albedo * 1.25, clamp(fres * 0.62, 0.0, 0.8));
    } else if (isUphol) {
      // Soft vinyl sheen at grazing angles
      color += albedo * hemi * pow(1.0 - max(0.0, dot(N, V)), 3.0) * 0.5;
    }

    // Sky/sunset Fresnel reflections on glass panels, aquarium walls & glossy fiberglass cars
    if (isOcean) {
      float fresnel = pow(1.0 - max(0.0, dot(N, V)), 4.0);
      vec3 reflSky = mix(vec3(0.62, 0.84, 0.98), vec3(1.0, 0.6, 0.32), uGolden);
      color = mix(color, reflSky, clamp(0.04 + fresnel * 0.4, 0.0, 0.36));
    } else if (isGlass) {
      float fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.4);
      vec3 reflSky = mix(vec3(0.56, 0.82, 0.99), vec3(1.0, 0.62, 0.30), uGolden);
      color = mix(color, reflSky, clamp(fresnel * 0.56, 0.0, 0.68));
    } else if (vMat > 3.5 && vMat < 4.5 && uObjSpace < 0.5) {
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
      } else if ((vMat > 2.5 && vMat < 11.5) || vMat > 13.5) {
        color += vec3(1.0, 0.64, 0.28) * rim * sunAlign * 0.36 * uGolden;
      }
    }
  }

  // Warm pale atmospheric perspective / sunset horizon silhouette fog
  float sunFogAmt = pow(max(0.0, dot(viewDir, L)), 4.0);
  vec3 dayFog = mix(uHorizonFog, vec3(0.93, 0.95, 0.92), sunFogAmt * 0.45);
  vec3 ghFog = mix(vec3(0.50, 0.26, 0.34), vec3(0.99, 0.64, 0.32), sunFogAmt * 0.85 + 0.15);
  vec3 fogCol = mix(dayFog, ghFog, uGolden);

  // Darken distant coasters, rides & conifer silhouettes slightly in Golden Hour before fogging
  float silhouetteFade = smoothstep(18.0, 62.0, dist) * uGolden;
  if (!isEmissive && (((vMat > 2.5 && vMat < 11.5) || vMat > 13.5) || isFoliage)) {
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
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aMeta; // x = PovWaterKind, y = depthFrac (0=top/waterline, 1=bottom)
uniform mat4 uViewProj;
out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vMeta;
void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  vMeta = aMeta;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const WATER_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vMeta;
uniform vec3 uCamEye;
uniform float uGolden;
uniform vec3 uHorizonFog;
uniform float uTime;
uniform sampler2D uWaterField;
uniform vec2 uMapSize;
uniform vec3 uDeepCol;
uniform vec3 uReflLand;
uniform float uLandRidge;
uniform float uTurbidity;
uniform float uFoam;
uniform float uChop;
uniform float uIce;
out vec4 outColor;
${POV_WATER_GLSL}
void main() {
  vec3 V = normalize(uCamEye - vWorldPos);
  float dist = length(uCamEye - vWorldPos);
  vec3 baseN = normalize(vNormal);
  bool viewedFromBehind = dot(baseN, V) < 0.0;
  vec3 faceN = viewedFromBehind ? -baseN : baseN;

  vec3 sunDayDir = normalize(vec3(0.55, 0.68, -0.48));
  vec3 sunGhDir = normalize(vec3(-0.74, 0.19, -0.66));
  vec3 L = normalize(mix(sunDayDir, sunGhDir, uGolden));
  vec3 H = normalize(L + V);

  float kind = vMeta.x;
  float depthFrac = clamp(vMeta.y, 0.0, 1.0);

  vec3 color;
  float alpha;

  if (uIce > 0.5 && kind < 0.5) {
    // Frozen lake (tundra): a glossy ice sheet with plate cracks and drifted snow
    vec2 p = vWorldPos.xz;
    float depth = texture(uWaterField, p / uMapSize).g;
    float footprint = dist * 0.0019 / max(0.12, abs(V.y));
    vec3 sunCol = mix(vec3(1.24, 1.11, 0.83), vec3(1.24, 0.64, 0.28), uGolden);
    color = povIce(p, depth, footprint, V, L, uGolden, sunCol, uReflLand, uLandRidge);
    if (viewedFromBehind) color *= 0.6;
    alpha = smoothstep(-0.004, 0.02, depth);
  } else if (kind < 1.5 || kind > 4.5) {
    // Horizontal top water surface: 0 = open lake/pond, 1 = Aquarium tank top, 5 = open sea
    bool isAquarium = kind >= 0.5 && kind < 1.5;
    bool isSea = kind > 4.5;
    vec2 p = vWorldPos.xz;
    vec2 field = texture(uWaterField, p / uMapSize).rg;
    float depth = isSea ? 8.0 : (isAquarium ? max(field.g, 0.6) : field.g);
    // Display tanks hold filtered, crystal-clear water
    float turbidity = isAquarium ? 0.8 : uTurbidity;
    vec3 deepCol = isAquarium ? vec3(0.0, 0.4, 0.54) : uDeepCol;

    float footprint = dist * 0.0019 / max(0.12, abs(V.y));
    // The sea rolls in a longer swell than park lakes
    vec2 slope = isSea
      ? waterSlope(p * 0.5, uTime, footprint * 0.5, 1.15, 3)
      : waterSlope(p, uTime, footprint, uChop * (isAquarium ? 0.45 : 1.0), 6);
    // Shallows calm down (wave energy drops near the bank) without going glassy
    slope *= mix(0.55, 1.0, smoothstep(0.0, 0.25, depth));
    vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
    if (viewedFromBehind) N = -N;

    float ndv = max(0.02, dot(N, V));
    // Slightly lifted Schlick curve: keeps the sky readable on water seen from the lift hill
    float fresnel = 0.06 + 0.94 * pow(1.0 - ndv, 4.0);
    // Sub-pixel waves still tilt facets toward the viewer: cap the grazing mirror so the
    // body colour survives far across the lake instead of washing out to horizon white
    fresnel = min(fresnel, mix(0.82, 0.62, smoothstep(0.02, 0.3, footprint)));
    vec3 R = reflect(-V, N);
    R.y = abs(R.y);
    vec3 sunCol = mix(vec3(1.24, 1.11, 0.83), vec3(1.24, 0.64, 0.28), uGolden);
    vec3 refl = waterSkyColor(R, uGolden, L, uTime, uReflLand, isAquarium ? 0.0 : uLandRidge, step(0.12, fresnel));

    // Light travelling through the water column: the refracted ray is steeper than the view ray
    float cosT = sqrt(max(0.0, 1.0 - (1.0 - ndv * ndv) / 1.77));
    float path = max(0.0, depth) / max(0.22, cosT);
    float trans = exp(-path * turbidity);
    // In-scattered body colour, lit by sky + sun. Under golden-hour light the low sun barely
    // reaches into the water, so the body stays a deep, saturated teal instead of a lilac wash.
    // Mixing an equally bright teal body into the orange mirror would average to grey-pink,
    // so the dusk body is dark and the reflection carries the hue.
    vec3 body = deepCol * mix(vec3(1.0), vec3(0.32, 0.45, 0.55), uGolden);
    body += deepCol * sunCol * max(0.0, L.y) * mix(0.9, 0.3, uGolden);

    float kept = (1.0 - fresnel) * trans;
    alpha = 1.0 - kept;
    vec3 premul = refl * fresnel + body * (1.0 - fresnel) * (1.0 - trans);

    // Sun: a tight mirror glint plus broader glitter on wave facets. A low golden-hour sun
    // spreads its glitter into a long warm path across the water.
    float nh = max(0.0, dot(N, H));
    float glintFloor = mix(0.97, 0.9, uGolden);
    if (nh > glintFloor) {
      float glint = pow(nh, 1400.0) * 60.0 + pow(nh, mix(220.0, 90.0, uGolden)) * mix(3.0, 2.2, uGolden);
      float fresL = 0.02 + 0.98 * pow(1.0 - max(0.0, dot(H, V)), 5.0);
      premul += sunCol * glint * mix(fresL, max(fresL, 0.35), uGolden);
    }
    if (uGolden > 0.01 && nh > 0.8) {
      // Dusk glitter path: scattered facets flash toward the low sun
      float sparkle = smoothstep(0.62, 0.86, wNoise(p * 5.0 + slope * 30.0 + vec2(uTime * 0.7, -uTime * 0.5)));
      sparkle = mix(0.35, sparkle, 1.0 - smoothstep(0.03, 0.12, footprint));
      premul += sunCol * pow(nh, 28.0) * sparkle * 1.6 * uGolden;
    }

    if (viewedFromBehind) {
      // Under the surface (aquarium tops seen from below): bright total internal reflection
      vec3 underCol = mix(vec3(0.24, 0.62, 0.76), vec3(0.68, 0.44, 0.34), uGolden);
      premul = underCol * 0.72;
      alpha = isAquarium ? 0.52 : 0.72;
    }

    // Soft lapping foam and a bright wet line where the surface meets the bank
    if (!isAquarium && !isSea && uFoam > 0.0 && depth < 0.16) {
      float lap = sin(uTime * 1.1 + wNoise(p * 1.3) * 6.0) * 0.012;
      float n1 = wNoise(p * 7.0 + vec2(uTime * 0.21, -uTime * 0.17));
      float n2 = fract(n1 * 7.13 + 0.37);
      float edge = 1.0 - smoothstep(0.0, 0.045 + lap + n1 * 0.04, depth);
      float lace = smoothstep(0.42, 0.72, n1 * 0.6 + n2 * 0.4) * (1.0 - smoothstep(0.02, 0.11, depth));
      float foam = clamp(edge * (0.55 + 0.45 * n2) + lace * 0.6, 0.0, 1.0) * uFoam;
      vec3 foamCol = sunCol * 0.62 * max(0.25, L.y + 0.2) + mix(vec3(0.42, 0.48, 0.52), vec3(0.2, 0.16, 0.16), uGolden);
      premul = mix(premul, foamCol, foam * 0.85);
      alpha = mix(alpha, 1.0, foam * 0.85);
    }
    // Never cut a hard edge where the surface meets a shelving bank
    float shoreFade = smoothstep(-0.004, 0.02, depth);
    premul *= shoreFade;
    alpha *= shoreFade;
    color = premul / max(alpha, 0.001);
  } else if (kind < 2.5) {
    // Kind 2: Vertical Aquarium underwater water column behind glass wall
    float uWall = abs(baseN.x) > 0.5 ? vWorldPos.z : vWorldPos.x;
    vec3 tangU = abs(baseN.x) > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);

    // Wall-space animated underwater caustic light ribbons (no .xz UV stretching!)
    float c1 = sin(uWall * 5.2 + vWorldPos.y * 6.8 - uTime * 2.1 + sin(vWorldPos.y * 3.4 - uWall * 2.7) * 0.85);
    float c2 = cos(uWall * 6.7 - vWorldPos.y * 5.4 + uTime * 1.65 + cos(uWall * 3.1 + uTime * 0.9) * 0.75);
    float c3 = sin((uWall - vWorldPos.y) * 9.2 + uTime * 2.5) * 0.45;
    float caustic = pow(max(0.0, 0.5 + 0.5 * (c1 * c2 + c3 * 0.35)), 2.3) * (1.0 - depthFrac * 0.55);

    // Smooth acrylic surface with subtle underwater refraction ripple
    vec3 N = normalize(faceN + tangU * (c1 * 0.012) + vec3(0.0, 1.0, 0.0) * (c2 * 0.010));
    float ndv = max(0.0, dot(N, V));
    float fresnel = pow(1.0 - ndv, 3.0);

    // Vertical depth gradient: sunlit tropical turquoise at waterline -> rich deep marine teal at floor
    vec3 shallowCol = mix(vec3(0.13, 0.54, 0.66), vec3(0.16, 0.34, 0.46), uGolden);
    vec3 deepCol = mix(vec3(0.05, 0.28, 0.42), vec3(0.06, 0.13, 0.26), uGolden);
    color = mix(shallowCol, deepCol, pow(depthFrac, 0.82));

    // Animated underwater caustic shimmer ribbons
    vec3 causticCol = mix(vec3(0.46, 0.86, 0.94), vec3(0.92, 0.64, 0.38), uGolden);
    color = mix(color, causticCol, caustic * 0.24);

    // Subtle glass Fresnel reflection + diagonal acrylic specular sheen
    vec3 skyRefl = mix(vec3(0.56, 0.84, 0.96), vec3(1.0, 0.62, 0.32), uGolden);
    float sheenPhase = fract(uWall * 0.42 - vWorldPos.y * 0.38);
    float sheen = exp(-pow((sheenPhase - 0.24) * 9.5, 2.0)) * 0.18 +
                  exp(-pow((sheenPhase - 0.38) * 14.0, 2.0)) * 0.10;
    color = mix(color, skyRefl, clamp(fresnel * 0.42 + sheen * 0.45, 0.0, 0.68));

    // Crisp sun specular highlight on vertical acrylic pane
    float spec = pow(max(0.0, dot(N, H)), 96.0);
    color += mix(vec3(0.95, 0.99, 1.0), vec3(1.0, 0.78, 0.46), uGolden) * spec * 0.55;

    // Luminous animated waterline meniscus highlight right along depthFrac ~ 0
    float waveMen = clamp(depthFrac + sin(uWall * 4.6 + uTime * 2.4) * 0.014, 0.0, 1.0);
    float meniscus = smoothstep(0.072, 0.0, waveMen);
    vec3 menCol = mix(vec3(0.72, 0.96, 0.99), vec3(1.0, 0.82, 0.54), uGolden);
    color = mix(color, menCol, meniscus * 0.78);

    // Clear viewing translucency so swimming marine animals & coral/kelp stay vivid behind glass
    float baseAlpha = mix(0.38, 0.49, depthFrac) + fresnel * 0.14 + sheen * 0.06;
    alpha = clamp(max(baseAlpha, meniscus * 0.68), 0.34, 0.72);
  } else if (kind < 3.5) {
    // Kind 3: Upper dry acrylic glass pane above waterline (or dry empty Aquarium tank)
    float uWall = abs(baseN.x) > 0.5 ? vWorldPos.z : vWorldPos.x;
    vec3 N = faceN;
    float ndv = max(0.0, dot(N, V));
    float fresnel = pow(1.0 - ndv, 2.8);
    float sheenPhase = fract(uWall * 0.42 - vWorldPos.y * 0.38);
    float sheen = exp(-pow((sheenPhase - 0.24) * 9.5, 2.0)) * 0.26 +
                  exp(-pow((sheenPhase - 0.38) * 14.0, 2.0)) * 0.14;
    float spec = pow(max(0.0, dot(N, H)), 120.0);

    vec3 glassTint = mix(vec3(0.74, 0.91, 0.98), vec3(0.96, 0.72, 0.52), uGolden);
    vec3 skyRefl = mix(vec3(0.90, 0.97, 1.0), vec3(1.0, 0.76, 0.46), uGolden);
    color = mix(glassTint, skyRefl, clamp(fresnel * 0.65 + sheen * 0.6, 0.0, 0.92));
    color += mix(vec3(1.0, 0.99, 0.96), vec3(1.0, 0.84, 0.52), uGolden) * spec * 0.75;

    // Subtle soft mist seam right where dry acrylic meets the waterline meniscus (depthFrac ~ 1)
    float lowerGlow = smoothstep(0.84, 1.0, depthFrac) * 0.08;
    alpha = clamp(0.13 + fresnel * 0.14 + sheen * 0.10 + spec * 0.28 + lowerGlow, 0.12, 0.42);
  } else {
    // Kind 4: Exposed non-aquarium vertical water step / waterfall wall
    float uWall = abs(baseN.x) > 0.5 ? vWorldPos.z : vWorldPos.x;
    vec3 tangU = abs(baseN.x) > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    float fall1 = sin(uWall * 7.5 + sin(vWorldPos.y * 4.5 + uTime * 3.4) * 0.9);
    float fall2 = cos(uWall * 11.2 - vWorldPos.y * 8.0 - uTime * 4.2);
    float streak = pow(max(0.0, 0.5 + 0.5 * (fall1 * 0.6 + fall2 * 0.4)), 2.2);

    vec3 N = normalize(faceN + tangU * (fall1 * 0.045) + vec3(0.0, 1.0, 0.0) * (fall2 * 0.03));
    float ndv = max(0.0, dot(N, V));
    float fresnel = pow(1.0 - ndv, 2.4);

    vec3 topCol = mix(vec3(0.14, 0.44, 0.58), vec3(0.14, 0.22, 0.36), uGolden);
    vec3 botCol = mix(vec3(0.09, 0.31, 0.44), vec3(0.08, 0.13, 0.26), uGolden);
    color = mix(topCol, botCol, depthFrac);
    vec3 reflCol = mix(vec3(0.46, 0.76, 0.94), vec3(0.98, 0.60, 0.32), uGolden);
    color = mix(color, reflCol, clamp(0.18 + fresnel * 0.48, 0.0, 0.85));

    // Aerated crest foam near top lip & soft cascade streaks
    float crestFoam = smoothstep(0.18, 0.0, depthFrac) * (0.45 + 0.35 * streak);
    float baseFoam = smoothstep(0.82, 1.0, depthFrac) * (0.25 + 0.25 * streak);
    vec3 foamCol = mix(vec3(0.84, 0.95, 0.99), vec3(1.0, 0.82, 0.56), uGolden);
    color = mix(color, foamCol, clamp(crestFoam + baseFoam + streak * 0.16, 0.0, 0.82));
    alpha = clamp(0.76 + crestFoam * 0.14 + fresnel * 0.08, 0.72, 0.90);
  }

  vec3 viewDir = normalize(vWorldPos - uCamEye);
  float sunFogAmt = pow(max(0.0, dot(viewDir, L)), 4.0);
  vec3 fogCol = mix(
    mix(uHorizonFog, vec3(0.93, 0.95, 0.92), sunFogAmt * 0.45),
    mix(vec3(0.50, 0.26, 0.34), vec3(0.99, 0.64, 0.32), sunFogAmt * 0.85 + 0.15),
    uGolden
  );
  // The golden-hour plum haze greys a dark lake into a milky lilac sheet; water keeps more of
  // its own colour through it (the far shore and sky in its mirror already carry the haze)
  float fogFactor = 1.0 - exp(-dist * 0.0052);
  color = mix(color, fogCol, clamp(fogFactor, 0.0, 0.94));

  outColor = vec4(color, alpha);
}`;

/**
 * Lake-bed pass: drawn over open-water tops before the surface, multiplying what lies under the
 * water by its depth-dependent absorption (red goes first) and adding animated caustics.
 * Blend is (DST_COLOR, SRC_COLOR): framebuffer *= 2 * src.
 */
const BED_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vMeta;
uniform vec3 uCamEye;
uniform float uGolden;
uniform float uTime;
uniform sampler2D uWaterField;
uniform vec2 uMapSize;
uniform float uTurbidity;
out vec4 outColor;
${POV_WATER_GLSL}
void main() {
  if (vMeta.x > 0.5) discard;
  float depth = texture(uWaterField, vWorldPos.xz / uMapSize).g;
  if (depth <= 0.0) discard;
  vec3 toEye = uCamEye - vWorldPos;
  float dist = length(toEye);
  vec3 V = toEye / dist;
  if (V.y <= 0.0) discard;
  float cosT = sqrt(max(0.0, 1.0 - (1.0 - V.y * V.y) / 1.77));
  // Sunlight down to the bed plus the view ray back up through the column
  float path = depth + depth / max(0.22, cosT);
  vec3 factor = exp(-path * uTurbidity * vec3(0.42, 0.11, 0.035));
  float causticFade = exp(-depth * 2.2) * smoothstep(0.0, 0.04, depth) * (1.0 - smoothstep(18.0, 40.0, dist));
  if (causticFade > 0.01) {
    // Ridged noise network seen through a refracting, moving surface
    vec2 cp = vWorldPos.xz * 2.6 + vec2(sin(vWorldPos.z * 1.7 + uTime * 0.9), cos(vWorldPos.x * 1.9 - uTime * 0.8)) * 0.18;
    float c1 = 1.0 - abs(wNoise(cp + vec2(uTime * 0.23, uTime * 0.11)) * 2.0 - 1.0);
    float c2 = 1.0 - abs(wNoise(cp * 1.37 + vec2(-uTime * 0.19, uTime * 0.27) + 9.1) * 2.0 - 1.0);
    float caustic = pow(c1, 7.0) * 0.7 + pow(c1 * c2, 5.0) * 0.9;
    float sunUp = mix(0.68, 0.19, uGolden);
    factor *= 1.0 + caustic * causticFade * sunUp * 1.6;
  }
  outColor = vec4(min(factor * 0.5, vec3(1.0)), 1.0);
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
uniform vec3 uHorizonFog;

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

  vec3 dayFog = uHorizonFog;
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
  /** Per-block bounds for frustum culling (lit meshes larger than a few blocks). */
  bounds?: Float32Array;
  /** Triangle index (one entry per triangle-list vertex) when vertices are shared. */
  ibo?: WebGLBuffer;
}

interface InstancedMeshGpu {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  ibo: WebGLBuffer;
  indexCount: number;
  triangleCount: number;
}

interface InstancedFoliageGpu {
  lod0Opaque: InstancedMeshGpu;
  lod0Leaves: InstancedMeshGpu;
  shadowLeaves: InstancedMeshGpu;
  lod1Opaque: InstancedMeshGpu;
  lod1Leaves: InstancedMeshGpu;
  instBufLod0: WebGLBuffer;
  instBufLod1: WebGLBuffer;
  /** Instances per LOD for the current 6-tile cell (shadow casters). */
  countLod0: number;
  countLod1: number;
  lod0List: InstancedPlacement[];
  lod1List: InstancedPlacement[];
  /** Instances per LOD inside the view frustum (main pass). */
  visLod0: number;
  visLod1: number;
  /** Model-space bounds of every LOD mesh: horizontal radius and height range. */
  bounds: InstanceModelBounds;
}

interface InstanceModelBounds {
  radiusXZ: number;
  minY: number;
  maxY: number;
}

function instMeshBounds(meshes: ReadonlyArray<IndexedInstMesh>): InstanceModelBounds {
  const b: InstanceModelBounds = { radiusXZ: 0, minY: 0, maxY: 0 };
  for (const m of meshes) {
    for (let v = 0; v < m.vertexCount; v++) {
      const o = v * INST_MESH_VERTEX_STRIDE;
      b.radiusXZ = Math.max(b.radiusXZ, Math.hypot(m.vertices[o]!, m.vertices[o + 2]!));
      b.minY = Math.min(b.minY, m.vertices[o + 1]!);
      b.maxY = Math.max(b.maxY, m.vertices[o + 1]!);
    }
  }
  return b;
}

/**
 * True when an instance placed as the instanced vertex shaders place it (scale, yaw, lean and
 * up to ~0.033 tiles of wind sway) may intersect the frustum.
 */
function placementInFrustum(
  planes: Float64Array,
  p: InstancedPlacement,
  b: InstanceModelBounds,
): boolean {
  const ya = b.minY * p.yScale;
  const yb = b.maxY * p.yScale;
  const yLo = Math.min(ya, yb);
  const yHi = Math.max(ya, yb);
  const yAbs = Math.max(Math.abs(yLo), Math.abs(yHi));
  const r = b.radiusXZ * Math.abs(p.xyScale);
  const ex = r + yAbs * Math.abs(p.leanX) + 0.05;
  const ez = r + yAbs * Math.abs(p.leanZ) + 0.05;
  return boxInFrustum(
    planes,
    p.wx - ex,
    p.wy + yLo - 0.05,
    p.wz - ez,
    p.wx + ex,
    p.wy + yHi + 0.05,
    p.wz + ez,
    0.05,
  );
}

/** One level of detail of an instanced track-hardware group. */
interface KitLodGpu {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  ibo: WebGLBuffer;
  inst: WebGLBuffer;
  indexCount: number;
  count: number;
}

interface InstancedFurnitureGpu {
  mesh: InstancedMeshGpu;
  instBuf: WebGLBuffer;
  /** Instances for the current 6-tile cell (shadow casters). */
  count: number;
  list: InstancedPlacement[];
  /** Instances inside the view frustum (main pass). */
  visCount: number;
  bounds: InstanceModelBounds;
}

export interface PovRenderStats {
  totalTriangles: number;
  instancedTriangles: number;
  staticTriangles: number;
  dynamicTriangles: number;
  drawCalls: number;
  instancedDrawCalls: number;
  treeInstancesLod0: number;
  treeInstancesLod1: number;
  furnitureInstances: number;
  lastFrameMs: number;
  avgFrameMs: number;
  /** Whether this frame re-rendered the sun shadow map. */
  shadowPass: boolean;
}

/**
 * Self-contained, lightweight WebGL2 3D Perspective Coaster Cam renderer.
 * Zero external packages, zero runtime cost when closed, cleanly releases all GL resources on dispose.
 */
export class CoasterPovWebGL2Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly shadowProg: WebGLProgram;
  private readonly instShadowProg: WebGLProgram;
  private readonly instOpaqueProg: WebGLProgram;
  private readonly instFoliageProg: WebGLProgram;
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
  private readonly foliageAtlasTex: WebGLTexture | null;
  private readonly matTexArray: WebGLTexture | null;

  private readonly foliageGpu = new Map<InstancedFoliageKind, InstancedFoliageGpu>();
  private readonly furnitureGpu = new Map<InstancedFurnitureKind, InstancedFurnitureGpu>();
  private cachedInstancedScene: PovInstancedSceneData | null = null;
  private cachedLodCellKey = '';
  private avgFrameMs = 0;

  private readonly emptyVao: WebGLVertexArrayObject;
  private terrainBuf: StaticBuffer | null = null;
  private pathsBuf: StaticBuffer | null = null;
  private waterBuf: StaticBuffer | null = null;
  private seaBuf: StaticBuffer | null = null;
  private waterFieldTex: WebGLTexture | null = null;
  private waterFieldOn = false;
  private readonly bedProg: WebGLProgram;
  private readonly bedLoc: Record<string, WebGLUniformLocation | null>;
  private waterMapSize: [number, number] = [1, 1];
  private trackBuf: StaticBuffer | null = null;
  private worldPropsBuf: StaticBuffer | null = null;

  private readonly carBakery = new HifiCarBakery();
  /** Instanced track hardware groups (one draw per part and paint scheme). */
  private trackKitGpu: Array<{
    part: string;
    matrices: Float32Array;
    /** World box per instance, for frustum culling. */
    bounds: Float32Array;
    /** 1 where the instance uses the near (full-detail) mesh, from the last partition. */
    near01: Uint8Array;
    /** Scratch for the instances uploaded each frame. */
    scratch: Float32Array;
    near: KitLodGpu;
    far: KitLodGpu;
  }> = [];
  private trackKitCellKey = '';
  private readonly carGpu = new Map<
    string,
    {
      vao: WebGLVertexArrayObject;
      vbo: WebGLBuffer;
      ibo: WebGLBuffer;
      count: number;
      /** Distance from the model origin to its furthest vertex. */
      radius: number;
    }
  >();
  private readonly hifiCars: PovHifiCarInstance[] = [];
  private readonly modelMat = new Float32Array(16);
  private readonly viewPlanes = new Float64Array(24);
  private readonly shadowPlanes = new Float64Array(24);
  private cullRanges = new Int32Array(0);
  private lastCulledVertices = 0;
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
  private cachedHorizonKey = '';
  private horizonBiome: PovHorizonBiome = 'temperate';
  private cachedWaterFingerprint = '';
  private cachedPathsFingerprint = '';
  private cachedTrackFingerprint = '';
  /** Clearance envelope of the cached splines; supports and scenery are kept out of it. */
  private clearanceField: PovClearanceField = PovClearanceField.empty();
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
  private readonly instShadowLoc: Record<string, WebGLUniformLocation | null>;
  private readonly instOpaqueLoc: Record<string, WebGLUniformLocation | null>;
  private readonly instFoliageLoc: Record<string, WebGLUniformLocation | null>;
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
        this.cachedLodCellKey = '';
        this.cachedLightsTick = -1;
        onModelsReady?.();
      })
      .catch(() => {
        // Fallback gracefully to sprite billboards if lazy chunk fails to load
      });

    this.shadowProg = linkProgram(gl, SHADOW_VS, SHADOW_FS);
    this.instShadowProg = linkProgram(gl, INST_SHADOW_VS, INST_SHADOW_FS);
    this.instOpaqueProg = linkProgram(gl, INST_OPAQUE_VS, INST_OPAQUE_FS);
    this.instFoliageProg = linkProgram(gl, INST_FOLIAGE_VS, INST_FOLIAGE_FS);
    this.skyProg = linkProgram(gl, SKY_VS, SKY_FS);
    this.litProg = linkProgram(gl, LIT_VS, LIT_FS);
    this.waterProg = linkProgram(gl, WATER_VS, WATER_FS);
    this.bedProg = linkProgram(gl, WATER_VS, BED_FS);
    this.billboardProg = linkProgram(gl, BILLBOARD_VS, BILLBOARD_FS);
    this.lightProg = linkProgram(gl, LIGHT_VS, LIGHT_FS);
    this.splashProg = linkProgram(gl, SPLASH_VS, SPLASH_FS);
    this.lensProg = linkProgram(gl, LENS_VS, LENS_FS);

    // Synthesize high-res procedural mipmapped botanical foliage atlas & 4-layer world material array ONCE!
    this.foliageAtlasTex = createFoliageAtlasTexture(gl);
    this.matTexArray = createWorldMaterialTextureArray(gl);

    // Upload high-poly GPU-instanced tree, shrub & park furniture archetype meshes (1 draw call per species!)
    for (const [kind, arch] of getInstancedFoliageArchetypes()) {
      const instBufLod0 = gl.createBuffer()!;
      const instBufLod1 = gl.createBuffer()!;
      this.foliageGpu.set(kind, {
        lod0Opaque: this.uploadInstancedMesh(arch.lod0Opaque, instBufLod0),
        lod0Leaves: this.uploadInstancedMesh(arch.lod0Leaves, instBufLod0),
        shadowLeaves: this.uploadInstancedMesh(arch.lod1Leaves, instBufLod0),
        lod1Opaque: this.uploadInstancedMesh(arch.lod1Opaque, instBufLod1),
        lod1Leaves: this.uploadInstancedMesh(arch.lod1Leaves, instBufLod1),
        instBufLod0,
        instBufLod1,
        countLod0: 0,
        countLod1: 0,
        lod0List: [],
        lod1List: [],
        visLod0: 0,
        visLod1: 0,
        bounds: instMeshBounds([
          arch.lod0Opaque,
          arch.lod0Leaves,
          arch.lod1Opaque,
          arch.lod1Leaves,
        ]),
      });
    }
    for (const [kind, arch] of getInstancedFurnitureArchetypes()) {
      const instBuf = gl.createBuffer()!;
      this.furnitureGpu.set(kind, {
        mesh: this.uploadInstancedMesh(arch.mesh, instBuf),
        instBuf,
        count: 0,
        list: [],
        visCount: 0,
        bounds: instMeshBounds([arch.mesh]),
      });
    }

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
    this.instShadowLoc = {
      uShadowViewProj: gl.getUniformLocation(this.instShadowProg, 'uShadowViewProj'),
      uFoliageAtlas: gl.getUniformLocation(this.instShadowProg, 'uFoliageAtlas'),
      uAlphaCutout: gl.getUniformLocation(this.instShadowProg, 'uAlphaCutout'),
    };
    this.instOpaqueLoc = {
      uViewProj: gl.getUniformLocation(this.instOpaqueProg, 'uViewProj'),
      uShadowViewProj: gl.getUniformLocation(this.instOpaqueProg, 'uShadowViewProj'),
      uCamEye: gl.getUniformLocation(this.instOpaqueProg, 'uCamEye'),
      uGolden: gl.getUniformLocation(this.instOpaqueProg, 'uGolden'),
      uHorizonFog: gl.getUniformLocation(this.instOpaqueProg, 'uHorizonFog'),
      uShadowMap: gl.getUniformLocation(this.instOpaqueProg, 'uShadowMap'),
      uShadowTexel: gl.getUniformLocation(this.instOpaqueProg, 'uShadowTexel'),
      uMatTextures: gl.getUniformLocation(this.instOpaqueProg, 'uMatTextures'),
    };
    this.instFoliageLoc = {
      uViewProj: gl.getUniformLocation(this.instFoliageProg, 'uViewProj'),
      uShadowViewProj: gl.getUniformLocation(this.instFoliageProg, 'uShadowViewProj'),
      uCamEye: gl.getUniformLocation(this.instFoliageProg, 'uCamEye'),
      uGolden: gl.getUniformLocation(this.instFoliageProg, 'uGolden'),
      uHorizonFog: gl.getUniformLocation(this.instFoliageProg, 'uHorizonFog'),
      uTime: gl.getUniformLocation(this.instFoliageProg, 'uTime'),
      uShadowMap: gl.getUniformLocation(this.instFoliageProg, 'uShadowMap'),
      uShadowTexel: gl.getUniformLocation(this.instFoliageProg, 'uShadowTexel'),
      uFoliageAtlas: gl.getUniformLocation(this.instFoliageProg, 'uFoliageAtlas'),
    };
    this.skyLoc = {
      uCamForward: gl.getUniformLocation(this.skyProg, 'uCamForward'),
      uCamRight: gl.getUniformLocation(this.skyProg, 'uCamRight'),
      uCamUp: gl.getUniformLocation(this.skyProg, 'uCamUp'),
      uAspect: gl.getUniformLocation(this.skyProg, 'uAspect'),
      uTanHalfFov: gl.getUniformLocation(this.skyProg, 'uTanHalfFov'),
      uGolden: gl.getUniformLocation(this.skyProg, 'uGolden'),
      uHorizonBelowDay: gl.getUniformLocation(this.skyProg, 'uHorizonBelowDay'),
      uHorizonBelowGolden: gl.getUniformLocation(this.skyProg, 'uHorizonBelowGolden'),
      uTime: gl.getUniformLocation(this.skyProg, 'uTime'),
    };
    this.litLoc = {
      uViewProj: gl.getUniformLocation(this.litProg, 'uViewProj'),
      uShadowViewProj: gl.getUniformLocation(this.litProg, 'uShadowViewProj'),
      uCamEye: gl.getUniformLocation(this.litProg, 'uCamEye'),
      uGolden: gl.getUniformLocation(this.litProg, 'uGolden'),
      uHorizonFog: gl.getUniformLocation(this.litProg, 'uHorizonFog'),
      uHorizonBiome: gl.getUniformLocation(this.litProg, 'uHorizonBiome'),
      uTime: gl.getUniformLocation(this.litProg, 'uTime'),
      uShadowMap: gl.getUniformLocation(this.litProg, 'uShadowMap'),
      uShadowTexel: gl.getUniformLocation(this.litProg, 'uShadowTexel'),
      uMatTextures: gl.getUniformLocation(this.litProg, 'uMatTextures'),
      uModel: gl.getUniformLocation(this.litProg, 'uModel'),
      uObjSpace: gl.getUniformLocation(this.litProg, 'uObjSpace'),
      uInstanced: gl.getUniformLocation(this.litProg, 'uInstanced'),
    };
    this.bedLoc = {
      uViewProj: gl.getUniformLocation(this.bedProg, 'uViewProj'),
      uCamEye: gl.getUniformLocation(this.bedProg, 'uCamEye'),
      uGolden: gl.getUniformLocation(this.bedProg, 'uGolden'),
      uTime: gl.getUniformLocation(this.bedProg, 'uTime'),
      uWaterField: gl.getUniformLocation(this.bedProg, 'uWaterField'),
      uMapSize: gl.getUniformLocation(this.bedProg, 'uMapSize'),
      uTurbidity: gl.getUniformLocation(this.bedProg, 'uTurbidity'),
    };
    this.waterLoc = {
      uViewProj: gl.getUniformLocation(this.waterProg, 'uViewProj'),
      uCamEye: gl.getUniformLocation(this.waterProg, 'uCamEye'),
      uGolden: gl.getUniformLocation(this.waterProg, 'uGolden'),
      uHorizonFog: gl.getUniformLocation(this.waterProg, 'uHorizonFog'),
      uTime: gl.getUniformLocation(this.waterProg, 'uTime'),
      uWaterField: gl.getUniformLocation(this.waterProg, 'uWaterField'),
      uMapSize: gl.getUniformLocation(this.waterProg, 'uMapSize'),
      uDeepCol: gl.getUniformLocation(this.waterProg, 'uDeepCol'),
      uReflLand: gl.getUniformLocation(this.waterProg, 'uReflLand'),
      uLandRidge: gl.getUniformLocation(this.waterProg, 'uLandRidge'),
      uTurbidity: gl.getUniformLocation(this.waterProg, 'uTurbidity'),
      uFoam: gl.getUniformLocation(this.waterProg, 'uFoam'),
      uChop: gl.getUniformLocation(this.waterProg, 'uChop'),
      uIce: gl.getUniformLocation(this.waterProg, 'uIce'),
    };
    this.bbLoc = {
      uViewProj: gl.getUniformLocation(this.billboardProg, 'uViewProj'),
      uCamEye: gl.getUniformLocation(this.billboardProg, 'uCamEye'),
      uGolden: gl.getUniformLocation(this.billboardProg, 'uGolden'),
      uHorizonFog: gl.getUniformLocation(this.billboardProg, 'uHorizonFog'),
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

  private uploadInstancedMesh(mesh: IndexedInstMesh, instBuf: WebGLBuffer): InstancedMeshGpu {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    const vbo = gl.createBuffer()!;
    const ibo = gl.createBuffer()!;
    gl.bindVertexArray(vao);

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    const vStride = INST_MESH_VERTEX_STRIDE * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, vStride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, vStride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, vStride, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, vStride, 32);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, vStride, 44);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);

    // Per-instance attributes (divisor = 1)
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    const iStride = INST_ATTR_STRIDE * 4;
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 4, gl.FLOAT, false, iStride, 0);
    gl.vertexAttribDivisor(5, 1);
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 4, gl.FLOAT, false, iStride, 16);
    gl.vertexAttribDivisor(6, 1);
    gl.enableVertexAttribArray(7);
    gl.vertexAttribPointer(7, 4, gl.FLOAT, false, iStride, 32);
    gl.vertexAttribDivisor(7, 1);

    gl.bindVertexArray(null);
    return { vao, vbo, ibo, indexCount: mesh.indices.length, triangleCount: mesh.triangleCount };
  }

  private deleteInstancedMesh(m: InstancedMeshGpu): void {
    this.gl.deleteVertexArray(m.vao);
    this.gl.deleteBuffer(m.vbo);
    this.gl.deleteBuffer(m.ibo);
  }

  private packInstances(list: ReadonlyArray<InstancedPlacement>): Float32Array {
    const out = new Float32Array(list.length * INST_ATTR_STRIDE);
    let o = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      out[o++] = p.wx;
      out[o++] = p.wy;
      out[o++] = p.wz;
      out[o++] = p.xyScale;
      out[o++] = p.yawRad;
      out[o++] = p.yScale;
      out[o++] = p.leanX;
      out[o++] = p.leanZ;
      out[o++] = p.tintR;
      out[o++] = p.tintG;
      out[o++] = p.tintB;
      out[o++] = p.phase;
    }
    return out;
  }

  private updateInstancedLods(eye: Vec3, camForward: Vec3): void {
    const scene = this.cachedInstancedScene;
    if (!scene) return;
    const fLen = Math.hypot(camForward.x, camForward.z);
    const fx = fLen > 1e-4 ? camForward.x / fLen : 0;
    const fz = fLen > 1e-4 ? camForward.z / fLen : 1;
    // Quantize view yaw to 16 sectors (~22.5 deg) & eye to 6-tile cells so frustum culling stays fast & smooth
    const yawSector =
      fLen > 0.25 ? Math.floor(((Math.atan2(fz, fx) + Math.PI) / (Math.PI * 2)) * 16) : -1;
    const cellKey = `${Math.floor(eye.x / 6)}|${Math.floor(eye.z / 6)}|${yawSector}|${this.cachedPropsFingerprint}`;
    if (cellKey === this.cachedLodCellKey) return;
    this.cachedLodCellKey = cellKey;

    const treeLod0Sq = INST_LOD0_DIST * INST_LOD0_DIST;
    const groundLod0Sq = INST_GROUND_LOD0_DIST * INST_GROUND_LOD0_DIST;
    const lod1Sq = INST_LOD1_DIST * INST_LOD1_DIST;
    const nearKeepSq = 15 * 15; // Always keep 360° within 15 tiles for shadow casting & head-look!
    const useConeCull = yawSector >= 0;

    for (const [kind, gpu] of this.foliageGpu) {
      const placements = scene.foliage.get(kind);
      if (!placements || placements.length === 0) {
        gpu.countLod0 = 0;
        gpu.countLod1 = 0;
        gpu.lod0List = [];
        gpu.lod1List = [];
        continue;
      }
      const lod0Sq =
        kind === 'shrub' || kind === 'flower-bed'
          ? groundLod0Sq
          : kind === 'redwood'
            ? 58 * 58
            : treeLod0Sq;
      const lod0: InstancedPlacement[] = [];
      const lod1: InstancedPlacement[] = [];
      for (let i = 0; i < placements.length; i++) {
        const p = placements[i]!;
        const dx = p.wx - eye.x;
        const dz = p.wz - eye.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > lod1Sq) continue;
        // Wide-margin horizontal view-cone cull beyond 15 tiles (cuts ~50% behind-camera foliage!)
        if (useConeCull && dSq > nearKeepSq) {
          const forwardDot = dx * fx + dz * fz;
          if (forwardDot < -5.5) continue;
        }
        if (dSq <= lod0Sq) {
          lod0.push(p);
        } else {
          lod1.push(p);
        }
      }
      // Uploaded per pass by `cullInstances`
      gpu.countLod0 = lod0.length;
      gpu.countLod1 = lod1.length;
      gpu.lod0List = lod0;
      gpu.lod1List = lod1;
    }

    const furnMaxSq = 85 * 85;
    for (const [kind, gpu] of this.furnitureGpu) {
      const placements = scene.furniture.get(kind);
      if (!placements || placements.length === 0) {
        gpu.count = 0;
        gpu.list = [];
        continue;
      }
      const near: InstancedPlacement[] = [];
      for (let i = 0; i < placements.length; i++) {
        const p = placements[i]!;
        const dx = p.wx - eye.x;
        const dz = p.wz - eye.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > furnMaxSq) continue;
        if (useConeCull && dSq > nearKeepSq && dx * fx + dz * fz < -4.0) continue;
        near.push(p);
      }
      gpu.count = near.length;
      gpu.list = near;
    }
  }

  /**
   * Uploads, in order, only the cell's instances that may touch the frustum `planes` (the view
   * for the main pass, the sun's box for the shadow pass) and sets the `vis*` counts to draw.
   * Instances left out could not produce fragments or shadow-map depth.
   */
  private cullInstances(planes: Float64Array): void {
    const gl = this.gl;
    const upload = (
      buf: WebGLBuffer,
      list: InstancedPlacement[],
      bounds: InstanceModelBounds,
    ): number => {
      const vis: InstancedPlacement[] = [];
      for (const p of list) if (placementInFrustum(planes, p, bounds)) vis.push(p);
      if (vis.length > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, this.packInstances(vis), gl.DYNAMIC_DRAW);
      }
      return vis.length;
    };
    for (const gpu of this.foliageGpu.values()) {
      gpu.visLod0 = upload(gpu.instBufLod0, gpu.lod0List, gpu.bounds);
      gpu.visLod1 = upload(gpu.instBufLod1, gpu.lod1List, gpu.bounds);
    }
    for (const gpu of this.furnitureGpu.values()) {
      gpu.visCount = upload(gpu.instBuf, gpu.list, gpu.bounds);
    }
  }

  private deleteTrackKit(): void {
    const gl = this.gl;
    for (const g of this.trackKitGpu) {
      for (const lod of [g.near, g.far]) {
        gl.deleteVertexArray(lod.vao);
        gl.deleteBuffer(lod.vbo);
        gl.deleteBuffer(lod.ibo);
        gl.deleteBuffer(lod.inst);
      }
    }
    this.trackKitGpu = [];
    this.trackKitCellKey = '';
  }

  /** Splits every kit group's instances into near (full detail) and far (light) sets. */
  private partitionTrackKit(eye: Vec3): void {
    const key = `${Math.floor(eye.x / 6)}|${Math.floor(eye.z / 6)}`;
    if (key === this.trackKitCellKey) return;
    this.trackKitCellKey = key;
    const nearSq = TRACK_KIT_NEAR_DIST * TRACK_KIT_NEAR_DIST;
    for (const g of this.trackKitGpu) {
      const n = g.matrices.length / 16;
      for (let i = 0; i < n; i++) {
        const o = i * 16;
        const dx = g.matrices[o + 12]! - eye.x;
        const dz = g.matrices[o + 14]! - eye.z;
        g.near01[i] = dx * dx + dz * dz < nearSq ? 1 : 0;
      }
    }
  }

  /**
   * Uploads the near and far instances whose boxes may touch the view frustum, keeping their
   * order, so instances that could not produce fragments are never drawn.
   */
  private cullTrackKit(planes: Float64Array): void {
    const gl = this.gl;
    for (const g of this.trackKitGpu) {
      const n = g.matrices.length / 16;
      const buf = g.scratch;
      // Near instances fill the scratch from the front, far ones from the back (reversed)
      let nc = 0;
      let fc = 0;
      for (let i = 0; i < n; i++) {
        if (!boundsInFrustum(planes, g.bounds, i, 0.05)) continue;
        const m = g.matrices.subarray(i * 16, i * 16 + 16);
        if (g.near01[i]) buf.set(m, nc++ * 16);
        else buf.set(m, (n - 1 - fc++) * 16);
      }
      // Restore the far instances' original order next to the near ones
      const far = buf.subarray((n - fc) * 16, n * 16);
      for (let a = 0, b = fc - 1; a < b; a++, b--) {
        for (let k = 0; k < 16; k++) {
          const t = far[a * 16 + k]!;
          far[a * 16 + k] = far[b * 16 + k]!;
          far[b * 16 + k] = t;
        }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, g.near.inst);
      gl.bufferData(gl.ARRAY_BUFFER, buf.subarray(0, nc * 16), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.far.inst);
      gl.bufferData(gl.ARRAY_BUFFER, far, gl.DYNAMIC_DRAW);
      g.near.count = nc;
      // Carriage bolts vanish at range; every other part keeps a light silhouette
      g.far.count = g.part === 'wood-joint' ? 0 : fc;
    }
  }

  /** Groups kit instances by part and paint and uploads one instanced mesh per group. */
  private uploadTrackKit(kit: ReadonlyArray<TrackKitInstance>): void {
    this.deleteTrackKit();
    const gl = this.gl;
    const groups = new Map<string, TrackKitInstance[]>();
    for (const inst of kit) {
      const key = `${inst.part}|${inst.paint.join(',')}|${inst.railPaint.join(',')}`;
      const list = groups.get(key);
      if (list) list.push(inst);
      else groups.set(key, [inst]);
    }
    const makeLod = (mesh: { vertices: Float32Array; index: Uint32Array }) => {
      const vao = gl.createVertexArray()!;
      const vbo = gl.createBuffer()!;
      const ibo = gl.createBuffer()!;
      const inst = gl.createBuffer()!;
      this.configureLitVao(vao, vbo);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, inst);
      for (let c = 0; c < 4; c++) {
        gl.enableVertexAttribArray(5 + c);
        gl.vertexAttribPointer(5 + c, 4, gl.FLOAT, false, 64, c * 16);
        gl.vertexAttribDivisor(5 + c, 1);
      }
      gl.bindVertexArray(null);
      return { vao, vbo, ibo, inst, indexCount: mesh.index.length, count: 0 };
    };
    for (const list of groups.values()) {
      const first = list[0]!;
      const matrices = new Float32Array(list.length * 16);
      list.forEach((k, i) => matrices.set(k.m, i * 16));
      const nearMesh = colorTrackKit(first.part, first.paint, first.railPaint);
      const farMesh = colorTrackKit(first.part, first.paint, first.railPaint, true);
      const box = vertexBounds(nearMesh.vertices, LIT_VERTEX_STRIDE);
      const farBox = vertexBounds(farMesh.vertices, LIT_VERTEX_STRIDE);
      for (let k = 0; k < 3; k++) {
        box[k] = Math.min(box[k]!, farBox[k]!);
        box[k + 3] = Math.max(box[k + 3]!, farBox[k + 3]!);
      }
      this.trackKitGpu.push({
        part: first.part,
        matrices,
        bounds: instanceBoxBounds(matrices, box),
        near01: new Uint8Array(list.length),
        scratch: new Float32Array(matrices.length),
        near: makeLod(nearMesh),
        far: makeLod(farMesh),
      });
    }
    this.trackKitCellKey = '';
  }

  /** GPU buffers for a car's best available LOD in its livery (uploaded once, then reused). */
  private hifiCarGpu(car: PovHifiCarInstance): {
    vao: WebGLVertexArrayObject;
    count: number;
    radius: number;
  } {
    const lod = this.carBakery.resolve(car.arch, car.variant, car.lod);
    const c = car.color;
    const key = `${car.arch}|${car.variant}|${lod}|${c[0]},${c[1]},${c[2]}`;
    const hit = this.carGpu.get(key);
    if (hit) return hit;
    const gl = this.gl;
    const mesh = colorHifiCar(car.arch, car.variant, lod, c);
    const vao = gl.createVertexArray()!;
    const vbo = gl.createBuffer()!;
    const ibo = gl.createBuffer()!;
    this.configureLitVao(vao, vbo);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    let radius = 0;
    for (let o = 0; o < mesh.vertices.length; o += LIT_VERTEX_STRIDE) {
      radius = Math.max(
        radius,
        Math.hypot(mesh.vertices[o]!, mesh.vertices[o + 1]!, mesh.vertices[o + 2]!),
      );
    }
    const entry = { vao, vbo, ibo, count: mesh.index.length, radius };
    this.carGpu.set(key, entry);
    return entry;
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
    if (mesh.vertexCount <= CULL_BLOCK_TRIANGLES * 3 * 4) {
      gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
      return { vao, vbo, vertexCount: mesh.vertexCount };
    }
    // Large meshes: cull by block, and share vertices between triangles so each is shaded once
    const bounds = buildTriangleBlockBounds(mesh.vertices, mesh.vertexCount, LIT_VERTEX_STRIDE);
    const indexed = indexTriangleList(mesh.vertices, mesh.vertexCount, LIT_VERTEX_STRIDE);
    gl.bufferData(gl.ARRAY_BUFFER, indexed.vertices, gl.STATIC_DRAW);
    const ibo = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indexed.index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, vbo, ibo, vertexCount: mesh.vertexCount, bounds };
  }

  /**
   * Draws the blocks of a static mesh that may touch the frustum `planes`, in buffer order.
   * Returns the number of draw calls issued; `this.lastCulledVertices` holds the vertices drawn.
   */
  private drawStaticCulled(buf: StaticBuffer, planes: Float64Array): number {
    const gl = this.gl;
    gl.bindVertexArray(buf.vao);
    if (!buf.bounds) {
      if (buf.ibo) gl.drawElements(gl.TRIANGLES, buf.vertexCount, gl.UNSIGNED_INT, 0);
      else gl.drawArrays(gl.TRIANGLES, 0, buf.vertexCount);
      this.lastCulledVertices = buf.vertexCount;
      return 1;
    }
    const need = buf.bounds.length / 3;
    if (this.cullRanges.length < need) this.cullRanges = new Int32Array(need);
    const ranges = visibleBlockRanges(buf.bounds, buf.vertexCount, planes, this.cullRanges);
    let verts = 0;
    for (let r = 0; r < ranges; r++) {
      const first = this.cullRanges[r * 2]!;
      const count = this.cullRanges[r * 2 + 1]!;
      if (buf.ibo) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4);
      else gl.drawArrays(gl.TRIANGLES, first, count);
      verts += count;
    }
    this.lastCulledVertices = verts;
    return ranges;
  }

  /** Uploads the bilinear water surface / depth field sampled by the water and lit shaders. */
  private uploadWaterField(map: MapData): void {
    const gl = this.gl;
    const field = buildWaterField(map);
    this.waterFieldOn = field.hasWater;
    this.waterMapSize = [map.width, map.height];
    if (!this.waterFieldTex) this.waterFieldTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.waterFieldTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RG16F,
      field.width,
      field.height,
      0,
      gl.RG,
      gl.FLOAT,
      field.data,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Uploads the per-biome water look shared by the water pass and the lit (bed + ocean) pass. */
  private setWaterLookUniforms(
    loc: Record<string, WebGLUniformLocation | null>,
    golden: number,
  ): void {
    const gl = this.gl;
    const look = POV_WATER_LOOK[this.horizonBiome];
    const below =
      golden > 0.5
        ? POV_HORIZON_GOLDEN_BELOW[this.horizonBiome]
        : POV_HORIZON_DAY_BELOW[this.horizonBiome];
    const fog =
      golden > 0.5 ? ([0.5, 0.26, 0.34] as const) : POV_HORIZON_DAY_FOG[this.horizonBiome];
    // Mirrored far shore: biome ground softened by aerial haze; against a sunset it is a dark
    // silhouette rather than a hazy lilac band
    const land = [0, 1, 2].map((c) =>
      golden > 0.5 ? below[c]! * 0.5 : (below[c]! * 0.65 + fog[c]! * 0.35) * 0.8,
    );
    if (this.waterFieldTex) {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.waterFieldTex);
      if (loc.uWaterField) gl.uniform1i(loc.uWaterField, 4);
    }
    if (loc.uMapSize) gl.uniform2f(loc.uMapSize, this.waterMapSize[0], this.waterMapSize[1]);
    if (loc.uDeepCol) gl.uniform3f(loc.uDeepCol, look.deep[0], look.deep[1], look.deep[2]);
    if (loc.uReflLand) gl.uniform3f(loc.uReflLand, land[0]!, land[1]!, land[2]!);
    if (loc.uLandRidge) gl.uniform1f(loc.uLandRidge, look.ridge);
    if (loc.uTurbidity) gl.uniform1f(loc.uTurbidity, look.turbidity);
    if (loc.uFoam) gl.uniform1f(loc.uFoam, look.foam);
    if (loc.uChop) gl.uniform1f(loc.uChop, look.chop);
    if (loc.uIce) gl.uniform1f(loc.uIce, look.ice ? 1 : 0);
  }

  private uploadStaticWaterMesh(mesh: WaterMeshData): StaticBuffer {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    const vbo = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    const stride = WATER_VERTEX_STRIDE * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 24);
    gl.bindVertexArray(null);
    return { vao, vbo, vertexCount: mesh.vertexCount };
  }

  private deleteStaticBuffer(buf: StaticBuffer | null): void {
    if (!buf) return;
    this.gl.deleteVertexArray(buf.vao);
    this.gl.deleteBuffer(buf.vbo);
    if (buf.ibo) this.gl.deleteBuffer(buf.ibo);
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
    // World models, then any detailed train models requested by frames drawn so far
    return this.modelsReadyPromise.then(() => this.carBakery.idle());
  }

  /** Lazily loaded 3D park model provider, once available. */
  get worldModelProvider(): PovWorldModelProvider | null {
    return this.worldModels;
  }

  /** Whether the lazy-loaded 3D park models have finished loading. */
  get modelsLoaded(): boolean {
    return this.worldModels !== null;
  }

  /** Horizon biome of the last rendered park. */
  get horizonBiomeName(): PovHorizonBiome {
    return this.horizonBiome;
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
      this.clearanceField = PovClearanceField.fromSplines(this.cachedSplines.values());
      this.deleteStaticBuffer(this.trackBuf);
      const kit: TrackKitInstance[] = [];
      this.trackBuf = this.uploadStaticLitMesh(
        buildAllTracksMesh(this.cachedSplines, map, kit, {
          field: this.clearanceField,
          enforce: true,
        }),
      );
      this.uploadTrackKit(kit);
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

    // Live cache freshness: rebuild terrain, water volumes, and paths independently whenever
    // heights, water levels, Aquarium Glass barriers, or path elements change!
    const mapChanged = map !== this.cachedMap;
    const terrainFp = terrainLayoutFingerprint(map, wantFallbackBarriers);
    // Re-classify the horizon biome only when terrain materials or scenery change
    const horizonKey = `${terrainFp}|${map.sceneryCount ?? 0}`;
    if (mapChanged || horizonKey !== this.cachedHorizonKey) {
      this.horizonBiome = detectPovHorizonBiome(map);
      this.cachedHorizonKey = horizonKey;
    }
    if (mapChanged) {
      this.cachedMap = map;
      this.cachedTrackFingerprint = '';
      this.cachedPropsFingerprint = '';
      this.cachedDynamicPropsKey = '';
      this.cachedLightsTick = -1;
    }

    const splines = this.getSplines(snapshot, map);

    const terrainKey = `${terrainFp}|${this.horizonBiome}|${this.cachedTrackFingerprint}`;
    if (mapChanged || terrainKey !== this.cachedTerrainFingerprint) {
      this.deleteStaticBuffer(this.terrainBuf);
      this.deleteStaticBuffer(this.seaBuf);
      const { land, sea } = splitOceanFromLitMesh(
        buildTerrainMesh(map, wantFallbackBarriers, this.horizonBiome, splines),
      );
      this.terrainBuf = this.uploadStaticLitMesh(land);
      this.seaBuf = sea.vertexCount > 0 ? this.uploadStaticWaterMesh(sea) : null;
      this.cachedTerrainFingerprint = terrainKey;
    }

    const waterFp = waterLayoutFingerprint(map);
    if (mapChanged || waterFp !== this.cachedWaterFingerprint) {
      this.deleteStaticBuffer(this.waterBuf);
      const waterMesh = buildWaterMesh(map);
      this.waterBuf = waterMesh.vertexCount > 0 ? this.uploadStaticWaterMesh(waterMesh) : null;
      this.uploadWaterField(map);
      this.cachedWaterFingerprint = waterFp;
    }

    const pathsFp = pathsLayoutFingerprint(map);
    if (mapChanged || pathsFp !== this.cachedPathsFingerprint) {
      this.deleteStaticBuffer(this.pathsBuf);
      const pathsMesh = buildPathsMesh(map);
      this.pathsBuf = pathsMesh.vertexCount > 0 ? this.uploadStaticLitMesh(pathsMesh) : null;
      this.cachedPathsFingerprint = pathsFp;
      this.cachedLightsTick = -1;
    }

    // Rebuild cached static 3D park models & GPU-instanced botanical foliage/furniture placements
    // ONLY when park layout changes — never per frame! Track edits rebuild them too, because
    // scenery is trimmed to the coaster clearance envelope.
    const models = this.worldModels;
    if (models) {
      const propsFp = `${models.staticPropsFingerprint(map, snapshot)}|${this.horizonBiome}|${this.cachedTrackFingerprint}`;
      if (propsFp !== this.cachedPropsFingerprint) {
        this.cachedPropsFingerprint = propsFp;
        this.cachedLodCellKey = '';
        this.deleteStaticBuffer(this.worldPropsBuf);
        const built = models.buildStaticAndInstancedScene(map, snapshot, {
          field: this.clearanceField,
          enforce: true,
        });
        this.worldPropsBuf =
          built.staticMesh.vertexCount > 0 ? this.uploadStaticLitMesh(built.staticMesh) : null;
        this.cachedInstancedScene = built.instanced;
      }
    }

    const renderStartMs = performance.now();
    this.updateInstancedLods(frame.eye, frame.camForward);

    this.syncAtlasTextures(pages);

    const w = this.canvas.width;
    const h = this.canvas.height;
    if (w === 0 || h === 0) return;

    const aspect = w / Math.max(1, h);
    const tanHalfFov = Math.tan(FOV_Y_RAD * 0.5);
    const golden = lighting === 'golden-hour' ? 1.0 : 0.0;
    const horizonFog = POV_HORIZON_DAY_FOG[this.horizonBiome];
    const horizonBiomeIndex = POV_HORIZON_BIOME_INDEX[this.horizonBiome];

    let staticTriangles = 0;
    let dynamicTriangles = 0;
    let instancedTriangles = 0;
    let drawCalls = 0;
    let instancedDrawCalls = 0;
    let treeInstancesLod0 = 0;
    let treeInstancesLod1 = 0;
    let furnitureInstances = 0;

    // Refresh cached dynamic 3D animated rides & zoo animals before shadow + main pass
    // (Keyed on 4Hz animBucket + animalBucket so flat rides don't rebuild 40×/sec on every sim tick!)
    if (models) {
      const animBucket = Math.floor(timeSec * 4);
      const animalBucket = snapshot.animals.count > 0 ? Math.floor(snapshot.tick / 4) : 0;
      const camCellX = Math.floor(frame.eye.x / 6);
      const camCellZ = Math.floor(frame.eye.z / 6);
      const dynKey = `${animalBucket}|${snapshot.rides.count}|${snapshot.animals.count}|${animBucket}|${camCellX}|${camCellZ}`;
      if (dynKey !== this.cachedDynamicPropsKey) {
        this.cachedDynamicPropsKey = dynKey;
        const dynProps = models.buildDynamicPropsMesh(snapshot, map, frame.eye, timeSec, {
          field: this.clearanceField,
          enforce: true,
        });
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
    const viewPlanes = frustumPlanes(viewProj, this.viewPlanes);

    // Cache directional shadow map by 6-tile rider position cell + park fingerprints
    // (head-look yaw/pitch NEVER invalidates or re-renders the shadow map!)
    const focusCellX = Math.round(frame.eye.x / 6);
    const focusCellZ = Math.round(frame.eye.z / 6);
    const focusCellY = Math.round(Math.max(0.5, frame.eye.y * 0.45) / 4);
    const shadowKey = `${focusCellX}|${focusCellY}|${focusCellZ}|${golden}|${this.cachedTrackFingerprint}|${this.cachedPropsFingerprint}`;
    let shadowViewProj = this.cachedShadowViewProj;
    const shadowPass = !shadowViewProj || shadowKey !== this.cachedShadowKey;
    if (!shadowViewProj || shadowPass) {
      this.cachedShadowKey = shadowKey;
      shadowViewProj = buildSunShadowViewProj(frame.eye, golden);
      this.cachedShadowViewProj = shadowViewProj;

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
        const shadowPlanes = frustumPlanes(this.cachedShadowViewProj, this.shadowPlanes);

        if (this.trackBuf && this.trackBuf.vertexCount > 0) {
          this.drawStaticCulled(this.trackBuf, shadowPlanes);
        }
        if (this.worldPropsBuf && this.worldPropsBuf.vertexCount > 0) {
          this.drawStaticCulled(this.worldPropsBuf, shadowPlanes);
        }
        if (models && this.cachedDynamicPropsCount > 0) {
          gl.bindVertexArray(this.dynamicPropsVao);
          gl.drawArrays(gl.TRIANGLES, 0, this.cachedDynamicPropsCount);
        }

        // Instanced trees (trunks + alpha-cutout dappled leaf crowns!) & park furniture into shadow map
        this.cullInstances(shadowPlanes);
        gl.useProgram(this.instShadowProg);
        gl.uniformMatrix4fv(this.instShadowLoc.uShadowViewProj!, false, this.cachedShadowViewProj);
        if (this.foliageAtlasTex) {
          gl.activeTexture(gl.TEXTURE3);
          gl.bindTexture(gl.TEXTURE_2D, this.foliageAtlasTex);
          gl.uniform1i(this.instShadowLoc.uFoliageAtlas!, 3);
        }
        gl.uniform1f(this.instShadowLoc.uAlphaCutout!, 0.0);
        for (const [kind, gpu] of this.foliageGpu) {
          if (kind === 'flower-bed' || kind === 'shrub') continue;
          if (gpu.visLod0 > 0 && gpu.lod0Opaque.indexCount > 0) {
            gl.bindVertexArray(gpu.lod0Opaque.vao);
            gl.drawElementsInstanced(
              gl.TRIANGLES,
              gpu.lod0Opaque.indexCount,
              gl.UNSIGNED_SHORT,
              0,
              gpu.visLod0,
            );
          }
        }
        for (const gpu of this.furnitureGpu.values()) {
          if (gpu.visCount > 0 && gpu.mesh.indexCount > 0) {
            gl.bindVertexArray(gpu.mesh.vao);
            gl.drawElementsInstanced(
              gl.TRIANGLES,
              gpu.mesh.indexCount,
              gl.UNSIGNED_SHORT,
              0,
              gpu.visCount,
            );
          }
        }
        gl.uniform1f(this.instShadowLoc.uAlphaCutout!, 1.0);
        for (const [kind, gpu] of this.foliageGpu) {
          if (kind === 'flower-bed' || kind === 'shrub') continue;
          if (gpu.visLod0 > 0 && gpu.shadowLeaves.indexCount > 0) {
            gl.bindVertexArray(gpu.shadowLeaves.vao);
            gl.drawElementsInstanced(
              gl.TRIANGLES,
              gpu.shadowLeaves.indexCount,
              gl.UNSIGNED_SHORT,
              0,
              gpu.visLod0,
            );
          }
        }

        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.colorMask(true, true, true, true);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
    }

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
    gl.uniformMatrix4fv(this.litLoc.uModel!, false, IDENTITY_MAT4);
    gl.uniform1f(this.litLoc.uObjSpace!, 0);
    gl.uniform1f(this.litLoc.uInstanced!, 0);
    gl.uniformMatrix4fv(this.litLoc.uShadowViewProj!, false, shadowViewProj);
    gl.uniform3f(this.litLoc.uCamEye!, frame.eye.x, frame.eye.y, frame.eye.z);
    gl.uniform1f(this.litLoc.uGolden!, golden);
    gl.uniform3fv(this.litLoc.uHorizonFog!, horizonFog);
    gl.uniform1f(this.litLoc.uHorizonBiome!, horizonBiomeIndex);
    gl.uniform1f(this.litLoc.uTime!, timeSec);
    gl.uniform1f(this.litLoc.uShadowTexel!, 1.35 / SHADOW_MAP_SIZE);
    if (this.shadowTex) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.uniform1i(this.litLoc.uShadowMap!, 1);
    }
    if (this.matTexArray) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.matTexArray);
      gl.uniform1i(this.litLoc.uMatTextures!, 2);
    }

    if (this.terrainBuf && this.terrainBuf.vertexCount > 0) {
      // Push terrain slightly back in depth so footpaths, curbs, and ground tracks never Z-fight at distance
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.25, 2.0);
      drawCalls += this.drawStaticCulled(this.terrainBuf, viewPlanes);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      staticTriangles += this.lastCulledVertices / 3;
    }

    if (this.pathsBuf && this.pathsBuf.vertexCount > 0) {
      drawCalls += this.drawStaticCulled(this.pathsBuf, viewPlanes);
      staticTriangles += this.lastCulledVertices / 3;
    }

    if (this.trackBuf && this.trackBuf.vertexCount > 0) {
      drawCalls += this.drawStaticCulled(this.trackBuf, viewPlanes);
      staticTriangles += this.lastCulledVertices / 3;
    }
    if (this.trackKitGpu.length > 0) {
      this.partitionTrackKit(frame.eye);
      this.cullTrackKit(viewPlanes);
      gl.uniform1f(this.litLoc.uInstanced!, 1);
      for (const g of this.trackKitGpu) {
        for (const lod of [g.near, g.far]) {
          if (lod.count === 0) continue;
          gl.bindVertexArray(lod.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, lod.indexCount, gl.UNSIGNED_INT, 0, lod.count);
          instancedTriangles += (lod.indexCount / 3) * lod.count;
          drawCalls++;
        }
      }
      gl.uniform1f(this.litLoc.uInstanced!, 0);
    }

    // Cached static 3D park models (landmarks, stalls, huts, towers, zoo barriers, fences)
    if (this.worldPropsBuf && this.worldPropsBuf.vertexCount > 0) {
      drawCalls += this.drawStaticCulled(this.worldPropsBuf, viewPlanes);
      staticTriangles += this.lastCulledVertices / 3;
    }

    // Dynamic 3D animated flat rides, rising tower cabins & live 3D zoo animals
    if (models && this.cachedDynamicPropsCount > 0) {
      gl.bindVertexArray(this.dynamicPropsVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.cachedDynamicPropsCount);
      dynamicTriangles += this.cachedDynamicPropsCount / 3;
      drawCalls++;
    }

    // Dynamic cars across park + high-tessellation sculpted Front-Car Nose & Restraints
    this.hifiCars.length = 0;
    const carsMesh = buildDynamicCarsAndCockpitMesh(
      snapshot,
      splines,
      frame,
      activeSpline,
      activeLeadCarRowIndex,
      showCarOverlay,
      this.hifiCars,
    );
    if (carsMesh.vertexCount > 0) {
      gl.bindVertexArray(this.dynamicVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dynamicVbo);
      gl.bufferData(gl.ARRAY_BUFFER, carsMesh.vertices, gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, carsMesh.vertexCount);
      dynamicTriangles += carsMesh.vertexCount / 3;
      drawCalls++;
    }
    // Detailed steel/wooden trains: baked indexed models resident on the GPU, one draw per car
    if (this.hifiCars.length > 0) {
      gl.uniform1f(this.litLoc.uObjSpace!, 1);
      const m = this.modelMat;
      const cf = frame.camForward;
      for (const car of this.hifiCars) {
        // Skip cars wholly behind the camera (bounding radius ~0.4 tiles incl. the nose)
        const behind =
          (car.pos.x - frame.eye.x) * cf.x +
          (car.pos.y - frame.eye.y) * cf.y +
          (car.pos.z - frame.eye.z) * cf.z;
        if (behind < -0.45) continue;
        const gpu = this.hifiCarGpu(car);
        // (right, up, forward) is orthonormal, so the model stays within its radius of `pos`
        if (
          !sphereInFrustum(viewPlanes, car.pos.x, car.pos.y, car.pos.z, gpu.radius * 1.05 + 0.05)
        ) {
          continue;
        }
        m[0] = car.right.x;
        m[1] = car.right.y;
        m[2] = car.right.z;
        m[3] = 0;
        m[4] = car.up.x;
        m[5] = car.up.y;
        m[6] = car.up.z;
        m[7] = 0;
        m[8] = car.forward.x;
        m[9] = car.forward.y;
        m[10] = car.forward.z;
        m[11] = 0;
        m[12] = car.pos.x;
        m[13] = car.pos.y;
        m[14] = car.pos.z;
        m[15] = 1;
        gl.uniformMatrix4fv(this.litLoc.uModel!, false, m);
        gl.bindVertexArray(gpu.vao);
        gl.drawElements(gl.TRIANGLES, gpu.count, gl.UNSIGNED_INT, 0);
        dynamicTriangles += gpu.count / 3;
        drawCalls++;
      }
      gl.uniformMatrix4fv(this.litLoc.uModel!, false, IDENTITY_MAT4);
      gl.uniform1f(this.litLoc.uObjSpace!, 0);
    }

    // ------------------------------------------------------------------------
    // Pass 1.5: High-Poly GPU-Instanced Branching Trunks, Urns & Ornate Park Furniture (1 call/type!)
    // ------------------------------------------------------------------------
    this.cullInstances(viewPlanes);
    gl.useProgram(this.instOpaqueProg);
    gl.uniformMatrix4fv(this.instOpaqueLoc.uViewProj!, false, viewProj);
    gl.uniformMatrix4fv(this.instOpaqueLoc.uShadowViewProj!, false, shadowViewProj);
    gl.uniform3f(this.instOpaqueLoc.uCamEye!, frame.eye.x, frame.eye.y, frame.eye.z);
    gl.uniform1f(this.instOpaqueLoc.uGolden!, golden);
    gl.uniform3fv(this.instOpaqueLoc.uHorizonFog!, horizonFog);
    gl.uniform1f(this.instOpaqueLoc.uShadowTexel!, 1.35 / SHADOW_MAP_SIZE);
    if (this.shadowTex) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.uniform1i(this.instOpaqueLoc.uShadowMap!, 1);
    }
    if (this.matTexArray) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.matTexArray);
      gl.uniform1i(this.instOpaqueLoc.uMatTextures!, 2);
    }
    for (const gpu of this.foliageGpu.values()) {
      if (gpu.visLod0 > 0 && gpu.lod0Opaque.indexCount > 0) {
        gl.bindVertexArray(gpu.lod0Opaque.vao);
        gl.drawElementsInstanced(
          gl.TRIANGLES,
          gpu.lod0Opaque.indexCount,
          gl.UNSIGNED_SHORT,
          0,
          gpu.visLod0,
        );
        instancedTriangles += gpu.lod0Opaque.triangleCount * gpu.visLod0;
        instancedDrawCalls++;
        drawCalls++;
      }
      if (gpu.visLod1 > 0 && gpu.lod1Opaque.indexCount > 0) {
        gl.bindVertexArray(gpu.lod1Opaque.vao);
        gl.drawElementsInstanced(
          gl.TRIANGLES,
          gpu.lod1Opaque.indexCount,
          gl.UNSIGNED_SHORT,
          0,
          gpu.visLod1,
        );
        instancedTriangles += gpu.lod1Opaque.triangleCount * gpu.visLod1;
        instancedDrawCalls++;
        drawCalls++;
      }
    }
    for (const gpu of this.furnitureGpu.values()) {
      if (gpu.visCount > 0 && gpu.mesh.indexCount > 0) {
        gl.bindVertexArray(gpu.mesh.vao);
        gl.drawElementsInstanced(
          gl.TRIANGLES,
          gpu.mesh.indexCount,
          gl.UNSIGNED_SHORT,
          0,
          gpu.visCount,
        );
        instancedTriangles += gpu.mesh.triangleCount * gpu.visCount;
        furnitureInstances += gpu.visCount;
        instancedDrawCalls++;
        drawCalls++;
      }
    }

    // ------------------------------------------------------------------------
    // Pass 1.6: High-Poly GPU-Instanced Alpha-Cutout Botanical Leaf-Card Crowns (LOD0 + LOD1!)
    // ------------------------------------------------------------------------
    gl.useProgram(this.instFoliageProg);
    gl.uniformMatrix4fv(this.instFoliageLoc.uViewProj!, false, viewProj);
    gl.uniformMatrix4fv(this.instFoliageLoc.uShadowViewProj!, false, shadowViewProj);
    gl.uniform3f(this.instFoliageLoc.uCamEye!, frame.eye.x, frame.eye.y, frame.eye.z);
    gl.uniform1f(this.instFoliageLoc.uGolden!, golden);
    gl.uniform3fv(this.instFoliageLoc.uHorizonFog!, horizonFog);
    gl.uniform1f(this.instFoliageLoc.uTime!, timeSec);
    gl.uniform1f(this.instFoliageLoc.uShadowTexel!, 1.35 / SHADOW_MAP_SIZE);
    if (this.shadowTex) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.uniform1i(this.instFoliageLoc.uShadowMap!, 1);
    }
    if (this.foliageAtlasTex) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.foliageAtlasTex);
      gl.uniform1i(this.instFoliageLoc.uFoliageAtlas!, 3);
    }
    for (const gpu of this.foliageGpu.values()) {
      treeInstancesLod0 += gpu.visLod0;
      treeInstancesLod1 += gpu.visLod1;
      if (gpu.visLod0 > 0 && gpu.lod0Leaves.indexCount > 0) {
        gl.bindVertexArray(gpu.lod0Leaves.vao);
        gl.drawElementsInstanced(
          gl.TRIANGLES,
          gpu.lod0Leaves.indexCount,
          gl.UNSIGNED_SHORT,
          0,
          gpu.visLod0,
        );
        instancedTriangles += gpu.lod0Leaves.triangleCount * gpu.visLod0;
        instancedDrawCalls++;
        drawCalls++;
      }
      if (gpu.visLod1 > 0 && gpu.lod1Leaves.indexCount > 0) {
        gl.bindVertexArray(gpu.lod1Leaves.vao);
        gl.drawElementsInstanced(
          gl.TRIANGLES,
          gpu.lod1Leaves.indexCount,
          gl.UNSIGNED_SHORT,
          0,
          gpu.visLod1,
        );
        instancedTriangles += gpu.lod1Leaves.triangleCount * gpu.visLod1;
        instancedDrawCalls++;
        drawCalls++;
      }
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
    gl.uniform3fv(this.skyLoc.uHorizonBelowDay!, POV_HORIZON_DAY_BELOW[this.horizonBiome]);
    gl.uniform3fv(this.skyLoc.uHorizonBelowGolden!, POV_HORIZON_GOLDEN_BELOW[this.horizonBiome]);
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
      gl.uniform3fv(this.bbLoc.uHorizonFog!, horizonFog);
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
    const waterBuf = this.waterBuf && this.waterBuf.vertexCount > 0 ? this.waterBuf : null;
    if (waterBuf || this.seaBuf) {
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      if (waterBuf && this.waterFieldOn && !POV_WATER_LOOK[this.horizonBiome].ice) {
        // Lake beds: depth absorption + caustics multiplied into what is already under the water
        gl.blendFunc(gl.DST_COLOR, gl.SRC_COLOR);
        gl.useProgram(this.bedProg);
        gl.uniformMatrix4fv(this.bedLoc.uViewProj!, false, viewProj);
        gl.uniform3f(this.bedLoc.uCamEye!, frame.eye.x, frame.eye.y, frame.eye.z);
        gl.uniform1f(this.bedLoc.uGolden!, golden);
        gl.uniform1f(this.bedLoc.uTime!, timeSec);
        this.setWaterLookUniforms(this.bedLoc, golden);
        gl.bindVertexArray(waterBuf.vao);
        gl.drawArrays(gl.TRIANGLES, 0, waterBuf.vertexCount);
      }
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.waterProg);
      gl.uniformMatrix4fv(this.waterLoc.uViewProj!, false, viewProj);
      gl.uniform3f(this.waterLoc.uCamEye!, frame.eye.x, frame.eye.y, frame.eye.z);
      gl.uniform1f(this.waterLoc.uGolden!, golden);
      gl.uniform3fv(this.waterLoc.uHorizonFog!, horizonFog);
      gl.uniform1f(this.waterLoc.uTime!, timeSec);
      this.setWaterLookUniforms(this.waterLoc, golden);
      if (this.seaBuf) {
        gl.bindVertexArray(this.seaBuf.vao);
        gl.drawArrays(gl.TRIANGLES, 0, this.seaBuf.vertexCount);
      }
      if (waterBuf) {
        gl.bindVertexArray(waterBuf.vao);
        gl.drawArrays(gl.TRIANGLES, 0, waterBuf.vertexCount);
      }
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

    const lastFrameMs = performance.now() - renderStartMs;
    this.avgFrameMs =
      this.avgFrameMs === 0 ? lastFrameMs : this.avgFrameMs * 0.85 + lastFrameMs * 0.15;
    (this.canvas as HTMLCanvasElement & { __povStats?: PovRenderStats }).__povStats = {
      totalTriangles: Math.round(staticTriangles + dynamicTriangles + instancedTriangles),
      instancedTriangles: Math.round(instancedTriangles),
      staticTriangles: Math.round(staticTriangles),
      dynamicTriangles: Math.round(dynamicTriangles),
      drawCalls,
      instancedDrawCalls,
      treeInstancesLod0,
      treeInstancesLod1,
      furnitureInstances,
      lastFrameMs: Math.round(lastFrameMs * 100) / 100,
      avgFrameMs: Math.round(this.avgFrameMs * 100) / 100,
      shadowPass,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    this.deleteStaticBuffer(this.terrainBuf);
    this.deleteStaticBuffer(this.pathsBuf);
    gl.deleteProgram(this.bedProg);
    this.deleteStaticBuffer(this.waterBuf);
    this.deleteStaticBuffer(this.seaBuf);
    this.seaBuf = null;
    if (this.waterFieldTex) gl.deleteTexture(this.waterFieldTex);
    this.waterFieldTex = null;
    this.deleteStaticBuffer(this.trackBuf);
    this.deleteStaticBuffer(this.worldPropsBuf);
    this.terrainBuf = null;
    this.pathsBuf = null;
    this.waterBuf = null;
    this.trackBuf = null;
    this.worldPropsBuf = null;

    for (const gpu of this.foliageGpu.values()) {
      this.deleteInstancedMesh(gpu.lod0Opaque);
      this.deleteInstancedMesh(gpu.lod0Leaves);
      this.deleteInstancedMesh(gpu.shadowLeaves);
      this.deleteInstancedMesh(gpu.lod1Opaque);
      this.deleteInstancedMesh(gpu.lod1Leaves);
      gl.deleteBuffer(gpu.instBufLod0);
      gl.deleteBuffer(gpu.instBufLod1);
    }
    this.foliageGpu.clear();
    for (const gpu of this.furnitureGpu.values()) {
      this.deleteInstancedMesh(gpu.mesh);
      gl.deleteBuffer(gpu.instBuf);
    }
    this.furnitureGpu.clear();
    if (this.foliageAtlasTex) gl.deleteTexture(this.foliageAtlasTex);
    if (this.matTexArray) gl.deleteTexture(this.matTexArray);

    gl.deleteVertexArray(this.emptyVao);
    gl.deleteVertexArray(this.dynamicVao);
    gl.deleteBuffer(this.dynamicVbo);
    for (const car of this.carGpu.values()) {
      gl.deleteVertexArray(car.vao);
      gl.deleteBuffer(car.vbo);
      gl.deleteBuffer(car.ibo);
    }
    this.carGpu.clear();
    this.carBakery.dispose();
    this.deleteTrackKit();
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
    gl.deleteProgram(this.instShadowProg);
    gl.deleteProgram(this.instOpaqueProg);
    gl.deleteProgram(this.instFoliageProg);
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
  private readonly tunnels = new CanvasTunnels();
  private cachedFingerprint = '';
  private cachedSplines: Map<number, PovTrackSpline> = new Map();
  private clearanceField: PovClearanceField = PovClearanceField.empty();
  private readonly supportColumns = new Map<number, number[]>();
  private supportColumnsMap: MapData | null = null;
  private cachedWaterFp = '';
  private cachedWaterMesh: WaterMeshData | null = null;
  private cloudScratch: HTMLCanvasElement | null = null;
  private cloudScratchCtx: CanvasRenderingContext2D | null = null;
  /** Reused per-frame storage for the projected car triangles. */
  private readonly carTris = new CanvasTriangleList();
  /** Lighting preset the cloud silhouette in `cloudScratch` was drawn for. */
  private cloudScratchGolden: boolean | null = null;
  private cachedHorizonKey = '';
  private horizonBiome: PovHorizonBiome = 'temperate';

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d');
  }

  /** Horizon biome of the last rendered park. */
  get horizonBiomeName(): PovHorizonBiome {
    return this.horizonBiome;
  }

  /**
   * Draws all water top surfaces as one seamless shape: a view-dependent gradient from the
   * mirrored horizon down to the deep body colour, then sun glitter, ripple glints and shore foam.
   */
  private drawCanvasWaterSurface(
    ctx: CanvasRenderingContext2D,
    tiles: Map<number, Array<[number, number]>>,
    wetAt: (tx: number, tz: number) => boolean,
    w: number,
    h: number,
    horizonY: number,
    golden: boolean,
    frame: PovCameraFrame,
    projectPt: (x: number, y: number, z: number) => [number, number] | null,
    timeSec: number,
  ): void {
    if (tiles.size === 0) return;
    const look = POV_WATER_LOOK[this.horizonBiome];
    const shape = new Path2D();
    let minY = h;
    for (const quad of tiles.values()) {
      shape.moveTo(quad[0]![0], quad[0]![1]);
      for (let i = 1; i < 4; i++) shape.lineTo(quad[i]![0], quad[i]![1]);
      shape.closePath();
      for (const pt of quad) minY = Math.min(minY, pt[1]);
    }
    const css = (c: readonly number[], a = 1): string =>
      `rgba(${Math.round(Math.min(1, c[0]!) * 255)},${Math.round(Math.min(1, c[1]!) * 255)},${Math.round(Math.min(1, c[2]!) * 255)},${a})`;
    if (look.ice) {
      this.drawCanvasIceSurface(ctx, shape, tiles, wetAt, h, horizonY, minY, golden);
      return;
    }
    const deep = look.deep;
    // Golden hour: a saturated sunset band over a dark dusk body (matches the WebGL2 water)
    const skyHorizon = golden ? [0.98, 0.6, 0.24] : [0.8, 0.9, 0.97];
    const skyMid = golden ? [0.72, 0.26, 0.14] : [0.42, 0.66, 0.88];
    const body = golden
      ? [deep[0] * 0.5 + 0.03, deep[1] * 0.6 + 0.03, deep[2] * 0.8 + 0.1]
      : [deep[0] * 1.4 + 0.03, deep[1] * 1.4 + 0.05, deep[2] * 1.4 + 0.07];
    const top = Math.max(0, Math.min(minY, horizonY + 4));
    const grad = ctx.createLinearGradient(0, top, 0, h);
    grad.addColorStop(0, css(skyHorizon, 0.96));
    grad.addColorStop(0.18, css(skyMid, 0.94));
    grad.addColorStop(0.55, css([body[0] * 1.25, body[1] * 1.2, body[2] * 1.15], 0.92));
    grad.addColorStop(1, css(body, 0.9));
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fill(shape);
    ctx.clip(shape);

    // Sun glitter path below the sun's screen position
    const sun = golden ? { x: -0.74, y: 0.19, z: -0.66 } : { x: 0.55, y: 0.68, z: -0.48 };
    const sunPt = projectPt(
      frame.eye.x + sun.x * 200,
      frame.eye.y + sun.y * 200,
      frame.eye.z + sun.z * 200,
    );
    let seed = 1;
    const rand = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const phase = Math.floor(timeSec * 6);
    if (sunPt && sunPt[0] > -w * 0.3 && sunPt[0] < w * 1.3) {
      ctx.fillStyle = golden ? 'rgba(255, 214, 150, 0.85)' : 'rgba(255, 252, 236, 0.9)';
      seed = 7 + phase;
      for (let i = 0; i < 140; i++) {
        const v = rand();
        const y = top + (h - top) * v * v;
        const spread = (12 + (y - top) * 0.55) * (golden ? 0.7 : 1);
        const x = sunPt[0] + (rand() + rand() + rand() - 1.5) * spread;
        const len = 2 + (y - top) * 0.05 * rand();
        ctx.fillRect(x - len, y, len * 2, Math.max(1, (y - top) * 0.008));
      }
    }
    // Ripple glints: short horizontal sky-coloured strokes, denser and finer toward the horizon
    ctx.fillStyle = golden ? 'rgba(255, 200, 140, 0.28)' : 'rgba(225, 242, 255, 0.3)';
    seed = 31 + (phase >> 1);
    for (let i = 0; i < 260; i++) {
      const v = rand();
      const y = top + (h - top) * v * v;
      const x = rand() * w;
      const len = 3 + (y - top) * 0.09 * rand();
      ctx.fillRect(x, y, len, Math.max(1, (y - top) * 0.006));
    }
    ctx.restore();

    // Shore foam along every top edge that borders dry land
    ctx.strokeStyle = golden ? 'rgba(255, 226, 196, 0.55)' : 'rgba(244, 250, 252, 0.6)';
    ctx.lineCap = 'round';
    for (const [key, quad] of tiles) {
      const tx = key % 4096;
      const tz = Math.floor(key / 4096);
      // quad corners: (x0,z0) (x0,z1) (x1,z1) (x1,z0)
      const edges: Array<[number, number, number]> = [
        [tx - 1, tz, 0],
        [tx, tz + 1, 1],
        [tx + 1, tz, 2],
        [tx, tz - 1, 3],
      ];
      for (const [nx, nz, e] of edges) {
        if (wetAt(nx, nz)) continue;
        const a = quad[e]!;
        const b = quad[(e + 1) % 4]!;
        const width = Math.max(1, (Math.max(a[1], b[1]) - horizonY) * 0.012);
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }
    }
  }

  /**
   * Canvas2D frozen lake: a glossy ice gradient, white plate cracks laid out per tile and
   * drifted snow along every bank.
   */
  private drawCanvasIceSurface(
    ctx: CanvasRenderingContext2D,
    shape: Path2D,
    tiles: Map<number, Array<[number, number]>>,
    wetAt: (tx: number, tz: number) => boolean,
    h: number,
    horizonY: number,
    minY: number,
    golden: boolean,
  ): void {
    const top = Math.max(0, Math.min(minY, horizonY + 4));
    const grad = ctx.createLinearGradient(0, top, 0, h);
    grad.addColorStop(0, golden ? 'rgb(206, 160, 140)' : 'rgb(170, 200, 216)');
    grad.addColorStop(0.3, golden ? 'rgb(96, 104, 128)' : 'rgb(84, 132, 160)');
    grad.addColorStop(1, golden ? 'rgb(34, 58, 80)' : 'rgb(30, 82, 110)');
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fill(shape);
    ctx.clip(shape);
    // Plate cracks: a few hashed segments across each tile, interpolated inside its screen quad
    const at = (q: Array<[number, number]>, u: number, v: number): [number, number] => {
      const a = q[0]!;
      const b = q[1]!;
      const c = q[2]!;
      const d = q[3]!;
      // quad corners: (x0,z0) (x0,z1) (x1,z1) (x1,z0)
      const lx = a[0] + (d[0] - a[0]) * u;
      const ly = a[1] + (d[1] - a[1]) * u;
      const rx = b[0] + (c[0] - b[0]) * u;
      const ry = b[1] + (c[1] - b[1]) * u;
      return [lx + (rx - lx) * v, ly + (ry - ly) * v];
    };
    ctx.strokeStyle = golden ? 'rgba(255, 228, 204, 0.6)' : 'rgba(240, 250, 255, 0.7)';
    ctx.lineCap = 'round';
    for (const [key, quad] of tiles) {
      const span = Math.abs(quad[2]![1] - quad[0]![1]) + Math.abs(quad[2]![0] - quad[0]![0]);
      if (span < 6) continue;
      ctx.lineWidth = Math.max(1, span * 0.012);
      // Only half the tiles carry a crack, edge to edge, so the sheet reads as large plates
      const hsh = Math.imul(key + 1, 2654435761) ^ 40503;
      if (hsh >>> 31) continue;
      const v0 = (hsh & 0xff) / 255;
      const um = ((hsh >>> 8) & 0xff) / 255;
      const vm = ((hsh >>> 16) & 0xff) / 255;
      const v1 = ((hsh >>> 23) & 0xff) / 255;
      const p0 = at(quad, 0, v0);
      const pm = at(quad, um, vm);
      const p1 = at(quad, 1, v1);
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(pm[0], pm[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.stroke();
    }
    ctx.restore();
    // Drifted snow along every bank
    ctx.strokeStyle = golden ? 'rgba(250, 226, 210, 0.92)' : 'rgba(246, 250, 253, 0.95)';
    for (const [key, quad] of tiles) {
      const tx = key % 4096;
      const tz = Math.floor(key / 4096);
      const edges: Array<[number, number, number]> = [
        [tx - 1, tz, 0],
        [tx, tz + 1, 1],
        [tx + 1, tz, 2],
        [tx, tz - 1, 3],
      ];
      for (const [nx, nz, e] of edges) {
        if (wetAt(nx, nz)) continue;
        const a = quad[e]!;
        const b = quad[(e + 1) % 4]!;
        ctx.lineWidth = Math.max(2, (Math.max(a[1], b[1]) - horizonY) * 0.035);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }
    }
  }

  getSplines(snapshot: Snapshot): Map<number, PovTrackSpline> {
    const fp = trackLayoutFingerprint(snapshot);
    if (fp !== this.cachedFingerprint) {
      this.cachedFingerprint = fp;
      this.cachedSplines = buildAllPovTracksFromSnapshot(snapshot);
      this.clearanceField = PovClearanceField.fromSplines(this.cachedSplines.values());
      this.supportColumns.clear();
    }
    return this.cachedSplines;
  }

  /** Support columns of `spline` clear of every clearance envelope, cached per track layout and map. */
  private supportColumnsFor(spline: PovTrackSpline, map: MapData): number[] {
    if (map !== this.supportColumnsMap) {
      this.supportColumnsMap = map;
      this.supportColumns.clear();
    }
    let columns = this.supportColumns.get(spline.rideId);
    if (!columns) {
      columns = povFallbackSupportColumns(spline, map, this.clearanceField, null);
      this.supportColumns.set(spline.rideId, columns);
    }
    return columns;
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

    // Biome-matched horizon backdrop (re-classified only when terrain or scenery changes)
    const horizonKey = `${terrainLayoutFingerprint(map, false)}|${map.sceneryCount ?? 0}`;
    if (horizonKey !== this.cachedHorizonKey) {
      this.cachedHorizonKey = horizonKey;
      this.horizonBiome = detectPovHorizonBiome(map);
    }
    const palette = POV_HORIZON_CANVAS[this.horizonBiome];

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

    // Clean unified cumulus clouds (rendered opaque into a reusable offscreen silhouette then
    // composited at uniform alpha — ZERO overlapping internal oval seams or rings!). Every cloud
    // uses the same silhouette, so it is drawn once per lighting preset rather than per cloud
    // per frame (redrawing a canvas between drawImage calls forces a flush each time).
    if (horizonY > 24) {
      if (!this.cloudScratch && typeof document !== 'undefined') {
        const scratch = document.createElement('canvas');
        scratch.width = 256;
        scratch.height = 112;
        this.cloudScratch = scratch;
        this.cloudScratchCtx = scratch.getContext('2d');
        this.cloudScratchGolden = null;
      }
      const sCtx = this.cloudScratchCtx;
      if (sCtx && this.cloudScratch) {
        const sw = this.cloudScratch.width;
        const sh = this.cloudScratch.height;
        if (this.cloudScratchGolden !== golden) {
          this.cloudScratchGolden = golden;
          const drawScratchPuff = (px: number, py: number, prx: number, pry: number) => {
            sCtx.beginPath();
            sCtx.ellipse(px, py, prx, pry, 0, 0, Math.PI * 2);
            sCtx.fill();
          };
          sCtx.clearRect(0, 0, sw, sh);
          // 1. Opaque cool-shaded lower cumulus belly
          sCtx.fillStyle = golden ? '#d6825e' : '#bfd4ea';
          drawScratchPuff(sw * 0.5, sh * 0.68, sw * 0.43, sh * 0.24);
          drawScratchPuff(sw * 0.28, sh * 0.66, sw * 0.23, sh * 0.21);
          drawScratchPuff(sw * 0.72, sh * 0.65, sw * 0.24, sh * 0.22);
          // 2. Opaque sunlit billowing upper cumulus crown (seamless unified silhouette!)
          sCtx.fillStyle = golden ? '#ffd294' : '#fffdfa';
          drawScratchPuff(sw * 0.28, sh * 0.58, sw * 0.22, sh * 0.22);
          drawScratchPuff(sw * 0.72, sh * 0.56, sw * 0.23, sh * 0.23);
          drawScratchPuff(sw * 0.42, sh * 0.46, sw * 0.24, sh * 0.28);
          drawScratchPuff(sw * 0.58, sh * 0.48, sw * 0.25, sh * 0.26);
          drawScratchPuff(sw * 0.5, sh * 0.42, sw * 0.22, sh * 0.29);
        }
        const prevAlpha = ctx.globalAlpha;
        // 3. Composite the clean unified cloud onto the sky at smooth uniform alpha
        ctx.globalAlpha = golden ? 0.74 : 0.88;
        for (let i = 0; i < 8; i++) {
          const baseX = ((((i * 0.19 - headingAngle * 0.22) % 1) + 1) % 1) * (w + 260) - 130;
          const cy = horizonY * (0.18 + (i % 4) * 0.16);
          const drawW = w * (0.145 + (i % 3) * 0.052);
          const drawH = drawW * (sh / sw);
          ctx.drawImage(this.cloudScratch, baseX - drawW * 0.5, cy - drawH * 0.5, drawW, drawH);
        }
        ctx.globalAlpha = prevAlpha;
      }
    }

    // Layered biome horizon silhouettes (rolling hills, alpine peaks, mesas, islands, kopjes, crags)
    const silhouetteAt = (shape: PovHorizonSilhouette, a: number, phase: number): number => {
      const rolling =
        Math.sin(a) * 0.55 + Math.cos(a * 1.9 + phase) * 0.32 + Math.sin(a * 3.1) * 0.13;
      switch (shape) {
        case 'peaks': {
          const ridge = 1 - Math.abs(Math.sin(a * 1.6 + phase));
          const ridge2 = 1 - Math.abs(Math.sin(a * 3.7 + phase * 1.3));
          return ridge * ridge * 1.5 + ridge2 * 0.45 + 0.1;
        }
        case 'mesas': {
          const n = Math.sin(a * 1.3 + phase) * 0.6 + Math.sin(a * 2.9 + phase * 0.7) * 0.4;
          const plateau = Math.min(1, Math.max(0, (n - 0.05) * 6));
          return 0.25 + plateau * 1.15;
        }
        case 'ocean': {
          const n = Math.sin(a * 2.3 + phase) * 0.6 + Math.sin(a * 5.1 + phase * 1.7) * 0.4;
          const island = Math.max(0, n - 0.45) * 2.2;
          return island * island * 1.4;
        }
        case 'kopjes': {
          const bump = Math.max(0, Math.sin(a * 2.7 + phase) - 0.55) * 2.4;
          return 0.35 + rolling * 0.25 + bump * bump * 0.9;
        }
        case 'crags': {
          const ridge = 1 - Math.abs(Math.sin(a * 2.2 + phase));
          return 0.45 + rolling * 0.4 + ridge * ridge * 0.8;
        }
        default:
          return rolling + 0.8;
      }
    };
    const drawHillLayer = (
      baseY: number,
      amp: number,
      freq: number,
      phase: number,
      fill: string,
      shape: PovHorizonSilhouette,
    ) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(0, h);
      const steps = shape === 'rolling' ? 40 : 72;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const a = u * Math.PI * 2 * freq + headingAngle * (1.2 + freq * 0.4) + phase;
        ctx.lineTo(u * w, baseY - silhouetteAt(shape, a, phase) * amp);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    };
    const farShape = palette.silhouette;
    const nearShape: PovHorizonSilhouette =
      farShape === 'peaks' || farShape === 'rolling'
        ? farShape
        : farShape === 'ocean'
          ? 'ocean'
          : 'rolling';
    drawHillLayer(
      horizonY + 8,
      h * 0.06,
      1.1,
      0.4,
      golden ? palette.farGolden : palette.far,
      farShape,
    );
    if (farShape !== 'ocean') {
      drawHillLayer(
        horizonY + 14,
        h * (farShape === 'rolling' ? 0.042 : 0.026),
        1.7,
        2.1,
        golden ? palette.nearGolden : palette.near,
        nearShape,
      );
    }

    // Biome ground (meadow, snowfield, dune sand, sea-and-beach, golden grass, or heather) below horizon
    const groundGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    const stops = golden ? palette.groundGolden : palette.ground;
    if (farShape === 'ocean' && !golden) {
      groundGrad.addColorStop(0, stops[0]!);
      groundGrad.addColorStop(0.3, palette.near);
      groundGrad.addColorStop(0.36, stops[1]!);
      groundGrad.addColorStop(1, stops[2]!);
    } else if (stops.length === 2) {
      groundGrad.addColorStop(0, stops[0]!);
      groundGrad.addColorStop(1, stops[1]!);
    } else {
      groundGrad.addColorStop(0, stops[0]!);
      groundGrad.addColorStop(0.45, stops[1]!);
      groundGrad.addColorStop(1, stops[2]!);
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

    // Project nearby 3D water surfaces, Aquarium glass water columns & stepped water volumes
    const waterFp = waterLayoutFingerprint(map);
    if (waterFp !== this.cachedWaterFp) {
      this.cachedWaterFp = waterFp;
      this.cachedWaterMesh = buildWaterMesh(map);
    }
    const waterMesh = this.cachedWaterMesh;
    if (waterMesh && waterMesh.vertexCount >= 6) {
      const v = waterMesh.vertices;
      const quadCount = Math.floor(waterMesh.vertexCount / 6);
      const waterQuads: Array<{
        depth: number;
        p0: [number, number];
        p1: [number, number];
        p2: [number, number];
        p3: [number, number];
        kind: number;
      }> = [];
      const topTiles = new Map<number, Array<[number, number]>>();
      for (let q = 0; q < quadCount; q++) {
        const base = q * 6 * WATER_VERTEX_STRIDE;
        const o0 = base;
        const o1 = base + WATER_VERTEX_STRIDE;
        const o2 = base + WATER_VERTEX_STRIDE * 2;
        const o3 = base + WATER_VERTEX_STRIDE * 5;
        const mx = (v[o0]! + v[o1]! + v[o2]! + v[o3]!) * 0.25;
        const my = (v[o0 + 1]! + v[o1 + 1]! + v[o2 + 1]! + v[o3 + 1]!) * 0.25;
        const mz = (v[o0 + 2]! + v[o1 + 2]! + v[o2 + 2]! + v[o3 + 2]!) * 0.25;
        const dx = mx - frame.eye.x;
        const dy = my - frame.eye.y;
        const dz = mz - frame.eye.z;
        const depth = dx * frame.camForward.x + dy * frame.camForward.y + dz * frame.camForward.z;
        if (depth <= NEAR_PLANE || depth > 56) continue;
        const p0 = projectPt(v[o0]!, v[o0 + 1]!, v[o0 + 2]!);
        const p1 = projectPt(v[o1]!, v[o1 + 1]!, v[o1 + 2]!);
        const p2 = projectPt(v[o2]!, v[o2 + 1]!, v[o2 + 2]!);
        const p3 = projectPt(v[o3]!, v[o3 + 1]!, v[o3 + 2]!);
        if (!p0 || !p1 || !p2 || !p3) continue;
        waterQuads.push({ depth, p0, p1, p2, p3, kind: v[o0 + 6]! });
        const kind = v[o0 + 6]!;
        if (kind === PovWaterKind.OpenTop || kind === PovWaterKind.AquariumTop) {
          const xs = Math.min(v[o0]!, v[o1]!, v[o2]!, v[o3]!);
          const zs = Math.min(v[o0 + 2]!, v[o1 + 2]!, v[o2 + 2]!, v[o3 + 2]!);
          topTiles.set(Math.floor(zs + 0.02) * 4096 + Math.floor(xs + 0.02), [p0, p1, p2, p3]);
        }
      }
      waterQuads.sort((a, b) => b.depth - a.depth);
      const wetAt = (tx: number, tz: number): boolean => {
        if (tx < 0 || tz < 0 || tx >= map.width || tz >= map.height) return false;
        const i = tz * map.width + tx;
        return (map.waterLevel?.[i] ?? 0) > map.heights[i]!;
      };
      this.drawCanvasWaterSurface(
        ctx,
        topTiles,
        wetAt,
        w,
        h,
        horizonY,
        golden,
        frame,
        projectPt,
        params.timeSec,
      );
      for (const q of waterQuads) {
        if (q.kind === PovWaterKind.OpenTop || q.kind === PovWaterKind.AquariumTop) continue;
        if (q.kind === PovWaterKind.AquariumColumn) {
          ctx.fillStyle = golden ? 'rgba(34, 78, 108, 0.44)' : 'rgba(26, 122, 152, 0.44)';
        } else if (q.kind === PovWaterKind.AquariumDryGlass) {
          ctx.fillStyle = golden ? 'rgba(235, 184, 134, 0.18)' : 'rgba(196, 232, 246, 0.18)';
        } else {
          ctx.fillStyle = golden ? 'rgba(54, 84, 114, 0.78)' : 'rgba(36, 118, 162, 0.78)';
        }
        ctx.beginPath();
        ctx.moveTo(q.p0[0], q.p0[1]);
        ctx.lineTo(q.p1[0], q.p1[1]);
        ctx.lineTo(q.p2[0], q.p2[1]);
        ctx.lineTo(q.p3[0], q.p3[1]);
        ctx.closePath();
        ctx.fill();
        if (q.kind === PovWaterKind.AquariumColumn) {
          // Crisp waterline meniscus line along top edge (p0 -> p1)
          ctx.strokeStyle = golden ? 'rgba(255, 212, 140, 0.65)' : 'rgba(182, 245, 252, 0.65)';
          ctx.lineWidth = Math.max(1.2, w / 640);
          ctx.beginPath();
          ctx.moveTo(q.p0[0], q.p0[1]);
          ctx.lineTo(q.p1[0], q.p1[1]);
          ctx.stroke();
        } else if (q.kind === PovWaterKind.AquariumDryGlass) {
          // Top stainless coping rail silhouette for clear Aquarium framing in Canvas2D fallback
          ctx.strokeStyle = 'rgba(164, 182, 198, 0.72)';
          ctx.lineWidth = Math.max(1.4, w / 600);
          ctx.beginPath();
          ctx.moveTo(q.p0[0], q.p0[1]);
          ctx.lineTo(q.p1[0], q.p1[1]);
          ctx.stroke();
        }
      }
    }

    const tunnelSpans = this.tunnels.visible(map, horizonKey, activeSpline, frame.arcLength);
    this.tunnels.paint(ctx, tunnelSpans, vp, NEAR_PLANE);
    let redrawRails: ((from: number, to: number) => void) | undefined;
    ctx.lineWidth = Math.max(2, w / 420);
    for (const spline of splines.values()) {
      const cols = defaultTrackColors(
        spline.style,
        spline.rideId,
        spline.trackColourIndex,
        spline.rideType,
      );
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
      const columns = this.supportColumnsFor(spline, map);
      for (let c = 0; c < columns.length; c += 4) {
        const sx = columns[c]!;
        const sz = columns[c + 2]!;
        if ((sx - frame.eye.x) ** 2 + (sz - frame.eye.z) ** 2 > 1800) continue;
        const pTop = projectPt(sx, columns[c + 1]!, sz);
        const pBot = projectPt(sx, columns[c + 3]!, sz);
        if (pTop && pBot) {
          ctx.moveTo(pTop[0], pTop[1]);
          ctx.lineTo(pBot[0], pBot[1]);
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

      const railPoint = (i: number, side: number) => {
        const o = i * 3;
        return projectPt(
          spline.pos[o]! + spline.right[o]! * side + spline.up[o]! * rise,
          spline.pos[o + 1]! + spline.right[o + 1]! * side + spline.up[o + 1]! * rise,
          spline.pos[o + 2]! + spline.right[o + 2]! * side + spline.up[o + 2]! * rise,
        );
      };
      if (tunnelSpans.length && spline.rideId === activeSpline?.rideId) {
        const railColor = ctx.strokeStyle;
        redrawRails = (from, to) => {
          ctx.save();
          ctx.strokeStyle = railColor;
          ctx.lineWidth = Math.max(2, w / 420);
          ctx.beginPath();
          for (const side of [-halfGauge, halfGauge])
            for (let i = from; i < to; i++) {
              const a = railPoint(i, side),
                b = railPoint(i + 1, side);
              if (a && b) {
                ctx.moveTo(...a);
                ctx.lineTo(...b);
              }
            }
          ctx.stroke();
          ctx.restore();
        };
      }
      for (const side of [-halfGauge, halfGauge]) {
        ctx.beginPath();
        let drawing = false;
        for (let i = 0; i < spline.count; i++) {
          const pt = railPoint(i, side);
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

    if (redrawRails) this.tunnels.paint(ctx, tunnelSpans, vp, NEAR_PLANE, redrawRails);
    // Software 3D depth-sorted rasterizer for sculpted dynamic cars & front-car cockpit
    const carsMesh = buildDynamicCarsAndCockpitMesh(
      snapshot,
      splines,
      frame,
      activeSpline,
      activeLeadCarRowIndex,
      showCarOverlay,
      undefined,
      { near: NEAR_PLANE, far: CANVAS_CAR_MAX_DEPTH },
    );
    if (carsMesh.vertexCount >= 3) {
      const sunX = golden ? -0.74 : 0.55;
      const sunY = golden ? 0.145 : 0.68;
      const sunZ = golden ? -0.66 : -0.48;
      const sunInv = 1 / Math.hypot(sunX, sunY, sunZ);
      const lx = sunX * sunInv;
      const ly = sunY * sunInv;
      const lz = sunZ * sunInv;

      const v = carsMesh.vertices;
      const triCount = Math.floor(carsMesh.vertexCount / 3);
      const tris = this.carTris.reserve(triCount);
      let n = 0;
      const [vp0, vp1, , vp3, vp4, vp5, , vp7, vp8, vp9, , vp11, vp12, vp13, , vp15] =
        vp as unknown as number[];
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

        // Depth window first: it is cheaper than projecting and rejects most far-train triangles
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
        if (avgDepth <= NEAR_PLANE || avgDepth > CANVAS_CAR_MAX_DEPTH) continue;

        // Same arithmetic as `projectPt`, without allocating a point per vertex
        const cw0 = vp3 * ax + vp7 * ay + vp11 * az + vp15;
        if (cw0 <= NEAR_PLANE) continue;
        const cw1 = vp3 * bx + vp7 * by + vp11 * bz + vp15;
        if (cw1 <= NEAR_PLANE) continue;
        const cw2 = vp3 * cx + vp7 * cy + vp11 * cz + vp15;
        if (cw2 <= NEAR_PLANE) continue;
        const sx0 = (((vp0 * ax + vp4 * ay + vp8 * az + vp12) / cw0) * 0.5 + 0.5) * w;
        const sy0 = (0.5 - ((vp1 * ax + vp5 * ay + vp9 * az + vp13) / cw0) * 0.5) * h;
        const sx1 = (((vp0 * bx + vp4 * by + vp8 * bz + vp12) / cw1) * 0.5 + 0.5) * w;
        const sy1 = (0.5 - ((vp1 * bx + vp5 * by + vp9 * bz + vp13) / cw1) * 0.5) * h;
        const sx2 = (((vp0 * cx + vp4 * cy + vp8 * cz + vp12) / cw2) * 0.5 + 0.5) * w;
        const sy2 = (0.5 - ((vp1 * cx + vp5 * cy + vp9 * cz + vp13) / cw2) * 0.5) * h;

        // Fast viewport frustum culling for distant off-screen park trains
        if (
          (sx0 < -80 && sx1 < -80 && sx2 < -80) ||
          (sx0 > w + 80 && sx1 > w + 80 && sx2 > w + 80) ||
          (sy0 < -80 && sy1 < -80 && sy2 < -80) ||
          (sy0 > h + 80 && sy1 > h + 80 && sy2 > h + 80)
        ) {
          continue;
        }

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

        const xy = n * 6;
        tris.xy[xy] = sx0;
        tris.xy[xy + 1] = sy0;
        tris.xy[xy + 2] = sx1;
        tris.xy[xy + 3] = sy1;
        tris.xy[xy + 4] = sx2;
        tris.xy[xy + 5] = sy2;
        tris.depth[n] = depth;
        tris.style[n] = cssHexColor(r, g, b);
        n++;
      }

      // Far to near; equal depths keep emission order
      const order = tris.sortByDepthDescending(n);
      ctx.lineWidth = 0.65;
      // Setting a colour string parses it, so only set it when it changes
      let fill = '';
      let stroke = '';
      for (let k = 0; k < n; k++) {
        const i = order[k]!;
        const xy = i * 6;
        const ax = tris.xy[xy]!;
        const ay = tris.xy[xy + 1]!;
        const bx = tris.xy[xy + 2]!;
        const by = tris.xy[xy + 3]!;
        const cx = tris.xy[xy + 4]!;
        const cy = tris.xy[xy + 5]!;
        const stroked = tris.depth[i]! < 1.5;
        // A triangle wholly off the canvas touches no pixel (the stroke's miter joins reach at
        // most 10 × half the 0.65 line width past a vertex)
        const pad = stroked ? 4 : 1;
        if (
          (ax < -pad && bx < -pad && cx < -pad) ||
          (ax > w + pad && bx > w + pad && cx > w + pad) ||
          (ay < -pad && by < -pad && cy < -pad) ||
          (ay > h + pad && by > h + pad && cy > h + pad)
        ) {
          continue;
        }
        const style = tris.style[i]!;
        if (style !== fill) {
          ctx.fillStyle = style;
          fill = style;
        }
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.lineTo(cx, cy);
        // fill() closes the triangle itself; only the outline stroke needs the closing edge
        if (stroked) ctx.closePath();
        ctx.fill();
        if (stroked) {
          if (style !== stroke) {
            ctx.strokeStyle = style;
            stroke = style;
          }
          ctx.stroke();
        }
      }
    }
  }

  dispose(): void {
    // Nothing to release for 2D context
  }
}
