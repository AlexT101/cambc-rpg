import { VERSION, type GlProgram, type Renderer } from 'pixi.js';
import captured from './programs.json';
import { liftProgram } from './lift';
import { graphicsBatchProgram } from './pixi-internals';
import { swayProgram } from './sway';

/**
 * Shader programs linked ahead of Pixi. On a first visit, Chrome on Windows (ANGLE over D3D11) took about half a
 * second of the load to link the islands' programs, Pixi waiting on each in turn as it first drew with it. Issued
 * here as soon as Pixi's WebGL2 context exists, from the sources `scripts/perf/programs.mjs` recorded Pixi linking at load,
 * they link side by side in the GPU process while the islands are painted. Once one has finished and been asked how it
 * went (`settle`), the GPU process keeps the result, and Pixi's own link of the same sources takes it from there.
 * Pixi links a program whose source isn't GLSL ES 3.0 twice, the second time with its attributes bound in order, so
 * that is linked too.
 *
 * Nothing waits: a link is asked about only once `KHR_parallel_shader_compile` says it has finished, and without that
 * extension nothing is issued. Only sources identical to Pixi's help, so the capture is keyed by Pixi's version. A
 * stale or mismatched capture costs only spare links off the main thread. Recapture after changing a shader or
 * upgrading Pixi.
 *
 * The batch programs (`batchPrograms`) aren't captured: their sources sample as many textures as the device batches
 * (often 16, 32 on most desktop NVIDIA and AMD cards, 8 on some phones), so one machine's capture misses on others.
 * Their sources are read here from the very programs Pixi will draw with, made for this renderer; only the attributes
 * Pixi binds to relink them, the same on every device, come from the capture.
 */
/**
 * Pixi's batch programs by name, as `programs.mjs` records them: the graphics pipe's (its adaptor makes it when the
 * context is made, before `prewarm`), the default batchers' (`sway.ts`) and the night rooms' lifted fighters'
 * (`lift.ts`, first drawn on entering a dark room, so linked after the programs the load draws with: `AFTER_LOAD`).
 * A batch program not here isn't linked ahead.
 */
const batchPrograms: Record<string, (renderer: Renderer) => GlProgram | null | undefined> = {
  graphics: graphicsBatchProgram,
  'batch-sway': swayProgram,
  'batch-night-lift': liftProgram,
};
const AFTER_LOAD = new Set(['batch-night-lift']);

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
  type Sources = { vs: string; fs: string; attributes?: string[] };
  // The load's batch programs first: the largest, and the first Pixi draws with; those drawn only later, last.
  const batch = (later: boolean) => ((captured as { batch?: { name: string; attributes?: string[] }[] }).batch ?? []).flatMap(({ name, attributes }): Sources[] => {
    if (AFTER_LOAD.has(name) !== later) return [];
    const program = batchPrograms[name]?.(renderer);
    return program?.vertex && program.fragment ? [{ vs: program.vertex, fs: program.fragment, attributes }] : [];
  });
  for (const { vs, fs, attributes } of [...batch(false), ...captured.programs as Sources[], ...batch(true)]) {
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
