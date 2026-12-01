import { VERSION, type Renderer } from 'pixi.js';
import captured from './programs.json';

/**
 * Shader programs linked ahead of Pixi. On a first visit, Chrome on Windows (ANGLE over D3D11) took about half a
 * second of the load to link the islands' programs, Pixi waiting on each in turn as it first drew with it. Issued
 * here as soon as Pixi's WebGL2 context exists, from the sources `scripts/programs.mjs` recorded Pixi linking at load,
 * they link side by side in the GPU process while the islands are painted. Once one has finished and been asked how it
 * went (`settle`), the GPU process keeps the result, and Pixi's own link of the same sources takes it from there.
 * Pixi links a program whose source isn't GLSL ES 3.0 twice, the second time with its attributes bound in order, so
 * that is linked too.
 *
 * Nothing waits: a link is asked about only once `KHR_parallel_shader_compile` says it has finished, and without that
 * extension nothing is issued. Only sources identical to Pixi's help, so the capture is keyed by Pixi's version (Pixi
 * builds them from its pieces at run time; the batch shader's texture count is the device's). A stale or mismatched
 * capture costs only spare links off the main thread. Recapture after changing a shader or upgrading Pixi.
 */
let warm: { gl: WebGL2RenderingContext; done: number; programs: { p: WebGLProgram; shaders: WebGLShader[]; settled: boolean }[] } | null = null;

export function prewarm(renderer: Renderer) {
  const gl = (renderer as { gl?: WebGL2RenderingContext }).gl;
  if (captured.pixi !== VERSION || typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext) || gl.isContextLost()) return;
  const ext = gl.getExtension('KHR_parallel_shader_compile');
  if (!ext) return;
  warm = { gl, done: ext.COMPLETION_STATUS_KHR, programs: [] };
  const shader = (type: number, source: string) => {
    const s = gl.createShader(type);
    if (s) { gl.shaderSource(s, source); gl.compileShader(s); }
    return s;
  };
  for (const { vs, fs, attributes } of captured.programs as { vs: string; fs: string; attributes?: string[] }[]) {
    const v = shader(gl.VERTEX_SHADER, vs), f = shader(gl.FRAGMENT_SHADER, fs);
    if (!v || !f) return;
    for (const bind of attributes ? [[], attributes] : [[]]) {
      const p = gl.createProgram();
      if (!p) return;
      gl.attachShader(p, v);
      gl.attachShader(p, f);
      bind.forEach((name, i) => gl.bindAttribLocation(p, i, name));
      gl.linkProgram(p);
      warm.programs.push({ p, shaders: [v, f], settled: false });
    }
  }
}

/**
 * Asks each prewarmed link that has finished how it went, so the GPU process keeps it; call before Pixi first draws
 * the islands. Those still linking are left alone, to be asked again next time. Once all are asked, they are freed.
 */
export function settle() {
  if (!warm) return;
  const { gl, done, programs } = warm;
  if (gl.isContextLost()) { warm = null; return; }
  let left = 0;
  for (const w of programs) {
    if (w.settled) continue;
    if (gl.getProgramParameter(w.p, done)) { gl.getProgramParameter(w.p, gl.LINK_STATUS); w.settled = true; }
    else left++;
  }
  if (left) return;
  const shaders = new Set<WebGLShader>();
  for (const w of programs) { gl.deleteProgram(w.p); for (const s of w.shaders) shaders.add(s); }
  for (const s of shaders) gl.deleteShader(s);
  warm = null;
}
