import type { PovHorizonBiome } from './coaster-pov-horizon';

type Rgb = readonly [number, number, number];

/** Per-biome water body appearance for the 3D Coaster Cam. */
export interface PovWaterLook {
  /** In-scattered colour of deep water (what a bottomless lake looks like from above). */
  deep: Rgb;
  /** Light extinction per world unit of view path (1 world unit = one tile = 6 m). */
  turbidity: number;
  /** Shoreline foam strength (0 = none). */
  foam: number;
  /** Height scale of the far-shore silhouette mirrored at grazing angles (0 = open sea). */
  ridge: number;
  /** Wave roughness multiplier. */
  chop: number;
}

export const POV_WATER_LOOK: Readonly<Record<PovHorizonBiome, PovWaterLook>> = {
  temperate: { deep: [0.06, 0.2, 0.22], turbidity: 3.2, foam: 0.55, ridge: 1.0, chop: 0.85 },
  tundra: { deep: [0.06, 0.22, 0.32], turbidity: 2.0, foam: 0.45, ridge: 1.4, chop: 0.6 },
  desert: { deep: [0.05, 0.2, 0.22], turbidity: 3.6, foam: 0.6, ridge: 0.9, chop: 0.9 },
  'tropical-coast': { deep: [0.0, 0.36, 0.4], turbidity: 1.5, foam: 0.85, ridge: 0.35, chop: 1.0 },
  savanna: { deep: [0.07, 0.21, 0.19], turbidity: 3.6, foam: 0.5, ridge: 0.7, chop: 0.8 },
  highland: { deep: [0.05, 0.16, 0.19], turbidity: 3.0, foam: 0.5, ridge: 1.2, chop: 0.9 },
};

/**
 * Procedural water surface shading shared by the POV water pass and the horizon ocean.
 * Everything is analytic: multi-octave dispersive wave slopes with gust patches, a reflected
 * copy of the sky dome (gradient, sun glow, cumulus) with a biome far-shore band, Schlick
 * Fresnel, sun glints and depth-based transmittance.
 */
export const POV_WATER_GLSL = `
float wHash(vec2 p) {
  p = fract(p * vec2(233.34, 851.73));
  p += dot(p, p + 23.45);
  return fract(p.x * p.y);
}

float wNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = wHash(i);
  float b = wHash(i + vec2(1.0, 0.0));
  float c = wHash(i + vec2(0.0, 1.0));
  float d = wHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Height-field slope (dh/dx, dh/dz) of a sum of dispersive directional waves.
// footprint = world size of one pixel; octaves finer than ~4 pixels fade out (no shimmer aliasing).
vec2 waterSlope(vec2 p, float t, float footprint, float chop, int octaves) {
  // Slow non-periodic gust patches (cat's paws) break up any regularity
  float gust = wNoise(p * 0.35 + vec2(t * 0.031, -t * 0.017));
  vec2 q = p + vec2(sin(p.y * 0.37 + t * 0.11), cos(p.x * 0.41 - t * 0.09)) * 0.35;
  vec2 g = vec2(0.0);
  float lambda = 1.9;
  float ang = 0.35;
  for (int i = 0; i < 6; i++) {
    float fade = clamp(lambda / (footprint * 4.0) - 1.0, 0.0, 1.0);
    // Each octave is shorter than the last: once one is too fine, all later ones are too
    if (fade <= 0.0 || i >= octaves) break;
    vec2 d = vec2(cos(ang), sin(ang));
    float k = 6.2831853 / lambda;
    // Deep-water dispersion (1 world unit = 6 m), slowed to read as a breezy lake
    float omega = sqrt(9.8 * k / 6.0) * 0.62;
    float steep = i < 2 ? 0.05 : (i < 4 ? 0.065 : 0.075);
    // Fine ripples gather in gust patches; long swell is everywhere
    float patchAmt = i < 3 ? 0.75 + 0.5 * gust : 0.2 + 1.5 * gust * gust;
    g += d * (steep * cos(dot(d, q) * k - omega * t + float(i) * 1.7)) * fade * patchAmt;
    lambda *= 0.52;
    ang += 2.39996; // golden angle: directions never line up into a visible grid
  }
  return g * chop;
}

// detail = 0 skips clouds and the far-shore band (for barely reflective, steep views)
vec3 waterSkyColor(vec3 R, float golden, vec3 sunDir, float t, vec3 land, float ridge, float detail) {
  float elev = max(R.y, 0.0);
  vec3 daySky = mix(vec3(0.84, 0.93, 0.99), vec3(0.28, 0.62, 0.94), smoothstep(0.0, 0.28, elev));
  daySky = mix(daySky, vec3(0.08, 0.34, 0.78), smoothstep(0.22, 0.84, elev));
  vec3 ghSky = mix(vec3(1.00, 0.78, 0.42), vec3(0.92, 0.38, 0.20), smoothstep(0.0, 0.17, elev));
  ghSky = mix(ghSky, vec3(0.35, 0.16, 0.36), smoothstep(0.14, 0.42, elev));
  ghSky = mix(ghSky, vec3(0.07, 0.09, 0.25), smoothstep(0.36, 0.82, elev));
  vec3 sky = mix(daySky, ghSky, golden);
  float sunDot = max(0.0, dot(R, sunDir));
  sky += mix(vec3(1.0, 0.96, 0.84) * pow(sunDot, 14.0) * 0.2, vec3(1.0, 0.56, 0.22) * pow(sunDot, 5.0) * 0.48 + vec3(1.0, 0.84, 0.48) * pow(sunDot, 28.0) * 0.58, golden);
  if (detail > 0.5 && R.y > 0.02 && R.y < 0.6) {
    vec2 cumUv = R.xz / (R.y + 0.14) * 1.65 + vec2(t * 0.014, -t * 0.007);
    float density = wNoise(cumUv);
    float cum = smoothstep(0.58, 0.8, density) * smoothstep(0.02, 0.16, R.y);
    vec3 cloud = mix(vec3(0.94, 0.96, 0.98), mix(vec3(0.62, 0.32, 0.30), vec3(1.0, 0.80, 0.52), pow(sunDot, 2.0)), golden);
    sky = mix(sky, cloud, cum * 0.85);
  }
  // Mirrored far shore: a soft biome silhouette band just above the reflected horizon
  if (detail > 0.5 && ridge > 0.001 && R.y < ridge * 0.05) {
    float az = atan(R.z, R.x);
    float rim = ridge * (0.008 + 0.03 * wNoise(vec2(az * 7.0, 1.3)));
    sky = mix(sky, land, 1.0 - smoothstep(rim - 0.006, rim + 0.01, R.y));
  }
  return sky;
}
`;
