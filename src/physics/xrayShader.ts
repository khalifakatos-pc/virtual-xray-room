import type { MachineParams } from '../types/lab';
import { computeDoseMetrics } from './dosimetry';
import { getLinearAttenuation, MATERIAL_IDS, MATERIAL_INDEX, NUM_MATERIALS } from './materials';
import { getBeamGeometry, getPhantomPrimitives } from './phantoms';
import {
  applyDisplayMapping,
  postProcessDetectorBuffer,
  renderRadiographCPU,
  type RadiographResult,
  type RenderOptions,
} from './raycastEngine';
import { generateSpectrum } from './spectrum';

const MAX_PRIMS = 128;
const MAX_HITS = 24;
const DEG_TO_RAD = Math.PI / 180;

interface CachedWebGL2 {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  primTex: WebGLTexture;
  muTex: WebGLTexture;
  bandTex: WebGLTexture;
  fb: WebGLFramebuffer;
  outTex: WebGLTexture;
  outSize: number;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

let cachedContext: CachedWebGL2 | null = null;
let webglDisabled = false;

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[4] = vec2[4](
  vec2(-1.0, -1.0),
  vec2( 1.0, -1.0),
  vec2(-1.0,  1.0),
  vec2( 1.0,  1.0)
);
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPrims;
uniform sampler2D uMu;
uniform sampler2D uBands;
uniform int uPrimCount;
uniform int uBandCount;

uniform vec3 uFocalSpot;
uniform vec2 uDetSize;
uniform vec3 uColU;
uniform vec3 uColV;
uniform vec3 uColD;
uniform vec2 uColSlope;
uniform float uRefSidSq;
uniform float uSeed;
uniform float uUseProcedural;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32 + uSeed * 0.013);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  return vnoise(p) * 0.55 + vnoise(p * 2.13 + vec2(7.1, 3.7)) * 0.30 + vnoise(p * 4.31 + vec2(-2.3, 9.1)) * 0.15;
}

bool hitEllipsoid(vec3 o, vec3 d, vec3 h, out float t0, out float t1) {
  vec3 so = o / h;
  vec3 sd = d / h;
  float a = dot(sd, sd);
  if (a <= 1e-6) return false;
  float b = dot(so, sd);
  float c = dot(so, so) - 1.0;
  float disc = b * b - a * c;
  if (disc <= 0.0) return false;
  float sq = sqrt(disc);
  t0 = (-b - sq) / a;
  t1 = (-b + sq) / a;
  return t1 > 0.0;
}

bool hitBox(vec3 o, vec3 d, vec3 h, out float t0, out float t1) {
  float tMin = -1e20;
  float tMax = 1e20;
  for (int i = 0; i < 3; i++) {
    float di = d[i];
    float oi = o[i];
    float hi = h[i];
    if (abs(di) < 1e-6) {
      if (abs(oi) > hi) return false;
    } else {
      float inv = 1.0 / di;
      float a = (-hi - oi) * inv;
      float b = (hi - oi) * inv;
      tMin = max(tMin, min(a, b));
      tMax = min(tMax, max(a, b));
      if (tMin > tMax) return false;
    }
  }
  t0 = tMin;
  t1 = tMax;
  return tMax > 0.0 && tMax > tMin;
}

bool hitCapsule(vec3 o, vec3 d, float r, float halfLen, out float t0, out float t1) {
  float enter = 1e20;
  float exitT = -1e20;
  float rSq = r * r;
  float a = d.x * d.x + d.z * d.z;
  if (a > 1e-6) {
    float b = o.x * d.x + o.z * d.z;
    float c = o.x * o.x + o.z * o.z - rSq;
    float disc = b * b - a * c;
    if (disc >= 0.0) {
      float sq = sqrt(disc);
      float ct0 = (-b - sq) / a;
      float ct1 = (-b + sq) / a;
      if (abs(d.y) < 1e-6) {
        if (abs(o.y) <= halfLen) {
          enter = min(enter, ct0);
          exitT = max(exitT, ct1);
        }
      } else {
        float tyA = (-halfLen - o.y) / d.y;
        float tyB = (halfLen - o.y) / d.y;
        float c0 = max(ct0, min(tyA, tyB));
        float c1 = min(ct1, max(tyA, tyB));
        if (c1 > c0) {
          enter = min(enter, c0);
          exitT = max(exitT, c1);
        }
      }
    }
  }
  float dSq = dot(d, d);
  for (int s = -1; s <= 1; s += 2) {
    vec3 os = o - vec3(0.0, float(s) * halfLen, 0.0);
    float b = dot(os, d);
    float c = dot(os, os) - rSq;
    float disc = b * b - dSq * c;
    if (disc >= 0.0) {
      float sq = sqrt(disc);
      enter = min(enter, (-b - sq) / dSq);
      exitT = max(exitT, (-b + sq) / dSq);
    }
  }
  if (exitT <= enter || exitT <= 0.0) return false;
  t0 = enter;
  t1 = exitT;
  return true;
}

