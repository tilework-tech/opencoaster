import {
  LAMP_HEAD_HALO,
  LIGHT_PALETTES,
  LIGHT_STRIDE,
  LightKind,
  POOL_RADIUS_X,
  POOL_RADIUS_Y,
} from './night-lighting';
import type { Atmosphere, ParkLightBuffer } from './night-lighting';

const MODE_TINT = 0;
const MODE_LIFT = 1;
const MODE_POOL = 2;
const MODE_HEAD = 3;

const glslVec3 = (c: readonly [number, number, number]): string =>
  `vec3(${c.map((v) => (v / 255).toFixed(4)).join(', ')})`;

const paletteCoreArray = LIGHT_PALETTES.map((p) => glslVec3(p.core)).join(',\n  ');
const paletteMidArray = LIGHT_PALETTES.map((p) => glslVec3(p.mid)).join(',\n  ');
const paletteOuterArray = LIGHT_PALETTES.map((p) => glslVec3(p.outer)).join(',\n  ');

const vertexSource = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aLight;
layout(location = 1) in vec4 aStyle;
uniform vec2 uViewport;
uniform float uScale;
uniform float uDpr;
uniform int uMode;
out vec2 vCorner;
out float vScreenY;
flat out float vTwinkle;
flat out float vPoolScale;
flat out int vKind;
void main() {
  vTwinkle = aLight.w;
  vPoolScale = aStyle.w;
  vKind = int(aStyle.z + 0.5);
  if (uMode == ${MODE_TINT} || uMode == ${MODE_LIFT}) {
    vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
    vCorner = vec2(0.0);
    // p.y = 0 is bottom (-1 NDC), p.y = 1 is top (+1 NDC) -> vScreenY = 0 at top, 1 at bottom.
    vScreenY = clamp(1.0 - p.y, 0.0, 1.0);
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
    return;
  }
  vec2 corner = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
  vec2 centre = aLight.xy * uDpr;
  vec2 half_;
  if (uMode == ${MODE_POOL}) {
    half_ = vec2(${POOL_RADIUS_X.toFixed(1)}, ${POOL_RADIUS_Y.toFixed(1)}) * aStyle.x * uScale;
  } else {
    centre.y -= aLight.z * uScale;
    half_ = vec2(${LAMP_HEAD_HALO.toFixed(1)}) * aStyle.y * uScale;
  }
  if (half_.x <= 0.25 || half_.y <= 0.25) {
    vCorner = vec2(2.0);
    vScreenY = 0.0;
    gl_Position = vec4(-2.0, -2.0, 0.0, 1.0);
    return;
  }
  vec2 pos = floor(centre + corner * half_ + 0.5);
  vCorner = corner;
  vScreenY = 0.0;
  gl_Position = vec4(pos.x / uViewport.x * 2.0 - 1.0, 1.0 - pos.y / uViewport.y * 2.0, 0.0, 1.0);
}`;

const fragmentSource = `#version 300 es
precision highp float;
precision highp int;
uniform int uMode;
uniform vec3 uTint;
uniform vec3 uTintTop;
uniform vec3 uLift;
uniform float uLightStrength;
in vec2 vCorner;
in float vScreenY;
flat in float vTwinkle;
flat in float vPoolScale;
flat in int vKind;
out vec4 outColor;

const vec3 PALETTE_CORE[${LIGHT_PALETTES.length}] = vec3[${LIGHT_PALETTES.length}](
  ${paletteCoreArray}
);
const vec3 PALETTE_MID[${LIGHT_PALETTES.length}] = vec3[${LIGHT_PALETTES.length}](
  ${paletteMidArray}
);
const vec3 PALETTE_OUTER[${LIGHT_PALETTES.length}] = vec3[${LIGHT_PALETTES.length}](
  ${paletteOuterArray}
);

