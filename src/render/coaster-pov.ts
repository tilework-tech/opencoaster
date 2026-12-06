import type { Snapshot } from '../worker/snapshot';
import { buildAllPovTracksFromSnapshot, trackLayoutFingerprint } from './coaster-pov-camera';
import type { PovCameraFrame, PovTrackSpline, Vec3 } from './coaster-pov-camera';
import {
  BILLBOARD_VERTEX_STRIDE,
  buildAllTracksMesh,
  buildDynamicCarsAndCockpitMesh,
  buildTerrainAndPathsMesh,
  buildWaterMesh,
  collectPovBillboards,
  collectPovLights,
  LIT_VERTEX_STRIDE,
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
}

const FOV_Y_RAD = (68 * Math.PI) / 180;
export const POV_NEAR_PLANE = 0.035;
const NEAR_PLANE = POV_NEAR_PLANE;
const FAR_PLANE = 260;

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

// ============================================================================
// GLSL ES 3.00 SHADERS
// ============================================================================

const SKY_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vNdc;
void main() {
  vec2 p = POS[gl_VertexID];
  vNdc = p;
  gl_Position = vec4(p, 0.9999, 1.0);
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

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    v += amp * noise2(p);
    p = p * 2.04 + vec2(13.7, 7.3);
    amp *= 0.5;
  }
  return v;
}

