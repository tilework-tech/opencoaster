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
  /** Lake-bed sediment albedo that replaces turf under open water. */
  bed: Rgb;
  /** Open lakes freeze over: drawn as an ice sheet with cracks and drifted snow, no lake bed. */
  ice?: boolean;
}

export const POV_WATER_LOOK: Readonly<Record<PovHorizonBiome, PovWaterLook>> = {
  temperate: {
    deep: [0.06, 0.2, 0.22],
    turbidity: 3.2,
    foam: 0.55,
    ridge: 1.0,
    chop: 0.85,
    bed: [0.4, 0.34, 0.24],
  },
  tundra: {
    deep: [0.06, 0.22, 0.32],
    turbidity: 2.0,
    foam: 0.45,
    ridge: 1.4,
    chop: 0.6,
    bed: [0.42, 0.44, 0.45],
    ice: true,
  },
  desert: {
    deep: [0.05, 0.2, 0.22],
    turbidity: 3.6,
    foam: 0.6,
    ridge: 0.9,
    chop: 0.9,
    bed: [0.5, 0.4, 0.27],
  },
  'tropical-coast': {
    deep: [0.0, 0.36, 0.4],
    turbidity: 1.5,
    foam: 0.85,
    ridge: 0.35,
    chop: 1.0,
    bed: [0.78, 0.7, 0.52],
  },
  savanna: {
    deep: [0.07, 0.21, 0.19],
    turbidity: 3.6,
    foam: 0.5,
    ridge: 0.7,
    chop: 0.8,
    bed: [0.46, 0.38, 0.25],
  },
  highland: {
    deep: [0.05, 0.16, 0.19],
    turbidity: 3.0,
    foam: 0.5,
    ridge: 1.2,
    chop: 0.9,
    bed: [0.36, 0.34, 0.28],
  },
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
  // Saturated sunset band: water mirrors the glowing horizon, not a hazy pastel
  // and the cooler upper sky reflects as deep indigo, so the lake keeps its depth
  // (a tight gradient, so each wave facet flips between gold and dusk: crisp ripple streaks)
  vec3 ghSky = mix(vec3(1.0, 0.7, 0.3), vec3(0.92, 0.32, 0.1), smoothstep(0.02, 0.12, elev));
  ghSky = mix(ghSky, vec3(0.34, 0.09, 0.18), smoothstep(0.12, 0.24, elev));
  ghSky = mix(ghSky, vec3(0.07, 0.08, 0.22), smoothstep(0.22, 0.4, elev));
  ghSky = mix(ghSky, vec3(0.03, 0.05, 0.16), smoothstep(0.4, 0.85, elev));
  vec3 sky = mix(daySky, ghSky, golden);
  float sunDot = max(0.0, dot(R, sunDir));
  sky += mix(vec3(1.0, 0.96, 0.84) * pow(sunDot, 14.0) * 0.2, vec3(1.0, 0.56, 0.22) * pow(sunDot, 5.0) * 0.48 + vec3(1.0, 0.84, 0.48) * pow(sunDot, 28.0) * 0.58, golden);
  if (detail > 0.5 && R.y > 0.02 && R.y < 0.6) {
    vec2 cumUv = R.xz / (R.y + 0.14) * 1.65 + vec2(t * 0.014, -t * 0.007);
    float density = wNoise(cumUv);
    float cum = smoothstep(0.58, 0.8, density) * smoothstep(0.02, 0.16, R.y);
    vec3 cloud = mix(vec3(0.94, 0.96, 0.98), mix(vec3(0.62, 0.32, 0.30), vec3(1.0, 0.80, 0.52), pow(sunDot, 2.0)), golden);
    // Sunset cumulus stay in the mirror as soft warm streaks, not a milky veil
    sky = mix(sky, cloud, cum * mix(0.85, 0.4, golden));
  }
  // Mirrored far shore: a soft biome silhouette band just above the reflected horizon
  if (detail > 0.5 && ridge > 0.001 && R.y < ridge * 0.05) {
    float az = atan(R.z, R.x);
    float rim = ridge * (0.008 + 0.03 * wNoise(vec2(az * 7.0, 1.3)));
    sky = mix(sky, land, 1.0 - smoothstep(rim - 0.006, rim + 0.01, R.y));
  }
  return sky;
}