bool hitShape(int shape, vec3 o, vec3 d, vec3 h, out float t0, out float t1) {
  if (shape == 0) return hitEllipsoid(o, d, h, t0, t1);
  if (shape == 1) return hitBox(o, d, h, t0, t1);
  return hitCapsule(o, d, h.x, h.y, t0, t1);
}

void main() {
  // Match CPU canvas convention: vUv.y = 0 at top row (+y superior), 1 at bottom row (-y inferior)
  float detX = -0.5 * uDetSize.x + vUv.x * uDetSize.x;
  float detY = 0.5 * uDetSize.y - vUv.y * uDetSize.y;
  vec3 target = vec3(detX, detY, 0.0);
  vec3 ray = target - uFocalSpot;
  float distSq = dot(ray, ray);
  float dist = sqrt(distSq);
  vec3 dir = ray / dist;

  float fwd = dot(dir, uColD);
  if (fwd <= 0.05) {
    fragColor = vec4(0.0, 0.0, 0.0, 0.0);
    return;
  }
  float slopeU = abs(dot(dir, uColU) / fwd);
  float slopeV = dot(dir, uColV) / fwd;
  if (slopeU > uColSlope.x || abs(slopeV) > uColSlope.y) {
    fragColor = vec4(0.0, 0.0, 0.0, 0.0);
    return;
  }

  float starts[${MAX_HITS}];
  float ends[${MAX_HITS}];
  float prios[${MAX_HITS}];
  int mats[${MAX_HITS}];
  float ev[${MAX_HITS * 2}];
  int count = 0;
  int evCount = 0;

  for (int i = 0; i < ${MAX_PRIMS}; i++) {
    if (i >= uPrimCount) break;
    vec4 row0 = texelFetch(uPrims, ivec2(i, 0), 0);
    vec4 row1 = texelFetch(uPrims, ivec2(i, 1), 0);
    vec4 row2 = texelFetch(uPrims, ivec2(i, 2), 0);
    vec4 row3 = texelFetch(uPrims, ivec2(i, 3), 0);
    vec4 row4 = texelFetch(uPrims, ivec2(i, 4), 0);

    vec3 pc = row0.xyz;
    int shape = int(row0.w + 0.5);
    vec3 h = row1.xyz;
    int matIdx = int(row1.w + 0.5);
    float prio = row2.w;
    float shell = row3.w;

    vec3 rel = uFocalSpot - pc;
    vec3 lo = vec3(dot(row2.xyz, rel), dot(row3.xyz, rel), dot(row4.xyz, rel));
    vec3 ld = vec3(dot(row2.xyz, dir), dot(row3.xyz, dir), dot(row4.xyz, dir));

    float t0, t1;
    if (!hitShape(shape, lo, ld, h, t0, t1)) continue;
    float out0 = max(0.0, t0);
    float out1 = min(dist, t1);
    if (out1 - out0 <= 1e-5) continue;

    if (shell > 1e-4) {
      vec3 ih = max(vec3(1e-4), h - vec3(shell));
      float it0, it1;
      if (hitShape(shape, lo, ld, ih, it0, it1)) {
        float in0 = max(out0, it0);
        float in1 = min(out1, it1);
        if (in1 - in0 > 1e-5) {
          if (in0 - out0 > 1e-5 && count < ${MAX_HITS}) {
            starts[count] = out0; ends[count] = in0; prios[count] = prio; mats[count] = matIdx;
            ev[evCount++] = out0; ev[evCount++] = in0;
            count++;
          }
          if (out1 - in1 > 1e-5 && count < ${MAX_HITS}) {
            starts[count] = in1; ends[count] = out1; prios[count] = prio; mats[count] = matIdx;
            ev[evCount++] = in1; ev[evCount++] = out1;
            count++;
          }
          continue;
        }
      }
    }
    if (count < ${MAX_HITS}) {
      starts[count] = out0; ends[count] = out1; prios[count] = prio; mats[count] = matIdx;
      ev[evCount++] = out0; ev[evCount++] = out1;
      count++;
    }
  }

  float lenArr[${NUM_MATERIALS}];
  for (int m = 0; m < ${NUM_MATERIALS}; m++) lenArr[m] = 0.0;

  if (count > 0) {
    for (int i = 1; i < ${MAX_HITS * 2}; i++) {
      if (i >= evCount) break;
      float key = ev[i];
      int j = i - 1;
      while (j >= 0 && ev[j] > key) {
        ev[j + 1] = ev[j];
        j--;
      }
      ev[j + 1] = key;
    }

    for (int e = 0; e < ${MAX_HITS * 2 - 1}; e++) {
      if (e >= evCount - 1) break;
      float a = ev[e];
      float b = ev[e + 1];
      float segLen = b - a;
      if (segLen <= 1e-5) continue;
      float mid = 0.5 * (a + b);
      float bestPrio = -1e9;
      int bestMat = -1;
      for (int k = 0; k < ${MAX_HITS}; k++) {
        if (k >= count) break;
        if (starts[k] <= mid && mid <= ends[k] && prios[k] >= bestPrio) {
          bestPrio = prios[k];
          bestMat = mats[k];
        }
      }
      if (bestMat >= 0) {
        for (int m = 0; m < ${NUM_MATERIALS}; m++) {
          if (m == bestMat) lenArr[m] += segLen;
        }
      }
    }
  }

  if (uUseProcedural > 0.5) {
    if (lenArr[1] > 0.6) {
      float vasc = fbm(vec2(detX * 0.42 + 12.0, detY * 0.42 - 8.0));
      float streak = sin(detY * 1.1 + detX * 0.55 + vasc * 4.5) * 0.5 + 0.5;
      lenArr[1] *= 0.94 + 0.14 * vasc + 0.06 * streak;
    }
    if (lenArr[4] > 0.25) {
      float trab = fbm(vec2(detX * 1.35 - 5.0, detY * 1.35 + 11.0));
      lenArr[4] *= 0.95 + 0.10 * trab;
    }
  }

  float primary = 0.0;
  for (int b = 0; b < 24; b++) {
    if (b >= uBandCount) break;
    float bw = texelFetch(uBands, ivec2(b, 0), 0).x;
    float sumMuL = 0.0;
    for (int m = 0; m < ${NUM_MATERIALS}; m++) {
      float lm = lenArr[m];
      if (lm > 1e-5) {
        sumMuL += texelFetch(uMu, ivec2(m, b), 0).x * lm;
      }
    }
    primary += bw * exp(-sumMuL);
  }

  float heel = 1.0 - 0.14 * clamp(slopeV / 0.16, -1.0, 1.0);
  float invSq = uRefSidSq / distSq;
  fragColor = vec4(primary * invSq * heel, lenArr[3], 1.0, 1.0);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function initWebGL2(): CachedWebGL2 | null {
  if (webglDisabled) return null;
  if (cachedContext) return cachedContext;
  if (typeof document === 'undefined') {
    webglDisabled = true;
    return null;
  }

  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      webglDisabled = true;
      return null;
    }

    const floatExt = gl.getExtension('EXT_color_buffer_float');
    if (!floatExt) {
      webglDisabled = true;
      return null;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      webglDisabled = true;
      return null;
    }

    const program = gl.createProgram();
    if (!program) {
      webglDisabled = true;
      return null;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      webglDisabled = true;
      return null;
    }

    const vao = gl.createVertexArray();
    const primTex = gl.createTexture();
    const muTex = gl.createTexture();
    const bandTex = gl.createTexture();
    const outTex = gl.createTexture();
    const fb = gl.createFramebuffer();
    if (!vao || !primTex || !muTex || !bandTex || !outTex || !fb) {
      webglDisabled = true;
      return null;
    }

    for (const tex of [primTex, muTex, bandTex, outTex]) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    const names = [
      'uPrims',
      'uMu',
      'uBands',
      'uPrimCount',
      'uBandCount',
      'uFocalSpot',
      'uDetSize',
      'uColU',
      'uColV',
      'uColD',
      'uColSlope',
      'uRefSidSq',
      'uSeed',
      'uUseProcedural',
    ];
    const uniforms: Record<string, WebGLUniformLocation | null> = {};
    for (const name of names) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }

    cachedContext = {
      gl,
      canvas,
      program,
      vao,
      primTex,
      muTex,
      bandTex,
      fb,
      outTex,
      outSize: 0,
      uniforms,
    };
    return cachedContext;
  } catch {
    webglDisabled = true;
    return null;
  }
}

