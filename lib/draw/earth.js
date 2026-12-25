/**
 * The realistic Earth: NASA imagery wrapped on a sphere by one WebGL fragment
 * shader. It paints only the planet and its air, on a transparent canvas, for
 * createGlobe to put its paths and labels over.
 */

const IMAGES = { day: '/earth-day.webp', night: '/earth-night.webp' };

const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0, 1);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D day, night;
uniform vec2 centre;
uniform float radius;
uniform vec4 turn;
uniform vec3 sun;
uniform bool lit;
out vec4 colour;
const float PI = 3.14159265;
const vec3 AIR = vec3(0.32, 0.6, 1.0);

/** Undoes createGlobe's rotate(). */
vec3 toWorld(vec3 q) {
  float z = q.z * turn.z - q.y * turn.w;
  return vec3(q.x * turn.x + z * turn.y, q.y * turn.z + q.z * turn.w, z * turn.x - q.x * turn.y);
}

void main() {
  vec2 p = (gl_FragCoord.xy - centre) / radius;
  float r = length(p);
  vec3 q = r < 1.0 ? vec3(p, sqrt(1.0 - r * r)) : vec3(p / r, 0.0);
  vec3 world = toWorld(q);

  vec2 uv = vec2(atan(world.x, world.z) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(world.y, -1.0, 1.0)) / PI);
  // Longitude jumps from 1 to 0 at the date line; take the short way round so it leaves no seam.
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  dx.x -= round(dx.x);
  dy.x -= round(dy.x);
  vec3 ground = textureGrad(day, uv, dx, dy).rgb;
  ground = pow(ground, vec3(0.82)) * 1.12;
  bool water = ground.b > ground.r * 1.25;

  // Without day / night the light hangs over the viewer's shoulder instead of being the sun.
  vec3 light = lit ? sun : toWorld(normalize(vec3(-0.45, 0.55, 0.85)));
  float height = dot(world, light);
  float daylight = lit ? smoothstep(-0.12, 0.22, height) : 1.0;
  float shade = lit ? 0.45 + 0.65 * max(height, 0.0) : 0.38 + 0.72 * max(height, 0.0);

  vec3 surface = ground * shade;
  vec3 mirrored = reflect(-light, world);
  float glint = pow(max(dot(mirrored, toWorld(vec3(0, 0, 1))), 0.0), 28.0);
  if (water) surface += vec3(0.75, 0.85, 1.0) * glint * 0.2;
  float rim = pow(1.0 - q.z, 3.0);
  surface = mix(surface, AIR, rim * 0.6);

  if (lit) {
    // The night image tints ice and desert blue; city light is what is left once that is taken out.
    vec3 dark = textureGrad(night, uv, dx, dy).rgb;
    float cities = max(dark.r - 0.4 * dark.b - 0.06, 0.0) * 2.6;
    surface = mix(ground * vec3(0.05, 0.07, 0.13) + cities * vec3(1.0, 0.82, 0.55), surface, daylight);
  }

  float inside = clamp((1.0 - r) * radius + 0.5, 0.0, 1.0);
  float glow = exp(-max(r - 1.0, 0.0) * 34.0) * 0.55 * (lit ? 0.12 + 0.88 * daylight : 0.45 + 0.55 * shade);
  // Premultiplied: the glow adds light without hiding the stars behind it.
  colour = mix(vec4(AIR * glow, glow * 0.6), vec4(surface, 1.0), inside);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

async function loadImage(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
  return createImageBitmap(await res.blob(), { colorSpaceConversion: 'none' });
}

async function build() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false });
  if (!gl) throw new Error('WebGL 2 is not available');

  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Earth shader: ${gl.getProgramInfoLog(program)}`);
  }
  gl.useProgram(program);
  const at = Object.fromEntries(
    ['day', 'night', 'centre', 'radius', 'turn', 'sun', 'lit'].map(name => [name, gl.getUniformLocation(program, name)])
  );

  const images = await Promise.all([loadImage(IMAGES.day), loadImage(IMAGES.night)]);
  // Keeps the ground sharp where it curves away towards the edge.
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
  const largest = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  for (const [unit, image] of images.entries()) {
    if (image.width > largest) throw new Error(`Earth imagery is wider than this GPU allows (${largest})`);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    image.close();
  }
  gl.uniform1i(at.day, 0);
  gl.uniform1i(at.night, 1);

  return {
    canvas,
    lost: () => gl.isContextLost(),
    /**
     * Paints a `width` by `height` picture into the canvas's bottom left corner.
     *
     * @param {{k: number, R: number, X: number, Y: number}} view as measured by createGlobe
     * @param {number[]} turn cos and sin of the longitude, then of the latitude, faced
     * @param {number[]|null} sun direction of the sun, or null to light the whole face
     */
    paint(width, height, view, turn, sun) {
      // Resizing reallocates the canvas, too slow for every frame of a zoom, so it only ever grows.
      if (canvas.width < width) canvas.width = width;
      if (canvas.height < height) canvas.height = height;
      gl.viewport(0, 0, width, height);
      gl.uniform2f(at.centre, view.X * view.k, height - view.Y * view.k);
      gl.uniform1f(at.radius, view.R * view.k);
      gl.uniform4fv(at.turn, turn);
      gl.uniform1i(at.lit, sun ? 1 : 0);
      if (sun) gl.uniform3fv(at.sun, sun);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };
}

let shared = null;

/** One Earth serves every globe, so changing views neither reloads the imagery nor uses up GPU contexts. */
export function loadEarth() {
  shared ??= build().catch(err => {
    shared = null;
    throw err;
  });
  return shared.then(earth => {
    if (!earth.lost()) return earth;
    shared = null;
    return loadEarth();
  });
}