// Distance to the nearest edge between ice plates (cheap 3x3 Voronoi border distance)
float iceCrack(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = vec2(wHash(i + g), wHash(i + g + 17.31));
      float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}

// Frozen lake surface: dark glassy black ice over deep water, milky ice toward the banks,
// pale plate cracks, wind-drifted snow and a low-glare mirror of the sky. Features are sized
// to stay readable from the lift hill, where one pixel spans about half a tile.
vec3 povIce(vec2 p, float depth, float footprint, vec3 V, vec3 L, float golden, vec3 sunCol, vec3 land, float ridge) {
  // Frozen ripples: a barely undulating sheet
  vec2 tilt = vec2(wNoise(p * 0.5), wNoise(p * 0.5 + 5.2)) - 0.5;
  vec3 N = normalize(vec3(tilt.x * 0.05, 1.0, tilt.y * 0.05));
  float ndv = max(0.02, dot(N, V));
  // Ice reflects less than water (lower index), and a capped mirror keeps it dark against snow
  float fresnel = min(0.03 + 0.97 * pow(1.0 - ndv, 5.0), 0.32);
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  vec3 refl = waterSkyColor(R, golden, L, 0.0, land, ridge, 1.0);

  float cloudy = wNoise(p * 0.3) * 0.7 + wNoise(p * 1.1) * 0.3;
  float shore = 1.0 - smoothstep(0.0, 0.3, depth);
  vec3 blackIce = vec3(0.03, 0.16, 0.26);
  vec3 milkyIce = vec3(0.4, 0.62, 0.74);
  vec3 ice = mix(blackIce, milkyIce, clamp(cloudy * 0.6 - 0.18 + shore * 0.5, 0.0, 1.0));
  vec3 skyLight = mix(vec3(0.7, 0.8, 0.92), vec3(0.6, 0.48, 0.6), golden);
  vec3 lit = ice * (skyLight + sunCol * max(0.0, L.y) * 0.45);
  vec3 color = lit * (1.0 - fresnel) + refl * fresnel;

  // Plate cracks: plates a few metres across, lines at least ~1 px wide; the fine network only
  // shows up close
  float c1 = iceCrack(p * 0.38);
  float c2 = iceCrack(p * 1.3 + 3.7);
  float f1 = footprint * 0.38;
  float f2 = footprint * 1.3;
  float crack = (1.0 - smoothstep(0.0, max(0.05, f1 * 0.9), c1)) * (1.0 - smoothstep(0.25, 0.6, f1));
  crack += (1.0 - smoothstep(0.0, max(0.04, f2 * 0.8), c2)) * (1.0 - smoothstep(0.15, 0.35, f2)) * 0.5;
  color = mix(color, vec3(0.8, 0.88, 0.94) * skyLight, clamp(crack, 0.0, 1.0) * 0.8);

  // Sun sheen on the polished sheet
  vec3 H = normalize(L + V);
  float nh = max(0.0, dot(N, H));
  color += sunCol * (pow(nh, 180.0) * 0.9 + pow(nh, 24.0) * 0.05);

  // Wind-drifted snow: banks along the shore and broad drifts out on the ice
  float snowN = wNoise(p * 0.22) * 0.6 + wNoise(p * 0.8) * 0.4;
  float snow = smoothstep(0.58, 0.72, snowN + shore * 0.7);
  vec3 snowCol = vec3(0.9, 0.94, 0.98) * (skyLight * 0.75 + sunCol * max(0.0, L.y) * 0.55);
  return mix(color, snowCol, snow);
}
`;