function detectorEfficiency(energyKeV: number): number {
  return Math.min(0.98, 0.35 + 0.65 * Math.exp(-Math.pow(Math.max(0, energyKeV - 35) / 78, 1.45)));
}

function tryRenderWebGL2(
  params: MachineParams,
  options: RenderOptions
): RadiographResult | null {
  const ctx = initWebGL2();
  if (!ctx) return null;

  const { gl, program, vao, primTex, muTex, bandTex, fb, outTex, uniforms } = ctx;
  if (gl.isContextLost()) {
    cachedContext = null;
    webglDisabled = true;
    return null;
  }

  const phantom = getPhantomPrimitives(params.exam, params.projection, params.implantEnabled);
  if (phantom.primitives.length > MAX_PRIMS) return null;

  const size = Math.max(32, Math.min(1024, Math.round(options.resolution)));
  const seed = options.seed ?? 42;
  const useProcedural = options.useProceduralDetail ?? params.proceduralDetail;

  const spectrum = generateSpectrum(params.kvp, params.mas, params.addedFilterMm, 'high-frequency');
  const metrics = computeDoseMetrics(params, spectrum);
  const beam = getBeamGeometry(params);

  try {
    if (ctx.outSize !== size) {
      ctx.canvas.width = size;
      ctx.canvas.height = size;
      gl.bindTexture(gl.TEXTURE_2D, outTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, size, size, 0, gl.RGBA, gl.FLOAT, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, outTex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        webglDisabled = true;
        return null;
      }
      ctx.outSize = size;
    }

    // Pack primitives into RGBA32F texture (MAX_PRIMS x 5)
    const primData = new Float32Array(MAX_PRIMS * 5 * 4);
    const primCount = phantom.primitives.length;
    for (let i = 0; i < primCount; i++) {
      const p = phantom.primitives[i];
      const [rxDeg, ryDeg, rzDeg] = p.rotationDeg ?? [0, 0, 0];
      const ax = rxDeg * DEG_TO_RAD;
      const ay = ryDeg * DEG_TO_RAD;
      const az = rzDeg * DEG_TO_RAD;
      const cx = Math.cos(ax);
      const sx = Math.sin(ax);
      const cy = Math.cos(ay);
      const sy = Math.sin(ay);
      const cz = Math.cos(az);
      const sz = Math.sin(az);

      const m00 = cy * cz;
      const m01 = -cy * sz;
      const m02 = sy;
      const m10 = cx * sz + sx * sy * cz;
      const m11 = cx * cz - sx * sy * sz;
      const m12 = -sx * cy;
      const m20 = sx * sz - cx * sy * cz;
      const m21 = sx * cz + cx * sy * sz;
      const m22 = cx * cy;

      const shapeCode = p.shape === 'ellipsoid' ? 0 : p.shape === 'box' ? 1 : 2;
      const matIdx = MATERIAL_INDEX[p.material];
      const shell = p.shellThicknessCm ?? 0;

      const setTexel = (row: number, a: number, b: number, c: number, d: number): void => {
        const off = (row * MAX_PRIMS + i) * 4;
        primData[off] = a;
        primData[off + 1] = b;
        primData[off + 2] = c;
        primData[off + 3] = d;
      };

      setTexel(0, p.center[0], p.center[1], p.center[2], shapeCode);
      setTexel(1, p.halfExtents[0], p.halfExtents[1], p.halfExtents[2], matIdx);
      setTexel(2, m00, m10, m20, p.priority);
      setTexel(3, m01, m11, m21, shell);
      setTexel(4, m02, m12, m22, 0);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, primTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, MAX_PRIMS, 5, 0, gl.RGBA, gl.FLOAT, primData);

    // Pack muTable (NUM_MATERIALS x 24)
    const muData = new Float32Array(NUM_MATERIALS * 24 * 4);
    const bandData = new Float32Array(24 * 4);
    const numBands = Math.min(24, spectrum.bands.length);
    for (let b = 0; b < numBands; b++) {
      const e = spectrum.bands[b].energyKeV;
      bandData[b * 4] = spectrum.bands[b].fluence * e * detectorEfficiency(e);
      for (let m = 0; m < NUM_MATERIALS; m++) {
        muData[(b * NUM_MATERIALS + m) * 4] = getLinearAttenuation(MATERIAL_IDS[m], e);
      }
    }

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, muTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, NUM_MATERIALS, 24, 0, gl.RGBA, gl.FLOAT, muData);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, bandTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 24, 1, 0, gl.RGBA, gl.FLOAT, bandData);

    const cc = (Number.isFinite(params.angleCCDeg) ? params.angleCCDeg : 0) * DEG_TO_RAD;
    const ml = (Number.isFinite(params.angleMLDeg) ? params.angleMLDeg : 0) * DEG_TO_RAD;
    const cosCC = Math.cos(cc);
    const sinCC = Math.sin(cc);
    const cosML = Math.cos(ml);
    const sinML = Math.sin(ml);
    const sid = beam.focalSpot[2];

    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, size, size);
    gl.useProgram(program);
    gl.bindVertexArray(vao);

    gl.uniform1i(uniforms.uPrims, 0);
    gl.uniform1i(uniforms.uMu, 1);
    gl.uniform1i(uniforms.uBands, 2);
    gl.uniform1i(uniforms.uPrimCount, primCount);
    gl.uniform1i(uniforms.uBandCount, numBands);
    gl.uniform3f(uniforms.uFocalSpot, beam.focalSpot[0], beam.focalSpot[1], beam.focalSpot[2]);
    gl.uniform2f(uniforms.uDetSize, beam.detectorSizeCm[0], beam.detectorSizeCm[1]);
    gl.uniform3f(uniforms.uColU, cosML, 0, -sinML);
    gl.uniform3f(uniforms.uColV, sinML * sinCC, cosCC, cosML * sinCC);
    gl.uniform3f(uniforms.uColD, sinML * cosCC, -sinCC, -cosML * cosCC);
    gl.uniform2f(uniforms.uColSlope, beam.colHalfW / sid, beam.colHalfH / sid);
    gl.uniform1f(uniforms.uRefSidSq, phantom.referenceSidCm * phantom.referenceSidCm);
    gl.uniform1f(uniforms.uSeed, seed);
    gl.uniform1f(uniforms.uUseProcedural, useProcedural ? 1 : 0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const readBuf = new Float32Array(size * size * 4);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, readBuf);

    const total = size * size;
    const rawPrimary = new Float32Array(total);
    const insideCol = new Uint8Array(total);
    let softSum = 0;
    let validCount = 0;

    for (let i = 0; i < total; i++) {
      const pVal = readBuf[i * 4];
      const sVal = readBuf[i * 4 + 1];
      const mask = readBuf[i * 4 + 2] > 0.5 ? 1 : 0;
      if (!Number.isFinite(pVal) || !Number.isFinite(sVal)) {
        return null;
      }
      rawPrimary[i] = pVal;
      insideCol[i] = mask;
      if (mask === 1) {
        softSum += sVal;
        validCount++;
      }
    }

    const meanSoft = validCount > 0 ? softSum / validCount : phantom.referenceThicknessCm * 0.5;
    const rawDose = postProcessDetectorBuffer(
      rawPrimary,
      insideCol,
      size,
      size,
      params,
      metrics,
      seed,
      meanSoft
    );
    const { normalized, saturatedMask, starvedMask } = applyDisplayMapping(
      rawDose,
      insideCol,
      params,
      metrics
    );

    return {
      width: size,
      height: size,
      normalized,
      rawDose,
      saturatedMask,
      starvedMask,
      metrics,
      spectrum,
      backend: 'webgl2',
    };
  } catch {
    return null;
  }
}

/**
 * Primary radiograph synthesis entrypoint: uses cached WebGL2 float shader acceleration
 * when supported and transparently falls back to the pure TypeScript CPU reference engine.
 */
export function renderRadiograph(
  params: MachineParams,
  options: RenderOptions = { resolution: 256 }
): RadiographResult {
  const gpuResult = tryRenderWebGL2(params, options);
  if (gpuResult) return gpuResult;
  return renderRadiographCPU(params, options);
}