void main() {
  if (uMode == ${MODE_TINT}) {
    float t = pow(clamp(vScreenY, 0.0, 1.0), 0.78);
    outColor = vec4(mix(uTintTop, uTint, t), 1.0);
    return;
  }
  if (uMode == ${MODE_LIFT}) {
    float t = pow(clamp(vScreenY, 0.0, 1.0), 0.85);
    outColor = vec4(uLift * (0.72 + 0.28 * t), 1.0);
    return;
  }
  float radius = length(vCorner);
  if (radius >= 1.0) discard;
  int idx = clamp(vKind, 0, ${LIGHT_PALETTES.length - 1});
  vec3 core = PALETTE_CORE[idx];
  vec3 mid = PALETTE_MID[idx];
  vec3 outer = PALETTE_OUTER[idx];
  float inv = 1.0 - radius;
  if (uMode == ${MODE_POOL}) {
    if (idx == ${LightKind.Aquarium}) {
      // Silky volumetric underwater diffusion with zero hot-spot dots.
      float soft = pow(inv, 1.5);
      vec3 col = mix(core, mid, smoothstep(0.0, 0.52, radius));
      col = mix(col, outer, smoothstep(0.45, 1.0, radius));
      float intensity = soft * 0.44 * uLightStrength * vTwinkle * vPoolScale;
      outColor = vec4(col * intensity, 1.0);
      return;
    }
    // Smooth multi-ring falloff: luminous inner core + warm mid bloom + wide feathered spill.
    float wide = pow(inv, 2.25);
    float inner = exp(-radius * radius * 6.8) * inv;
    vec3 col = mix(core, mid, smoothstep(0.0, 0.38, radius));
    col = mix(col, outer, smoothstep(0.32, 0.92, radius));
    float intensity = (wide * 0.48 + inner * 0.36) * uLightStrength * vTwinkle * vPoolScale;
    outColor = vec4(col * intensity, 1.0);
    return;
  }
  // Incandescent bulb/lantern halo with bright warm filament and silky outer aura.
  float aura = pow(inv, 2.2);
  float filament = exp(-radius * radius * 16.0) * inv;
  vec3 hot = mix(vec3(1.0, 0.97, 0.86), core, smoothstep(0.0, 0.32, radius));
  vec3 col = mix(hot, mid, smoothstep(0.24, 0.58, radius));
  col = mix(col, outer, smoothstep(0.52, 0.96, radius));
  float intensity = (aura * 0.78 + filament * 0.58) * uLightStrength * vTwinkle;
  outColor = vec4(col * intensity, 1.0);
}`;

/**
 * WebGL2 dusk/night pass: applies atmospheric multiply + soft screen glaze, then renders
 * multi-color soft-screen ground pools and incandescent halos with zero harsh clipping.
 */
export class WebGLNightPass {
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private buffer: WebGLBuffer | null = null;
  private uniforms: {
    viewport: WebGLUniformLocation | null;
    scale: WebGLUniformLocation | null;
    dpr: WebGLUniformLocation | null;
    mode: WebGLUniformLocation | null;
    tint: WebGLUniformLocation | null;
    tintTop: WebGLUniformLocation | null;
    lift: WebGLUniformLocation | null;
    lightStrength: WebGLUniformLocation | null;
  } | null = null;
  private capacity = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** Drops GL objects; the next draw recreates them (after a context restore). */
  reset(): void {
    this.program = null;
    this.vao = null;
    this.buffer = null;
    this.uniforms = null;
    this.capacity = 0;
  }

  private compile(kind: number, source: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(kind);
    if (!shader) throw new Error('Could not create night-pass shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw new Error(`Night-pass shader failed: ${gl.getShaderInfoLog(shader)}`);
    return shader;
  }

  private ensureProgram(): void {
    if (this.program) return;
    const gl = this.gl;
    const program = gl.createProgram();
    if (!program) throw new Error('Could not create night-pass program');
    gl.attachShader(program, this.compile(gl.VERTEX_SHADER, vertexSource));
    gl.attachShader(program, this.compile(gl.FRAGMENT_SHADER, fragmentSource));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(`Night-pass program failed: ${gl.getProgramInfoLog(program)}`);
    this.program = program;
    this.uniforms = {
      viewport: gl.getUniformLocation(program, 'uViewport'),
      scale: gl.getUniformLocation(program, 'uScale'),
      dpr: gl.getUniformLocation(program, 'uDpr'),
      mode: gl.getUniformLocation(program, 'uMode'),
      tint: gl.getUniformLocation(program, 'uTint'),
      tintTop: gl.getUniformLocation(program, 'uTintTop'),
      lift: gl.getUniformLocation(program, 'uLift'),
      lightStrength: gl.getUniformLocation(program, 'uLightStrength'),
    };
    this.vao = gl.createVertexArray();
    this.buffer = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    // The full-screen tint also uses this VAO and can draw before there are any lights.
    this.capacity = LIGHT_STRIDE;
    gl.bufferData(gl.ARRAY_BUFFER, this.capacity * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_DRAW);
    const strideBytes = LIGHT_STRIDE * Float32Array.BYTES_PER_ELEMENT;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, strideBytes, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, strideBytes, 4 * Float32Array.BYTES_PER_ELEMENT);
    gl.vertexAttribDivisor(1, 1);
  }

  /**
   * Draws into the currently bound framebuffer. `lights` hold viewport positions in CSS pixels;
   * `viewportWidth` and `viewportHeight` are the framebuffer size in device pixels and `zoom`
   * scales every light.
   */
  draw(
    atmosphere: Atmosphere,
    lights: ParkLightBuffer,
    count: number,
    zoom: number,
    dpr: number,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    const [r, g, b] = atmosphere.tint;
    const [rt, gt, bt] = atmosphere.tintTop ?? atmosphere.tint;
    const [lr, lg, lb] = atmosphere.lift ?? [0, 0, 0];
    const tinted = r < 255 || g < 255 || b < 255 || rt < 255 || gt < 255 || bt < 255;
    const lifted = lr > 0.01 || lg > 0.01 || lb > 0.01;
    if (!tinted && !lifted && count === 0) return;

    const gl = this.gl;
    this.ensureProgram();
    const uniforms = this.uniforms!;
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.uniform2f(uniforms.viewport, viewportWidth, viewportHeight);
    gl.uniform1f(uniforms.scale, zoom * dpr);
    gl.uniform1f(uniforms.dpr, dpr);
    gl.enable(gl.BLEND);

    if (tinted) {
      gl.blendFunc(gl.DST_COLOR, gl.ZERO);
      gl.uniform1i(uniforms.mode, MODE_TINT);
      gl.uniform3f(uniforms.tint, r / 255, g / 255, b / 255);
      gl.uniform3f(uniforms.tintTop, rt / 255, gt / 255, bt / 255);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (lifted) {
      gl.blendFuncSeparate(gl.ONE_MINUS_DST_COLOR, gl.ONE, gl.ZERO, gl.ONE);
      gl.uniform1i(uniforms.mode, MODE_LIFT);
      gl.uniform3f(uniforms.lift, lr / 255, lg / 255, lb / 255);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (count > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      const needed = count * LIGHT_STRIDE;
      if (needed > this.capacity) {
        this.capacity = Math.max(needed, lights.data.length);
        gl.bufferData(gl.ARRAY_BUFFER, this.capacity * 4, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, lights.data, 0, needed);
      // Soft screen blend prevents overlapping lamps/rides from clipping to flat white.
      gl.blendFuncSeparate(gl.ONE_MINUS_DST_COLOR, gl.ONE, gl.ZERO, gl.ONE);
      gl.uniform1f(uniforms.lightStrength, atmosphere.light);
      gl.uniform1i(uniforms.mode, MODE_POOL);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      gl.uniform1i(uniforms.mode, MODE_HEAD);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }
    gl.bindVertexArray(null);
  }
}