void main() {
  vec3 rd = normalize(
    uCamForward +
    uCamRight * (vNdc.x * uAspect * uTanHalfFov) +
    uCamUp * (vNdc.y * uTanHalfFov)
  );
  float elev = clamp(rd.y, -0.35, 1.0);

  // Day palette
  vec3 dayZenith = vec3(0.11, 0.41, 0.84);
  vec3 dayMid = vec3(0.36, 0.68, 0.96);
  vec3 dayHorizon = vec3(0.82, 0.92, 0.99);
  vec3 daySky = mix(dayHorizon, dayMid, smoothstep(0.0, 0.32, max(0.0, elev)));
  daySky = mix(daySky, dayZenith, smoothstep(0.25, 0.88, max(0.0, elev)));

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

  // Solar scattering & sun disc
  float sunDot = max(0.0, dot(rd, sunDir));
  vec3 dayGlow = vec3(1.0, 0.96, 0.84) * (pow(sunDot, 12.0) * 0.24 + pow(sunDot, 260.0) * 1.1);
  vec3 ghGlow =
    vec3(1.0, 0.56, 0.22) * pow(sunDot, 5.0) * 0.48 +
    vec3(1.0, 0.84, 0.48) * pow(sunDot, 28.0) * 0.58 +
    vec3(1.0, 0.97, 0.84) * smoothstep(0.9985, 0.99945, sunDot) * 1.6;
  sky += mix(dayGlow, ghGlow, uGolden);

  // Procedural sky dome clouds (above horizon)
  if (rd.y > 0.025) {
    vec2 cloudUv = rd.xz / (rd.y + 0.18) * 1.35 + vec2(uTime * 0.012, -uTime * 0.006);
    float n = fbm(cloudUv);
    float cloudMask = smoothstep(0.47, 0.76, n) * smoothstep(0.025, 0.22, rd.y);
    vec3 dayCloud = mix(vec3(0.78, 0.86, 0.95), vec3(1.0, 0.99, 0.97), smoothstep(0.45, 0.78, n));
    vec3 ghCloudBase = mix(vec3(0.28, 0.14, 0.28), vec3(0.98, 0.52, 0.26), pow(sunDot, 2.2) * 0.85 + 0.25);
    vec3 ghCloudLit = mix(ghCloudBase, vec3(1.0, 0.86, 0.54), pow(sunDot, 6.0) * 0.9);
    sky = mix(sky, mix(dayCloud, ghCloudLit, uGolden), cloudMask * 0.72);
  }

  // Soft ground haze below horizon
  vec3 belowColor = mix(vec3(0.42, 0.55, 0.42), vec3(0.24, 0.15, 0.17), uGolden);
  sky = mix(belowColor, sky, smoothstep(-0.18, 0.01, rd.y));

  outColor = vec4(sky, 1.0);
}`;

const LIT_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aMat;

uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out float vMat;

void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  vColor = aColor;
  vMat = aMat;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const LIT_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in float vMat;

uniform vec3 uCamEye;
uniform float uGolden;
uniform float uTime;

out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.12);
  return fract(p.x * p.y);
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamEye - vWorldPos);
  // Orient double-sided procedural mesh faces cleanly toward the camera
  if (dot(N, V) < 0.0) N = -N;
  float dist = length(uCamEye - vWorldPos);

  vec3 sunDayDir = normalize(vec3(0.55, 0.68, -0.48));
  vec3 sunGhDir = normalize(vec3(-0.74, 0.145, -0.66));
  vec3 L = normalize(mix(sunDayDir, sunGhDir, uGolden));

  vec3 albedo = vColor;
  bool isEmissive = (vMat > 6.5 && vMat < 7.5);
  bool isFoliage = (vMat > 7.5 && vMat < 8.5);
  bool isGlass = (vMat > 8.5 && vMat < 9.5);
  bool isMasonry = (vMat > 9.5 && vMat < 10.5);
  bool isPaint = (vMat > 10.5);

  // Crisp procedural surface micro-detail by material
  if (vMat < 0.5) {
    // Terrain: subtle grass/earth grain
    float grain = sin(vWorldPos.x * 9.0) * cos(vWorldPos.z * 9.0) * 0.03 +
                  (hash21(floor(vWorldPos.xz * 6.0)) - 0.5) * 0.045;
    albedo *= (1.0 + grain);
  } else if (vMat < 1.5) {
    // Cliff walls: horizontal sedimentary strata
    float strata = sin(vWorldPos.y * 28.0 + sin(vWorldPos.x * 3.0 + vWorldPos.z * 3.0)) * 0.07;
    albedo *= (1.0 + strata);
  } else if (vMat < 2.5) {
    // Footpaths: subtle paving stone grid
    vec2 tileUv = fract(vWorldPos.xz * 4.0);
    float seam = smoothstep(0.0, 0.06, tileUv.x) * smoothstep(0.0, 0.06, tileUv.y);
    albedo *= mix(0.86, 1.04, seam);
  } else if (vMat > 4.5 && vMat < 5.5) {
    // Timber wood grain
    float wood = sin((vWorldPos.x + vWorldPos.y * 2.5 + vWorldPos.z) * 26.0) * 0.05;
    albedo *= (1.0 + wood);
  } else if (vMat > 5.5 && vMat < 6.5) {
    // Water flume channel shimmer
    float rip = sin(vWorldPos.x * 12.0 + uTime * 5.0) * cos(vWorldPos.z * 12.0 - uTime * 4.0);
    albedo += vec3(0.06, 0.08, 0.10) * rip;
  } else if (isFoliage) {
    // Lush organic foliage dapple
    float leafGrain = (hash21(floor(vWorldPos.xz * 12.0 + vWorldPos.y * 10.0)) - 0.5) * 0.075;
    albedo *= (1.0 + leafGrain);
  } else if (isMasonry) {
    // Subtle dressed stone/brick micro-variation
    float stoneGrain = (hash21(floor(vWorldPos.xz * 10.0 + vWorldPos.y * 12.0)) - 0.5) * 0.045;
    albedo *= (1.0 + stoneGrain);
  }

  vec3 viewDir = normalize(vWorldPos - uCamEye);
  vec3 sunColor = mix(vec3(1.02, 0.98, 0.90), vec3(1.18, 0.62, 0.28), uGolden);
  vec3 skyFill = mix(vec3(0.46, 0.60, 0.80), vec3(0.24, 0.18, 0.36), uGolden);
  vec3 groundFill = mix(vec3(0.26, 0.30, 0.22), vec3(0.18, 0.11, 0.13), uGolden);
  vec3 hemi = mix(groundFill, skyFill, N.y * 0.5 + 0.5);

  vec3 color;
  if (isEmissive) {
    // Self-illuminated warm lantern glass, fairground chasing bulbs, beacons & lit windows
    color = albedo * mix(1.08, 1.48, uGolden) + vec3(0.24, 0.15, 0.04) * uGolden;
  } else {
    float wrapAmt = isFoliage ? 0.42 : 0.26;
    float wrapDiff = max(0.0, (dot(N, L) + wrapAmt) / (1.0 + wrapAmt));
    color = albedo * (hemi * mix(0.68, 0.52, uGolden) + sunColor * wrapDiff * mix(0.76, 0.94, uGolden));

    // Specular highlights on steel rails, glossy cars, glass panes, water channels & painted rides
    float specPower = isGlass ? 64.0 : ((vMat > 2.5 && vMat < 4.5) ? 44.0 : (isPaint ? 24.0 : 14.0));
    float specStrength = isGlass
      ? 0.82
      : (vMat > 3.5 && vMat < 4.5)
        ? 0.65
        : (vMat > 2.5 && vMat < 3.5)
          ? 0.52
          : (vMat > 5.5 && vMat < 6.5)
            ? 0.38
            : isPaint
              ? 0.20
              : 0.05;
    vec3 H = normalize(L + V);
    float spec = pow(max(0.0, dot(N, H)), specPower) * specStrength;
    color += sunColor * spec;

    // Sky/sunset Fresnel reflections on glass panels & observation cabin windows
    if (isGlass) {
      float fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.6);
      vec3 reflSky = mix(vec3(0.56, 0.80, 0.98), vec3(1.0, 0.62, 0.30), uGolden);
      color = mix(color, reflSky, clamp(fresnel * 0.52, 0.0, 0.65));
    }

    // Golden Hour warm backlit rim lighting & foliage sun translucency
    if (uGolden > 0.01) {
      float rim = pow(1.0 - max(0.0, dot(N, V)), 2.8);
      float sunAlign = max(0.0, dot(-V, L)) * 0.65 + 0.35;
      if (isFoliage) {
        float backLight = pow(max(0.0, dot(viewDir, L)), 3.0);
        color += vec3(0.36, 0.20, 0.05) * backLight * uGolden;
        color += vec3(0.95, 0.55, 0.22) * rim * sunAlign * 0.24 * uGolden;
      } else if (vMat > 2.5) {
        color += vec3(1.0, 0.64, 0.28) * rim * sunAlign * 0.36 * uGolden;
      }
    }
  }

  // Aerial perspective / sunset horizon silhouette fog
  float sunFogAmt = pow(max(0.0, dot(viewDir, L)), 4.0);
  vec3 dayFog = vec3(0.76, 0.88, 0.98);
  vec3 ghFog = mix(vec3(0.50, 0.26, 0.34), vec3(0.99, 0.64, 0.32), sunFogAmt * 0.85 + 0.15);
  vec3 fogCol = mix(dayFog, ghFog, uGolden);

  // Darken distant coasters, rides & conifer silhouettes slightly in Golden Hour before fogging
  float silhouetteFade = smoothstep(16.0, 56.0, dist) * uGolden;
  if (!isEmissive && (vMat > 2.5 || isFoliage)) {
    color = mix(color, color * vec3(0.34, 0.25, 0.36), silhouetteFade * (isFoliage ? 0.58 : 0.48));
  }

  float fogDensity = mix(0.0085, 0.0125, uGolden);
  float fogFactor = 1.0 - exp(-dist * fogDensity);
  float maxFog = isEmissive ? 0.55 : 0.92;
  color = mix(color, fogCol, clamp(fogFactor, 0.0, maxFog));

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

  // Dual-octave animated ripples
  float w1 = sin(vWorldPos.x * 5.2 + uTime * 2.4 + vWorldPos.z * 2.1);
  float w2 = cos(vWorldPos.z * 6.4 - uTime * 1.9 - vWorldPos.x * 2.8);
  vec3 N = normalize(vec3((w1 + w2) * 0.045, 1.0, (w1 - w2) * 0.045));

  vec3 sunDayDir = normalize(vec3(0.55, 0.68, -0.48));
  vec3 sunGhDir = normalize(vec3(-0.74, 0.145, -0.66));
  vec3 L = normalize(mix(sunDayDir, sunGhDir, uGolden));

  float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.2);
  vec3 deepCol = mix(vec3(0.08, 0.36, 0.56), vec3(0.11, 0.12, 0.24), uGolden);
  vec3 reflCol = mix(vec3(0.52, 0.80, 0.98), vec3(0.98, 0.58, 0.30), uGolden);
  vec3 color = mix(deepCol, reflCol, clamp(0.28 + fresnel * 0.68, 0.0, 0.95));

  vec3 H = normalize(L + V);
  float sparkle = pow(max(0.0, dot(N, H)), 96.0);
  color += mix(vec3(1.0, 0.98, 0.9), vec3(1.0, 0.82, 0.45), uGolden) * sparkle * 1.2;

  vec3 viewDir = normalize(vWorldPos - uCamEye);
  float sunFogAmt = pow(max(0.0, dot(viewDir, L)), 4.0);
  vec3 fogCol = mix(
    vec3(0.76, 0.88, 0.98),
    mix(vec3(0.50, 0.26, 0.34), vec3(0.99, 0.64, 0.32), sunFogAmt * 0.85 + 0.15),
    uGolden
  );
  float fogFactor = 1.0 - exp(-dist * mix(0.0085, 0.0125, uGolden));
  color = mix(color, fogCol, clamp(fogFactor, 0.0, 0.92));

  outColor = vec4(color, 0.84);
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

  vec3 dayFog = vec3(0.76, 0.88, 0.98);
  vec3 ghFog = mix(vec3(0.50, 0.26, 0.34), vec3(0.99, 0.64, 0.32), pow(sunAlign, 4.0) * 0.85 + 0.15);
  vec3 fogCol = mix(dayFog, ghFog, uGolden);
  float fogFactor = 1.0 - exp(-dist * mix(0.0085, 0.0125, uGolden));
  color = mix(color, fogCol, clamp(fogFactor, 0.0, 0.92));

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
  private readonly skyProg: WebGLProgram;
  private readonly litProg: WebGLProgram;
  private readonly waterProg: WebGLProgram;
  private readonly billboardProg: WebGLProgram;
  private readonly lightProg: WebGLProgram;

  private readonly emptyVao: WebGLVertexArrayObject;
  private terrainBuf: StaticBuffer | null = null;
  private terrainHasFallbackBarriers = true;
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

  private readonly pageTextures = new Map<number, WebGLTexture>();
  private lastPagesVersion = -1;
  private cachedMap: MapData | null = null;
  private cachedTrackFingerprint = '';
  private cachedPropsFingerprint = '';
  private cachedDynamicPropsKey = '';
  private cachedDynamicPropsCount = 0;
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

    this.skyProg = linkProgram(gl, SKY_VS, SKY_FS);
    this.litProg = linkProgram(gl, LIT_VS, LIT_FS);
    this.waterProg = linkProgram(gl, WATER_VS, WATER_FS);
    this.billboardProg = linkProgram(gl, BILLBOARD_VS, BILLBOARD_FS);
    this.lightProg = linkProgram(gl, LIGHT_VS, LIGHT_FS);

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
      uCamEye: gl.getUniformLocation(this.litProg, 'uCamEye'),
      uGolden: gl.getUniformLocation(this.litProg, 'uGolden'),
      uTime: gl.getUniformLocation(this.litProg, 'uTime'),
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
    } = params;
    const gl = this.gl;

    const wantFallbackBarriers = this.worldModels === null;

    // Rebuild static terrain & water meshes only when MapData or barrier fallback mode changes
    if (map !== this.cachedMap || wantFallbackBarriers !== this.terrainHasFallbackBarriers) {
      this.deleteStaticBuffer(this.terrainBuf);
      this.terrainBuf = this.uploadStaticLitMesh(
        buildTerrainAndPathsMesh(map, wantFallbackBarriers),
      );
      this.terrainHasFallbackBarriers = wantFallbackBarriers;
      if (map !== this.cachedMap) {
        this.deleteStaticBuffer(this.waterBuf);
        this.waterBuf = this.uploadStaticWaterMesh(buildWaterMesh(map));
        this.cachedMap = map;
        this.cachedTrackFingerprint = '';
        this.cachedPropsFingerprint = '';
        this.cachedDynamicPropsKey = '';
        this.cachedLightsTick = -1;
      }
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

    gl.viewport(0, 0, w, h);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(0.1, 0.2, 0.35, 1);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    const aspect = w / Math.max(1, h);
    const tanHalfFov = Math.tan(FOV_Y_RAD * 0.5);
    const golden = lighting === 'golden-hour' ? 1.0 : 0.0;

    const proj = perspectiveMat4(FOV_Y_RAD, aspect, NEAR_PLANE, FAR_PLANE);
    const view = viewMat4(frame.eye, frame.camRight, frame.camUp, frame.camForward);
    const viewProj = multiplyMat4(proj, view);

    // ------------------------------------------------------------------------
    // Pass 1: Procedural Sky Dome & Sunset Clouds (no depth write)
    // ------------------------------------------------------------------------
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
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

    // ------------------------------------------------------------------------
    // Pass 2: Lit 3D Terrain, Cliffs, Footpaths, All Coaster Tracks & Trains
    // ------------------------------------------------------------------------
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.useProgram(this.litProg);
    gl.uniformMatrix4fv(this.litLoc.uViewProj!, false, viewProj);
    gl.uniform3f(this.litLoc.uCamEye!, frame.eye.x, frame.eye.y, frame.eye.z);
    gl.uniform1f(this.litLoc.uGolden!, golden);
    gl.uniform1f(this.litLoc.uTime!, timeSec);

    if (this.terrainBuf && this.terrainBuf.vertexCount > 0) {
      gl.bindVertexArray(this.terrainBuf.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.terrainBuf.vertexCount);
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
      if (this.cachedDynamicPropsCount > 0) {
        gl.bindVertexArray(this.dynamicPropsVao);
        gl.drawArrays(gl.TRIANGLES, 0, this.cachedDynamicPropsCount);
      }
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

    gl.bindVertexArray(null);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    this.deleteStaticBuffer(this.terrainBuf);
    this.deleteStaticBuffer(this.waterBuf);
    this.deleteStaticBuffer(this.trackBuf);
    this.deleteStaticBuffer(this.worldPropsBuf);
    this.terrainBuf = null;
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

    for (const tex of this.pageTextures.values()) gl.deleteTexture(tex);
    this.pageTextures.clear();

    gl.deleteProgram(this.skyProg);
    gl.deleteProgram(this.litProg);
    gl.deleteProgram(this.waterProg);
    gl.deleteProgram(this.billboardProg);
    gl.deleteProgram(this.lightProg);
  }
}

/**
 * Lightweight 3D software Canvas2D fallback when WebGL2 is unavailable.
 * Projects the sky gradient, horizon, and 3D coaster rails smoothly in perspective.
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

    const { frame, lighting, snapshot } = params;
    const golden = lighting === 'golden-hour';

    // Sky & ground gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    if (golden) {
      skyGrad.addColorStop(0, '#161b48');
      skyGrad.addColorStop(0.42, '#c8502e');
      skyGrad.addColorStop(0.55, '#ffd074');
      skyGrad.addColorStop(0.56, '#363b28');
      skyGrad.addColorStop(1, '#1d2419');
    } else {
      skyGrad.addColorStop(0, '#1f6cd6');
      skyGrad.addColorStop(0.52, '#c8e6ff');
      skyGrad.addColorStop(0.54, '#568d4a');
      skyGrad.addColorStop(1, '#365a30');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // Project 3D track splines in software perspective
    const splines = this.getSplines(snapshot);
    const aspect = w / Math.max(1, h);
    const proj = perspectiveMat4(FOV_Y_RAD, aspect, NEAR_PLANE, FAR_PLANE);
    const view = viewMat4(frame.eye, frame.camRight, frame.camUp, frame.camForward);
    const vp = multiplyMat4(proj, view);

    const projectPt = (x: number, y: number, z: number): [number, number] | null => {
      const cw = vp[3]! * x + vp[7]! * y + vp[11]! * z + vp[15]!;
      if (cw <= 0.1) return null;
      const cx = (vp[0]! * x + vp[4]! * y + vp[8]! * z + vp[12]!) / cw;
      const cy = (vp[1]! * x + vp[5]! * y + vp[9]! * z + vp[13]!) / cw;
      return [(cx * 0.5 + 0.5) * w, (0.5 - cy * 0.5) * h];
    };

    ctx.lineWidth = Math.max(2, w / 420);
    for (const spline of splines.values()) {
      ctx.strokeStyle = golden ? '#f2a256' : '#e24751';
      for (const side of [-0.145, 0.145]) {
        ctx.beginPath();
        let drawing = false;
        for (let i = 0; i < spline.count; i++) {
          const o = i * 3;
          const pt = projectPt(
            spline.pos[o]! + spline.right[o]! * side,
            spline.pos[o + 1]! + spline.right[o + 1]! * side,
            spline.pos[o + 2]! + spline.right[o + 2]! * side,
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
  }

  dispose(): void {
    // Nothing to release for 2D context
  }
}
