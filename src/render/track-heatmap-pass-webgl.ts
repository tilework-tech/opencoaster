import { project } from './projection';
import type { Camera, MapData } from './renderer';
import type { TrackHeatmap } from './track-heatmap';

const VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aColor;
uniform vec2 uViewport;
out vec4 vColor;
void main() {
  vec2 ndc = (aPos / uViewport) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  vColor = aColor;
}
`;

const FRAG_SRC = `#version 300 es
precision mediump float;
in vec4 vColor;
out vec4 outColor;
void main() {
  outColor = vColor;
}
`;

const FLOATS_PER_VERTEX = 6;
const VERTS_PER_QUAD = 6;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/**
 * Lightweight WebGL2 screen-space ribbon pass for the active coaster Track Speed / G-Force
 * heatmap. Draws a subtle dark casing followed by vivid per-segment color-coded quads along the
 * projected track centerline in a single draw call.
 */
export class WebGLTrackHeatmapPass {
  private readonly program: WebGLProgram | null;
  private readonly vao: WebGLVertexArrayObject | null;
  private readonly vbo: WebGLBuffer | null;
  private readonly uViewport: WebGLUniformLocation | null;
  private data = new Float32Array(256 * VERTS_PER_QUAD * FLOATS_PER_VERTEX);
  private readonly pA = new Float64Array(2);
  private readonly pB = new Float64Array(2);

  constructor(private readonly gl: WebGL2RenderingContext) {
    const vert = compile(gl, gl.VERTEX_SHADER, VERT_SRC);
    const frag = compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vert || !frag) {
      if (vert) gl.deleteShader(vert);
      if (frag) gl.deleteShader(frag);
      this.program = null;
      this.vao = null;
      this.vbo = null;
      this.uViewport = null;
      return;
    }
    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vert);
      gl.deleteShader(frag);
      this.program = null;
      this.vao = null;
      this.vbo = null;
      this.uViewport = null;
      return;
    }
    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.linkProgram(program);
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      this.program = null;
      this.vao = null;
      this.vbo = null;
      this.uViewport = null;
      return;
    }
    this.program = program;
    this.uViewport = gl.getUniformLocation(program, 'uViewport');
    this.vao = gl.createVertexArray();
    this.vbo = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    const stride = FLOATS_PER_VERTEX * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 8);
    gl.bindVertexArray(null);
  }

  draw(
    heatmap: TrackHeatmap,
    map: MapData,
    camera: Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    const { gl, program, vao, vbo, uViewport } = this;
    if (!program || !vao || !vbo || !uViewport || heatmap.segments.length === 0) return;

    const segCount = heatmap.segments.length;
    const needed = segCount * 2 * VERTS_PER_QUAD * FLOATS_PER_VERTEX;
    if (this.data.length < needed) {
      this.data = new Float32Array(Math.max(needed, this.data.length * 2));
    }

    const cx = viewportWidth / 2;
    const cy = viewportHeight / 2;
    const zoom = camera.zoom;
    const coreHalf = Math.max(2.4, Math.min(6.5, 3.2 * zoom));
    const casingHalf = coreHalf + Math.max(1.2, Math.min(2.6, 1.4 * zoom));
    const pad = casingHalf + 16;
    const zLift = 10;

    const buf = this.data;
    let offset = 0;

    const pushQuad = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      halfWidth: number,
      r: number,
      g: number,
      b: number,
      a: number,
    ): void => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 0.25) return;
      const nx = (-dy / len) * halfWidth;
      const ny = (dx / len) * halfWidth;
      const ex = (dx / len) * (halfWidth * 0.45);
      const ey = (dy / len) * (halfWidth * 0.45);
      const ax = x1 - ex;
      const ay = y1 - ey;
      const bx = x2 + ex;
      const by = y2 + ey;

      const v0x = ax + nx;
      const v0y = ay + ny;
      const v1x = ax - nx;
      const v1y = ay - ny;
      const v2x = bx + nx;
      const v2y = by + ny;
      const v3x = bx - nx;
      const v3y = by - ny;

      // Triangle 1: v0, v1, v2
      buf[offset++] = v0x;
      buf[offset++] = v0y;
      buf[offset++] = r;
      buf[offset++] = g;
      buf[offset++] = b;
      buf[offset++] = a;

      buf[offset++] = v1x;
      buf[offset++] = v1y;
      buf[offset++] = r;
      buf[offset++] = g;
      buf[offset++] = b;
      buf[offset++] = a;

      buf[offset++] = v2x;
      buf[offset++] = v2y;
      buf[offset++] = r;
      buf[offset++] = g;
      buf[offset++] = b;
      buf[offset++] = a;

      // Triangle 2: v2, v1, v3
      buf[offset++] = v2x;
      buf[offset++] = v2y;
      buf[offset++] = r;
      buf[offset++] = g;
      buf[offset++] = b;
      buf[offset++] = a;

      buf[offset++] = v1x;
      buf[offset++] = v1y;
      buf[offset++] = r;
      buf[offset++] = g;
      buf[offset++] = b;
      buf[offset++] = a;

      buf[offset++] = v3x;
      buf[offset++] = v3y;
      buf[offset++] = r;
      buf[offset++] = g;
      buf[offset++] = b;
      buf[offset++] = a;
    };

    // Pass 1: dark casing for crisp legibility against bright grass or snow
    for (let i = 0; i < segCount; i++) {
      const s = heatmap.segments[i]!;
      project(s.x1, s.y1, s.z1 + zLift, map.width, map.height, camera.rotation, this.pA);
      project(s.x2, s.y2, s.z2 + zLift, map.width, map.height, camera.rotation, this.pB);
      const sx1 = cx + (this.pA[0]! - camera.x) * zoom;
      const sy1 = cy + (this.pA[1]! - camera.y) * zoom;
      const sx2 = cx + (this.pB[0]! - camera.x) * zoom;
      const sy2 = cy + (this.pB[1]! - camera.y) * zoom;
      if (
        (sx1 < -pad && sx2 < -pad) ||
        (sx1 > viewportWidth + pad && sx2 > viewportWidth + pad) ||
        (sy1 < -pad && sy2 < -pad) ||
        (sy1 > viewportHeight + pad && sy2 > viewportHeight + pad)
      )
        continue;
      pushQuad(sx1, sy1, sx2, sy2, casingHalf, 0.05, 0.08, 0.14, 0.72);
    }

    // Pass 2: vivid color-coded telemetry core
    for (let i = 0; i < segCount; i++) {
      const s = heatmap.segments[i]!;
      project(s.x1, s.y1, s.z1 + zLift, map.width, map.height, camera.rotation, this.pA);
      project(s.x2, s.y2, s.z2 + zLift, map.width, map.height, camera.rotation, this.pB);
      const sx1 = cx + (this.pA[0]! - camera.x) * zoom;
      const sy1 = cy + (this.pA[1]! - camera.y) * zoom;
      const sx2 = cx + (this.pB[0]! - camera.x) * zoom;
      const sy2 = cy + (this.pB[1]! - camera.y) * zoom;
      if (
        (sx1 < -pad && sx2 < -pad) ||
        (sx1 > viewportWidth + pad && sx2 > viewportWidth + pad) ||
        (sy1 < -pad && sy2 < -pad) ||
        (sy1 > viewportHeight + pad && sy2 > viewportHeight + pad)
      )
        continue;
      const r = ((s.color >>> 16) & 0xff) / 255;
      const g = ((s.color >>> 8) & 0xff) / 255;
      const b = (s.color & 0xff) / 255;
      pushQuad(sx1, sy1, sx2, sy2, coreHalf, r, g, b, 0.94);
    }

    const vertexCount = offset / FLOATS_PER_VERTEX;
    if (vertexCount === 0) return;

    gl.useProgram(program);
    gl.uniform2f(uViewport, viewportWidth, viewportHeight);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, buf.subarray(0, offset), gl.STREAM_DRAW);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const { gl } = this;
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.vbo) gl.deleteBuffer(this.vbo);
    if (this.program) gl.deleteProgram(this.program);
  }
}
