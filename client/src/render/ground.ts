import { CONFIG } from '@night-slide/shared'
import { Mesh, PlaneGeometry, ShaderMaterial } from 'three'

const vertexShader = `
  varying vec2 ground;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    ground = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

// Distances in screen pixels keep the thin lines stable as the grid recedes.
const fragmentShader = `
  varying vec2 ground;
  uniform float spacing;
  uniform float density;
  uniform float strength;
  float noise(vec2 p) {
    vec3 v = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
    v += dot(v, v.yzx + 33.33);
    return fract((v.x + v.y) * v.z);
  }
  void main() {
    vec2 delta = ground - cameraPosition.xz;
    float dist = length(delta);
    vec2 ray = delta / dist;
    float sheen = pow(max(-ray.y, 0.0), 22.0);
    float haze = smoothstep(0.0, 1.0, exp(-12.0 / dist));
    float speckle = noise(gl_FragCoord.xy);
    float ripple = noise(floor(gl_FragCoord.xy * vec2(0.025, 0.75)));
    vec3 color = mix(vec3(0.027,0.023,0.078), vec3(0.183,0.064,0.26), haze);
    color += vec3(0.45,0.050,0.15) * sheen * (0.045 + haze) * (0.7 + 0.4 * ripple);
    color += vec3(0.42,0.095,0.22) * exp(-95.0 / dist);
    color += (speckle - 0.5) * 0.026;
    vec2 uv = ground / spacing;
    vec2 derivative = max(fwidth(uv), vec2(0.00001));
    vec2 pixel = abs(fract(uv + 0.5) - 0.5) / derivative / density;
    vec2 fade = 1.0 - smoothstep(vec2(0.12), vec2(0.5), derivative * density);
    vec2 line = (1.0 - smoothstep(vec2(0.12), vec2(1.05), pixel)) * fade;
    vec2 glow = exp(-pixel * 0.44) * fade;
    vec3 ink = mix(vec3(0.38,0.24,0.95), vec3(1.0,0.17,0.53), haze);
    float grid = max(line.x, line.y) + 0.21 * max(glow.x, glow.y);
    color += ink * grid * strength * (0.74 - 0.35 * haze);
    gl_FragColor = vec4(color, 1.0);
  }
`

export function createGround(height: number, pixelRatio: number) {
  const material = new ShaderMaterial({
    vertexShader, fragmentShader,
    uniforms: {
      spacing: { value: CONFIG.GRID_METRES },
      density: { value: pixelRatio },
      strength: { value: 1 },
    },
  })
  const mesh = new Mesh(new PlaneGeometry(4000, 4000), material)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = height
  return mesh
}
