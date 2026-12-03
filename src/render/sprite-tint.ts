const RED_LUMA = 0.2126;
const GREEN_LUMA = 0.7152;
const BLUE_LUMA = 0.0722;
const BASE_LIGHT = 0.12;
const LIGHT_RANGE = 0.88;
const TINT_STRENGTH = 0.78;

/** Recolours shaded art while leaving its alpha and baked depth intact. */
export function tintSpriteTexel(rgba: number, rgb: number): number {
  const red = rgba & 255;
  const green = (rgba >>> 8) & 255;
  const blue = (rgba >>> 16) & 255;
  const light = (red * RED_LUMA + green * GREEN_LUMA + blue * BLUE_LUMA) / 255;
  const scale = (BASE_LIGHT + light * LIGHT_RANGE) * TINT_STRENGTH;
  const original = 1 - TINT_STRENGTH;
  return (
    (rgba & 0xff000000) |
    (Math.round(blue * original + (rgb & 255) * scale) << 16) |
    (Math.round(green * original + ((rgb >>> 8) & 255) * scale) << 8) |
    Math.round(red * original + (rgb >>> 16) * scale)
  );
}

export const SPRITE_TINT_SHADER = `
vec3 tintSprite(vec3 texel, highp uint rgb) {
  vec3 tint = vec3(float(rgb >> 16u), float((rgb >> 8u) & 255u), float(rgb & 255u)) / 255.0;
  float light = dot(texel, vec3(${RED_LUMA}, ${GREEN_LUMA}, ${BLUE_LUMA}));
  return mix(texel, tint * (${BASE_LIGHT} + light * ${LIGHT_RANGE}), ${TINT_STRENGTH});
}`;
