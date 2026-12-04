import * as THREE from 'three';
import { ShaderId, ShaderParams, StageEffectsConfig } from '../types';
import { DEFAULT_PER_SHADER_PARAMS, sanitizeShaderId } from './ShaderLibrary';

export const DEFAULT_STAGE_EFFECTS: StageEffectsConfig = {
  useShader: false,
  neonOutline: false,
  bloom: false,
  animatedFire: false,
  outlineColor: '#22d3ee',
  outlineIntensity: 1.25,
  bloomStrength: 1.15,
  fireSpeed: 1.25,
  fireIntensity: 1.4,
  edgeThreshold: 22,
};

export function normalizeStageEffects(partial?: Partial<StageEffectsConfig> | null): StageEffectsConfig {
  return {
    useShader: Boolean(partial?.useShader ?? DEFAULT_STAGE_EFFECTS.useShader),
    neonOutline: Boolean(partial?.neonOutline ?? DEFAULT_STAGE_EFFECTS.neonOutline),
    bloom: Boolean(partial?.bloom ?? DEFAULT_STAGE_EFFECTS.bloom),
    animatedFire: Boolean(partial?.animatedFire ?? DEFAULT_STAGE_EFFECTS.animatedFire),
    outlineColor:
      typeof partial?.outlineColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(partial.outlineColor)
        ? partial.outlineColor
        : DEFAULT_STAGE_EFFECTS.outlineColor,
    outlineIntensity: THREE.MathUtils.clamp(
      Number(partial?.outlineIntensity ?? DEFAULT_STAGE_EFFECTS.outlineIntensity) || DEFAULT_STAGE_EFFECTS.outlineIntensity,
      0.2,
      2.5
    ),
    bloomStrength: THREE.MathUtils.clamp(
      Number(partial?.bloomStrength ?? DEFAULT_STAGE_EFFECTS.bloomStrength) || DEFAULT_STAGE_EFFECTS.bloomStrength,
      0.2,
      2.5
    ),
    fireSpeed: THREE.MathUtils.clamp(
      Number(partial?.fireSpeed ?? DEFAULT_STAGE_EFFECTS.fireSpeed) || DEFAULT_STAGE_EFFECTS.fireSpeed,
      0.2,
      3.0
    ),
    fireIntensity: THREE.MathUtils.clamp(
      Number(partial?.fireIntensity ?? DEFAULT_STAGE_EFFECTS.fireIntensity) || DEFAULT_STAGE_EFFECTS.fireIntensity,
      0.2,
      2.5
    ),
    edgeThreshold: THREE.MathUtils.clamp(
      Math.round(Number(partial?.edgeThreshold ?? DEFAULT_STAGE_EFFECTS.edgeThreshold) || DEFAULT_STAGE_EFFECTS.edgeThreshold),
      6,
      65
    ),
  };
}

interface StageShaderUniforms {
  uTime: { value: number };
  uSaturation: { value: number };
  uContrast: { value: number };
  uMetallic: { value: number };
  uGlossiness: { value: number };
  uRimIntensity: { value: number };
  uShadowDepth: { value: number };
  uSpecularIntensity: { value: number };
  uDlssSharpness: { value: number };
  uDlssClarity: { value: number };
  uDlssSkinGlow: { value: number };
  uLightDir: { value: THREE.Vector3 };
  uLightDirView: { value: THREE.Vector3 };
}

interface StageOutlineUniforms {
  uTime: { value: number };
  uColor: { value: THREE.Color };
  uNeonOn: { value: number };
  uBloomOn: { value: number };
  uFireOn: { value: number };
  uOutlineIntensity: { value: number };
  uBloomStrength: { value: number };
  uFireSpeed: { value: number };
  uFireIntensity: { value: number };
  uStageScale: { value: number };
}

interface StageMeshRecord {
  mesh: THREE.Mesh;
  wasArray: boolean;
  rawMaterials: THREE.Material[];
  shadedMaterials: THREE.MeshStandardMaterial[] | null;
  baseProps: { roughness: number; metalness: number }[];
  edgeLines: THREE.LineSegments | null;
  bloomShell: THREE.Mesh | null;
  fireShell: THREE.Mesh | null;
}

const GLSL_NOISE_HELPERS = /* glsl */ `
  float stgHash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float stgNoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(
        mix(stgHash(i + vec3(0.0, 0.0, 0.0)), stgHash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(stgHash(i + vec3(0.0, 1.0, 0.0)), stgHash(i + vec3(1.0, 1.0, 0.0)), f.x),
        f.y
      ),
      mix(
        mix(stgHash(i + vec3(0.0, 0.0, 1.0)), stgHash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(stgHash(i + vec3(0.0, 1.0, 1.0)), stgHash(i + vec3(1.0, 1.0, 1.0)), f.x),
        f.y
      ),
      f.z
    );
  }

  float stgFbm(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 3; i++) {
      v += a * stgNoise(p);
      p = p * 2.07 + vec3(1.7, -2.3, 0.9);
      a *= 0.48;
    }
    return v;
  }

  vec3 stgFirePalette(float t, vec3 neonCol, float tintMix) {
    float c = clamp(t, 0.0, 1.35);
    vec3 deep = vec3(0.65, 0.04, 0.0);
    vec3 mid = vec3(1.0, 0.32, 0.02);
    vec3 gold = vec3(1.0, 0.82, 0.18);
    vec3 core = vec3(1.0, 0.98, 0.86);
    vec3 warm = mix(deep, mid, smoothstep(0.0, 0.42, c));
    warm = mix(warm, gold, smoothstep(0.35, 0.78, c));
    warm = mix(warm, core, smoothstep(0.75, 1.18, c));

    // When Neon Light is ALSO enabled, blend a stylized neon-plasma flame palette
    vec3 tinted = mix(neonCol * 0.42, neonCol * 1.35, smoothstep(0.05, 0.62, c));
    tinted = mix(tinted, mix(neonCol, vec3(1.0, 0.99, 0.96), 0.78), smoothstep(0.62, 1.12, c));
    return mix(warm, tinted, tintMix * 0.72);
  }
`;

function createStageShaderMaterialFromSource(
  src: THREE.Material,
  uniforms: StageShaderUniforms,
  initialShaderId: ShaderId
): { mat: THREE.MeshStandardMaterial; baseRoughness: number; baseMetalness: number } {
  const anySrc = src as THREE.MeshStandardMaterial & THREE.MeshPhongMaterial & THREE.MeshBasicMaterial;
  const color = anySrc.color ? anySrc.color.clone() : new THREE.Color(0xffffff);
  const map = anySrc.map || null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
  }
  const baseRoughness = typeof anySrc.roughness === 'number' ? anySrc.roughness : 0.58;
  const baseMetalness = typeof anySrc.metalness === 'number' ? anySrc.metalness : 0.08;
  const alphaTest = typeof src.alphaTest === 'number' ? src.alphaTest : 0;

  const mat = new THREE.MeshStandardMaterial({
    color,
    map,
    normalMap: anySrc.normalMap || null,
    emissive: anySrc.emissive ? anySrc.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: anySrc.emissiveMap || null,
    emissiveIntensity: typeof anySrc.emissiveIntensity === 'number' ? anySrc.emissiveIntensity : 0.0,
    transparent: Boolean(src.transparent),
    opacity: typeof src.opacity === 'number' ? src.opacity : 1.0,
    alphaTest,
    side: src.side ?? THREE.FrontSide,
    roughness: baseRoughness,
    metalness: baseMetalness,
    vertexColors: Boolean(src.vertexColors),
    envMapIntensity: 0.0,
  });

  const safeId = sanitizeShaderId(initialShaderId, 'dlss5');
  mat.userData.shaderId = safeId;
  mat.userData.isStageShaderMat = true;
  mat.customProgramCacheKey = () => `mmd-stage-shader-v1-${mat.userData.shaderId || 'dlss5'}`;

  mat.onBeforeCompile = (shader) => {
    const activeMode: ShaderId = sanitizeShaderId(mat.userData.shaderId, 'dlss5');

    shader.uniforms.uSaturation = uniforms.uSaturation;
    shader.uniforms.uContrast = uniforms.uContrast;
    shader.uniforms.uMetallic = uniforms.uMetallic;
    shader.uniforms.uGlossiness = uniforms.uGlossiness;
    shader.uniforms.uRimIntensity = uniforms.uRimIntensity;
    shader.uniforms.uShadowDepth = uniforms.uShadowDepth;
    shader.uniforms.uSpecularIntensity = uniforms.uSpecularIntensity;
    shader.uniforms.uDlssSharpness = uniforms.uDlssSharpness;
    shader.uniforms.uDlssClarity = uniforms.uDlssClarity;
    shader.uniforms.uDlssSkinGlow = uniforms.uDlssSkinGlow;
    shader.uniforms.uLightDirView = uniforms.uLightDirView;

    shader.vertexShader =
      `
      varying vec3 vStgNormal;
      varying vec3 vStgViewDir;
      varying float vStgWorldNormalY;
    ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      #include <project_vertex>
      vec3 stgAimedN = normalize(objectNormal);
      vStgNormal = normalize(normalMatrix * stgAimedN);
      vStgViewDir = normalize(-mvPosition.xyz);
      vStgWorldNormalY = stgAimedN.y;
      `
    );

    shader.fragmentShader =
      `
      uniform float uSaturation;
      uniform float uContrast;
      uniform float uMetallic;
      uniform float uGlossiness;
      uniform float uRimIntensity;
      uniform float uShadowDepth;
      uniform float uSpecularIntensity;
      uniform float uDlssSharpness;
      uniform float uDlssClarity;
      uniform float uDlssSkinGlow;
      uniform vec3 uLightDirView;
      varying vec3 vStgNormal;
      varying vec3 vStgViewDir;
      varying float vStgWorldNormalY;

      float stgGGX(float NdotH, float rough) {
        float a = rough * rough;
        float a2 = a * a;
        float d = NdotH * NdotH * (a2 - 1.0) + 1.0;
        return a2 / max(0.0008, 3.14159265 * d * d);
      }
    ` + shader.fragmentShader;

    const modeBlock =
      activeMode === 'metallic'
        ? `
        // Stage Metallic Shader (GGX Chrome & Satin + Schlick Fresnel + IBL)
        float wrap = clamp((sNdotL + 0.30) / 1.30, 0.0, 1.0);
        float D = stgGGX(sNdotH, max(0.08, sRough * 0.74));
        float vh = 1.0 - sVdotH;
        float vh2 = vh * vh;
        float mBase = mix(0.05, 0.88, uMetallic);
        float F = mBase + (1.0 - mBase) * (vh2 * vh2 * vh);
        float spec = min(2.4, D * F * 0.32) * uSpecularIntensity * smoothstep(-0.18, 0.32, sNdotL);

        vec3 refl = reflect(-sV, sN);
        float horizon = smoothstep(-0.25, 0.82, refl.y);
        vec3 studioEnv = mix(vec3(0.14, 0.18, 0.28), vec3(1.06, 0.99, 0.92), horizon);
        vec3 metalTint = mix(vec3(1.0), sAlbedo * 1.15, uMetallic * 0.72);
        vec3 pbrMix = mix(sAlbedo * (0.20 + 0.88 * wrap), gl_FragColor.rgb, 0.42 + uMetallic * 0.40);
        vec3 rim = metalTint * sFresnel * (0.16 + uRimIntensity * 0.62);

        sCol = mix(pbrMix, pbrMix * studioEnv, 0.24 + uMetallic * 0.38) + metalTint * spec + rim;
      `
        : `
        // Stage DLSS5 Shader (Crisp architectural derivative sharpening + neural clarity & bounce fill)
        float lumaAl = dot(sAlbedo, vec3(0.2126, 0.7152, 0.0722));
        float alGrad = fwidth(lumaAl);
        float edgeSharp = clamp(alGrad * 4.2, 0.0, 0.24) * uDlssSharpness;
        vec3 sharpAlbedo = max(vec3(0.0), sAlbedo * (1.0 + edgeSharp * 0.88) + (sAlbedo - vec3(0.45 * alGrad)) * (0.20 * uDlssSharpness));

        float wrapDiff = clamp((sNdotL + 0.32) / 1.32, 0.0, 1.0);
        float clarityT = clamp(uDlssClarity * 0.65, 0.0, 1.0);
        float shadowCurve = mix(wrapDiff, wrapDiff * wrapDiff, clarityT * 0.42 * clamp(uShadowDepth, 0.4, 1.8));

        vec3 studioFill = mix(vec3(0.14, 0.16, 0.22), vec3(0.30, 0.32, 0.38), sHemiMix);
        float warmBounce = clamp(1.0 - abs(sNdotL), 0.0, 1.0) * uDlssSkinGlow * 0.12;
        vec3 bounceTint = vec3(0.95, 0.62, 0.42) * warmBounce;

        float specSharp = stgGGX(sNdotH, max(0.08, sRough * 0.65)) * 0.032;
        float dlssSpec = specSharp * uSpecularIntensity * smoothstep(-0.15, 0.32, sNdotL);
        vec3 dlssRim = vec3(0.74, 0.90, 1.0) * sFresnel * uRimIntensity * (0.34 + 0.22 * uDlssClarity);

        vec3 litDirect = mix(gl_FragColor.rgb, sharpAlbedo * (studioFill + vec3(1.02, 0.99, 0.96) * shadowCurve * 0.96 + bounceTint), 0.76);
        sCol = litDirect + vec3(1.0, 0.98, 0.96) * dlssSpec + dlssRim;
        float cl = mix(1.0, 1.16, clarityT);
        sCol = max(vec3(0.0), (sCol - 0.16) * cl + 0.16);
      `;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      #include <opaque_fragment>
      {
        vec3 sN = normalize(vStgNormal);
        vec3 sV = normalize(vStgViewDir);
        vec3 sL = normalize(uLightDirView);
        vec3 sH = normalize(sL + sV);

        float sNdotV = clamp(dot(sN, sV), 0.001, 1.0);
        float sNdotL = dot(sN, sL);
        float sNdotH = max(dot(sN, sH), 0.0);
        float sVdotH = clamp(dot(sV, sH), 0.0, 1.0);
        float sOneMinusNV = 1.0 - sNdotV;
        float sFresnel = sOneMinusNV * sOneMinusNV * sOneMinusNV;

        vec3 sAlbedo = diffuseColor.rgb;
        float sHemiMix = clamp(vStgWorldNormalY * 0.5 + 0.5, 0.0, 1.0);
        float sRough = clamp(0.70 - uGlossiness * 0.56, 0.08, 0.90);
        vec3 sCol = gl_FragColor.rgb;

        ${modeBlock}

        float sLuma = dot(sCol, vec3(0.2126, 0.7152, 0.0722));
        sCol = mix(vec3(sLuma), sCol, uSaturation);
        sCol = max(vec3(0.0), (sCol - 0.18) * uContrast + 0.18);
        gl_FragColor.rgb = sCol + totalEmissiveRadiance;
      }
      `
    );
  };

  return { mat, baseRoughness, baseMetalness };
}

function buildPlainRawMaterial(src: THREE.Material): THREE.Material {
  // If a PMX/PMD stage was created with createMMDShaderMaterial, extract a clean standard material
  // so turning Stage Shader OFF displays original un-stylized textures and lighting cleanly.
  if (src.userData && typeof src.userData.shaderId === 'string') {
    const std = src as THREE.MeshStandardMaterial;
    const clean = new THREE.MeshStandardMaterial({
      color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
      map: std.map || null,
      transparent: Boolean(std.transparent),
      opacity: typeof std.opacity === 'number' ? std.opacity : 1.0,
      alphaTest: typeof std.alphaTest === 'number' ? std.alphaTest : 0,
      side: std.side ?? THREE.FrontSide,
      roughness: 0.78,
      metalness: 0.04,
      envMapIntensity: 0.0,
    });
    clean.userData.ownsTextures = false;
    return clean;
  }
  return src;
}

export class StageEffectsController {
  private root: THREE.Object3D | null = null;
  private records: StageMeshRecord[] = [];
  private disposedSources: THREE.Material[] = [];
  private config: StageEffectsConfig = { ...DEFAULT_STAGE_EFFECTS };
  private builtEdgeThreshold = -1;
  private hasBuiltShells = false;
  private activeShaderId: ShaderId = 'dlss5';
  private activeShaderParams: ShaderParams = { ...DEFAULT_PER_SHADER_PARAMS.dlss5 };
  private activeEnvMap: THREE.Texture | null = null;

  private shaderUniforms: StageShaderUniforms;
  private outlineUniforms: StageOutlineUniforms;
  private edgeMat: THREE.ShaderMaterial;
  private bloomShellMat: THREE.ShaderMaterial;
  private fireShellMat: THREE.ShaderMaterial;

  constructor() {
    const azRad = (DEFAULT_PER_SHADER_PARAMS.dlss5.lightAzimuth * Math.PI) / 180;
    const lDir = new THREE.Vector3(Math.sin(azRad) * 0.72, 0.72, Math.cos(azRad) * 0.72).normalize();

    this.shaderUniforms = {
      uTime: { value: 0 },
      uSaturation: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.saturation },
      uContrast: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.contrast },
      uMetallic: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.metallic },
      uGlossiness: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.glossiness },
      uRimIntensity: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.rimIntensity },
      uShadowDepth: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.shadowDepth },
      uSpecularIntensity: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.specularIntensity },
      uDlssSharpness: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.dlssSharpness },
      uDlssClarity: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.dlssClarity },
      uDlssSkinGlow: { value: DEFAULT_PER_SHADER_PARAMS.dlss5.dlssSkinGlow },
      uLightDir: { value: lDir },
      uLightDirView: { value: lDir.clone() },
    };

    this.outlineUniforms = {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(DEFAULT_STAGE_EFFECTS.outlineColor) },
      uNeonOn: { value: 0 },
      uBloomOn: { value: 0 },
      uFireOn: { value: 0 },
      uOutlineIntensity: { value: DEFAULT_STAGE_EFFECTS.outlineIntensity },
      uBloomStrength: { value: DEFAULT_STAGE_EFFECTS.bloomStrength },
      uFireSpeed: { value: DEFAULT_STAGE_EFFECTS.fireSpeed },
      uFireIntensity: { value: DEFAULT_STAGE_EFFECTS.fireIntensity },
      uStageScale: { value: 1.0 },
    };

    // 1. Crisp Glowing Architectural Edge Lines (Neon + Animated Fire + Bloom radiance)
    this.edgeMat = new THREE.ShaderMaterial({
      uniforms: this.outlineUniforms as unknown as Record<string, THREE.IUniform>,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying float vViewDist;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vec4 mv = viewMatrix * wp;
          vViewDist = max(0.5, -mv.z);
          // Slight clip-space bias toward camera prevents z-fighting against coplanar stage faces
          vec4 clip = projectionMatrix * mv;
          clip.z -= 0.0012 * clip.w;
          gl_Position = clip;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uNeonOn;
        uniform float uBloomOn;
        uniform float uFireOn;
        uniform float uOutlineIntensity;
        uniform float uBloomStrength;
        uniform float uFireSpeed;
        uniform float uFireIntensity;
        varying vec3 vWorldPos;
        varying float vViewDist;
        ${GLSL_NOISE_HELPERS}

        void main() {
          vec3 col = vec3(0.0);
          float alpha = 0.0;
          float distFade = clamp(1.15 - vViewDist * 0.012, 0.35, 1.0);

          if (uNeonOn > 0.5) {
            float scan = 0.84 + 0.16 * sin(vWorldPos.y * 3.8 - uTime * 3.2 + (vWorldPos.x + vWorldPos.z) * 1.4);
            float pulse = 0.90 + 0.10 * sin(uTime * 2.4);
            float boost = (1.0 + uBloomOn * uBloomStrength * 0.65) * uOutlineIntensity;
            vec3 hotCore = mix(uColor, vec3(1.0, 0.99, 1.0), clamp(0.28 + uBloomOn * 0.24, 0.0, 0.65));
            col += hotCore * scan * pulse * boost * 1.15;
            alpha = max(alpha, clamp(0.72 * uOutlineIntensity, 0.25, 1.0));
          }

          if (uFireOn > 0.5) {
            float t = uTime * uFireSpeed;
            vec3 fp = vWorldPos * vec3(2.4, 1.8, 2.4) + vec3(sin(t * 1.3) * 0.35, -t * 2.9, cos(t * 1.1) * 0.35);
            float n1 = stgFbm(fp);
            float n2 = stgNoise(vWorldPos * 6.5 + vec3(0.0, -t * 5.6, 0.0));
            float flicker = clamp(n1 * 0.78 + n2 * 0.42, 0.0, 1.3);
            float ember = smoothstep(0.68, 0.96, n2) * 0.65;
            vec3 fireCol = stgFirePalette(flicker * 1.05 + ember, uColor, uNeonOn);
            float fireBoost = uFireIntensity * (1.0 + uBloomOn * uBloomStrength * 0.55);
            col += fireCol * (0.45 + flicker * 1.15 + ember) * fireBoost;
            alpha = max(alpha, clamp((0.45 + flicker * 0.55) * uFireIntensity, 0.2, 1.0));
          }

          if (uNeonOn < 0.5 && uFireOn < 0.5 && uBloomOn > 0.5) {
            float softPulse = 0.85 + 0.15 * sin(uTime * 1.8 + vWorldPos.y * 1.6);
            col += mix(uColor, vec3(1.0), 0.35) * uBloomStrength * 0.52 * softPulse;
            alpha = clamp(0.45 * uBloomStrength, 0.15, 0.85);
          }

          if (alpha <= 0.005) discard;
          gl_FragColor = vec4(col * distFade, alpha * distFade);
        }
      `,
    });

    // 2. Soft Luminous Fresnel Bloom Halo Shell (Additive glow wrapping stage silhouettes & edges)
    this.bloomShellMat = new THREE.ShaderMaterial({
      uniforms: this.outlineUniforms as unknown as Record<string, THREE.IUniform>,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
      vertexShader: /* glsl */ `
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vec4 mv = viewMatrix * wp;
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uNeonOn;
        uniform float uBloomOn;
        uniform float uFireOn;
        uniform float uOutlineIntensity;
        uniform float uBloomStrength;
        uniform float uFireSpeed;
        uniform float uFireIntensity;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying vec3 vWorldPos;
        ${GLSL_NOISE_HELPERS}

        void main() {
          float ndv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
          float rimTight = pow(1.0 - clamp(ndv, 0.0, 1.0), 3.6);
          float rimWide = pow(1.0 - clamp(ndv, 0.0, 1.0), 1.85);
          if (rimWide < 0.02) discard;

          vec3 glow = vec3(0.0);
          float bloomGain = uBloomOn > 0.5 ? uBloomStrength : 0.35;

          if (uNeonOn > 0.5 || (uBloomOn > 0.5 && uFireOn < 0.5)) {
            float wave = 0.86 + 0.14 * sin(vWorldPos.y * 2.5 - uTime * 2.4 + vWorldPos.x * 0.8);
            vec3 cNeon = mix(uColor, vec3(1.0), rimTight * 0.42);
            float haloFactor = uBloomOn > 0.5 ? (rimTight * 0.72 + rimWide * 0.28) : (rimTight * 0.42);
            glow += cNeon * haloFactor * bloomGain * uOutlineIntensity * wave * 0.72;
          }

          if (uFireOn > 0.5) {
            float t = uTime * uFireSpeed;
            float n = stgFbm(vWorldPos * vec3(2.2, 1.6, 2.2) + vec3(0.0, -t * 2.8, t * 0.35));
            float flameMask = smoothstep(0.24, 0.82, n + rimTight * 0.42);
            vec3 fCol = stgFirePalette(n * 1.15 + rimTight * 0.35, uColor, uNeonOn);
            float haloFactor = rimTight * 0.88 + rimWide * (uBloomOn > 0.5 ? 0.34 : 0.14);
            glow += fCol * flameMask * haloFactor * uFireIntensity * (0.65 + uBloomOn * uBloomStrength * 0.45);
          }

          float strength = max(glow.r, max(glow.g, glow.b));
          if (strength < 0.006) discard;
          gl_FragColor = vec4(glow, clamp(strength, 0.0, 0.92));
        }
      `,
    });

    // 3. Inverted BackSide Animated Flame & Outer Bloom Aura Shell (licking upward tongues of fire around outlines!)
    this.fireShellMat = new THREE.ShaderMaterial({
      uniforms: this.outlineUniforms as unknown as Record<string, THREE.IUniform>,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uBloomOn;
        uniform float uFireOn;
        uniform float uBloomStrength;
        uniform float uFireSpeed;
        uniform float uFireIntensity;
        uniform float uStageScale;
        varying vec3 vWorldPos;
        varying float vFlameLick;
        varying vec3 vNormalView;
        varying vec3 vViewDir;

        float vHash(vec3 p) {
          p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
          p *= 13.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        void main() {
          vec4 wpBase = modelMatrix * vec4(position, 1.0);
          float invScale = 1.0 / max(0.15, uStageScale);
          float t = uTime * uFireSpeed;

          // Keep shell thickness visually consistent regardless of stage scale
          float bloomPush = uBloomOn * (0.010 + uBloomStrength * 0.010);
          float lick = 0.0;
          if (uFireOn > 0.5) {
            float w1 = sin(wpBase.x * 5.2 + wpBase.z * 4.7 - t * 6.4);
            float w2 = cos(wpBase.y * 4.4 - t * 8.1 + wpBase.x * 3.1);
            float jitter = vHash(floor(wpBase.xyz * 4.0));
            lick = (0.5 + 0.5 * (w1 * 0.55 + w2 * 0.45)) * (0.65 + 0.35 * jitter);
          }
          float firePush = uFireOn * (0.008 + lick * 0.024 * clamp(uFireIntensity, 0.3, 2.2));
          float extrude = (bloomPush + firePush) * invScale;

          vec3 n = length(normal) > 0.0001 ? normalize(normal) : vec3(0.0, 1.0, 0.0);
          vec3 displaced = position + n * extrude;
          vec4 wp = modelMatrix * vec4(displaced, 1.0);
          // Flames curl slightly upward in world +Y
          wp.y += uFireOn * lick * 0.022 * clamp(uFireIntensity, 0.3, 2.0);
          vWorldPos = wp.xyz;
          vFlameLick = lick;

          vec4 mv = viewMatrix * wp;
          vNormalView = normalize(normalMatrix * n);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uNeonOn;
        uniform float uBloomOn;
        uniform float uFireOn;
        uniform float uOutlineIntensity;
        uniform float uBloomStrength;
        uniform float uFireSpeed;
        uniform float uFireIntensity;
        varying vec3 vWorldPos;
        varying float vFlameLick;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        ${GLSL_NOISE_HELPERS}

        void main() {
          float ndv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
          float edgeMask = pow(1.0 - clamp(ndv, 0.0, 1.0), 1.35);
          vec3 col = vec3(0.0);

          if (uFireOn > 0.5) {
            float t = uTime * uFireSpeed;
            vec3 p = vWorldPos * vec3(3.1, 2.2, 3.1) + vec3(sin(t * 1.5 + vWorldPos.y * 2.0) * 0.3, -t * 3.8, cos(t * 1.2) * 0.3);
            float f = stgFbm(p);
            float sparks = smoothstep(0.76, 0.96, stgNoise(vWorldPos * 10.5 + vec3(0.0, -t * 7.2, 0.0)));
            float flameAlpha = smoothstep(0.26, 0.80, f + vFlameLick * 0.30);
            vec3 fCol = stgFirePalette(f * 1.1 + vFlameLick * 0.25 + sparks * 0.5, uColor, uNeonOn);
            col += fCol * (flameAlpha * 0.85 + sparks * 0.9) * (0.45 + 0.55 * edgeMask) * uFireIntensity * (0.85 + uBloomOn * uBloomStrength * 0.45);
          }

          if (uBloomOn > 0.5 && uFireOn < 0.5) {
            float pulse = 0.88 + 0.12 * sin(uTime * 2.2 + vWorldPos.y * 2.0);
            vec3 bCol = mix(uColor, vec3(1.0), 0.22);
            col += bCol * edgeMask * uBloomStrength * (0.42 + uNeonOn * uOutlineIntensity * 0.32) * pulse;
          } else if (uBloomOn > 0.5 && uNeonOn > 0.5) {
            col += uColor * edgeMask * uBloomStrength * uOutlineIntensity * 0.28;
          }

          float maxC = max(col.r, max(col.g, col.b));
          if (maxC < 0.01) discard;
          gl_FragColor = vec4(col, clamp(maxC, 0.0, 0.95));
        }
      `,
    });
  }

  attach(
    root: THREE.Object3D,
    shaderId: ShaderId,
    shaderParams: ShaderParams,
    envMap: THREE.Texture | null,
    initialEffects?: Partial<StageEffectsConfig>
  ): StageEffectsConfig {
    this.detach(false);
    this.root = root;
    this.activeShaderId = sanitizeShaderId(shaderId, 'dlss5');
    this.activeShaderParams = { ...shaderParams };
    this.activeEnvMap = envMap;
    this.config = normalizeStageEffects(initialEffects);
    this.builtEdgeThreshold = -1;
    this.hasBuiltShells = false;

    const meshes: THREE.Mesh[] = [];
    root.traverse((child) => {
      if ((child as THREE.Mesh).isMesh && !child.userData?.isStageFx) {
        meshes.push(child as THREE.Mesh);
      }
    });

    for (const mesh of meshes) {
      if (mesh.geometry && !mesh.geometry.attributes?.normal && mesh.geometry.attributes?.position) {
        mesh.geometry.computeVertexNormals();
      }
      const wasArray = Array.isArray(mesh.material);
      const srcMats = wasArray ? (mesh.material as THREE.Material[]) : [mesh.material as THREE.Material];
      const rawMaterials: THREE.Material[] = [];
      for (const sm of srcMats) {
        if (!sm) continue;
        const plain = buildPlainRawMaterial(sm);
        if (plain !== sm) {
          this.disposedSources.push(sm);
        }
        rawMaterials.push(plain);
      }
      mesh.material = wasArray ? rawMaterials : rawMaterials[0];
      this.records.push({
        mesh,
        wasArray,
        rawMaterials,
        shadedMaterials: null,
        baseProps: [],
        edgeLines: null,
        bloomShell: null,
        fireShell: null,
      });
    }

    this.syncShaderUniforms();
    this.applyEffects(this.config);
    return { ...this.config };
  }

  setShader(shaderId: ShaderId, params: ShaderParams, envMap: THREE.Texture | null) {
    this.activeShaderId = sanitizeShaderId(shaderId, 'dlss5');
    this.activeShaderParams = { ...params };
    this.activeEnvMap = envMap;
    this.syncShaderUniforms();

    if (this.config.useShader) {
      this.ensureShadedMaterials();
      this.updateShadedMaterialsState();
    }
  }

  applyEffects(next: Partial<StageEffectsConfig>): StageEffectsConfig {
    const merged = normalizeStageEffects({ ...this.config, ...next });
    const shaderToggled = merged.useShader !== this.config.useShader;
    const thresholdChanged = merged.edgeThreshold !== this.builtEdgeThreshold;
    this.config = merged;

    // 1. Apply or remove Stage Studio Shader
    if (merged.useShader) {
      this.ensureShadedMaterials();
      this.updateShadedMaterialsState();
      for (const rec of this.records) {
        if (!rec.shadedMaterials) continue;
        rec.mesh.material = rec.wasArray ? rec.shadedMaterials : rec.shadedMaterials[0];
      }
    } else if (shaderToggled || this.records.length > 0) {
      for (const rec of this.records) {
        rec.mesh.material = rec.wasArray ? rec.rawMaterials : rec.rawMaterials[0];
      }
    }

    // 2. Sync outline uniforms
    this.outlineUniforms.uColor.value.set(merged.outlineColor);
    this.outlineUniforms.uNeonOn.value = merged.neonOutline ? 1.0 : 0.0;
    this.outlineUniforms.uBloomOn.value = merged.bloom ? 1.0 : 0.0;
    this.outlineUniforms.uFireOn.value = merged.animatedFire ? 1.0 : 0.0;
    this.outlineUniforms.uOutlineIntensity.value = merged.outlineIntensity;
    this.outlineUniforms.uBloomStrength.value = merged.bloomStrength;
    this.outlineUniforms.uFireSpeed.value = merged.fireSpeed;
    this.outlineUniforms.uFireIntensity.value = merged.fireIntensity;

    const wantsEdges = merged.neonOutline || merged.animatedFire || merged.bloom;
    const wantsBloomShell = merged.bloom || merged.neonOutline || merged.animatedFire;
    const wantsFireOuterShell = merged.animatedFire || merged.bloom;

    if (wantsEdges && (this.builtEdgeThreshold < 0 || thresholdChanged)) {
      this.rebuildEdges(merged.edgeThreshold);
    }
    if ((wantsBloomShell || wantsFireOuterShell) && !this.hasBuiltShells) {
      this.buildGlowShells();
    }

    for (const rec of this.records) {
      if (rec.edgeLines) rec.edgeLines.visible = wantsEdges;
      if (rec.bloomShell) rec.bloomShell.visible = wantsBloomShell;
      if (rec.fireShell) rec.fireShell.visible = wantsFireOuterShell;
    }

    return { ...this.config };
  }

  setStageScale(scale: number) {
    this.outlineUniforms.uStageScale.value = Math.max(0.05, scale);
  }

  updateFrame(timeSec: number, cameraMatrixWorldInverse: THREE.Matrix4) {
    if (!this.root || !this.root.visible) return;
    if (this.config.useShader) {
      this.shaderUniforms.uTime.value = timeSec;
      this.shaderUniforms.uLightDirView.value
        .copy(this.shaderUniforms.uLightDir.value)
        .transformDirection(cameraMatrixWorldInverse);
    }
    if (this.config.neonOutline || this.config.bloom || this.config.animatedFire) {
      this.outlineUniforms.uTime.value = timeSec;
    }
  }

  getConfig(): StageEffectsConfig {
    return { ...this.config };
  }

  private syncShaderUniforms() {
    const p = this.activeShaderParams;
    const azRad = ((p.lightAzimuth ?? 32) * Math.PI) / 180;
    this.shaderUniforms.uLightDir.value
      .set(Math.sin(azRad) * 0.72, 0.72, Math.cos(azRad) * 0.72)
      .normalize();
    this.shaderUniforms.uSaturation.value = p.saturation;
    this.shaderUniforms.uContrast.value = p.contrast;
    this.shaderUniforms.uMetallic.value = p.metallic;
    this.shaderUniforms.uGlossiness.value = p.glossiness;
    this.shaderUniforms.uRimIntensity.value = p.rimIntensity;
    this.shaderUniforms.uShadowDepth.value = p.shadowDepth;
    this.shaderUniforms.uSpecularIntensity.value = p.specularIntensity;
    this.shaderUniforms.uDlssSharpness.value = p.dlssSharpness;
    this.shaderUniforms.uDlssClarity.value = p.dlssClarity;
    this.shaderUniforms.uDlssSkinGlow.value = p.dlssSkinGlow;
  }

  private ensureShadedMaterials() {
    for (const rec of this.records) {
      if (rec.shadedMaterials) continue;
      const shaded: THREE.MeshStandardMaterial[] = [];
      const props: { roughness: number; metalness: number }[] = [];
      for (const raw of rec.rawMaterials) {
        const built = createStageShaderMaterialFromSource(raw, this.shaderUniforms, this.activeShaderId);
        shaded.push(built.mat);
        props.push({ roughness: built.baseRoughness, metalness: built.baseMetalness });
      }
      rec.shadedMaterials = shaded;
      rec.baseProps = props;
    }
  }

  private updateShadedMaterialsState() {
    const safeId = this.activeShaderId;
    const p = this.activeShaderParams;
    const useIBL = safeId === 'metallic';

    for (const rec of this.records) {
      if (!rec.shadedMaterials) continue;
      for (let i = 0; i < rec.shadedMaterials.length; i++) {
        const std = rec.shadedMaterials[i];
        const base = rec.baseProps[i] ?? { roughness: 0.58, metalness: 0.08 };
        const targetEnv = useIBL ? this.activeEnvMap : null;
        if (std.userData.shaderId !== safeId || std.envMap !== targetEnv) {
          std.userData.shaderId = safeId;
          std.envMap = targetEnv;
          std.needsUpdate = true;
        }
        if (useIBL) {
          std.metalness = Math.max(base.metalness, p.metallic);
          std.roughness = Math.max(0.08, 0.52 - p.glossiness * 0.40);
          std.envMapIntensity = 0.25 + p.metallic * 0.75;
        } else {
          std.metalness = base.metalness * 0.25;
          std.roughness = Math.max(0.18, 0.68 - p.glossiness * 0.36);
          std.envMapIntensity = 0.0;
        }
      }
    }
  }

  private rebuildEdges(thresholdDeg: number) {
    this.builtEdgeThreshold = thresholdDeg;
    for (const rec of this.records) {
      if (rec.edgeLines) {
        rec.mesh.remove(rec.edgeLines);
        rec.edgeLines.geometry.dispose();
        rec.edgeLines = null;
      }
      const geo = rec.mesh.geometry;
      if (!geo || !geo.attributes?.position || geo.attributes.position.count < 3) continue;
      try {
        const edgeGeo = new THREE.EdgesGeometry(geo, thresholdDeg);
        if (edgeGeo.attributes.position && edgeGeo.attributes.position.count > 0) {
          const lines = new THREE.LineSegments(edgeGeo, this.edgeMat);
          lines.userData.isStageFx = true;
          lines.frustumCulled = rec.mesh.frustumCulled;
          lines.renderOrder = 2;
          rec.mesh.add(lines);
          rec.edgeLines = lines;
        } else {
          edgeGeo.dispose();
        }
      } catch {
        // Skip malformed non-indexed sub-meshes gracefully
      }
    }
  }

  private buildGlowShells() {
    this.hasBuiltShells = true;
    for (const rec of this.records) {
      const geo = rec.mesh.geometry;
      if (!geo || !geo.attributes?.position || geo.attributes.position.count < 3) continue;
      if (!geo.attributes.normal) {
        geo.computeVertexNormals();
      }
      const bloomMesh = new THREE.Mesh(geo, this.bloomShellMat);
      bloomMesh.userData.isStageFx = true;
      bloomMesh.castShadow = false;
      bloomMesh.receiveShadow = false;
      bloomMesh.renderOrder = 3;
      rec.mesh.add(bloomMesh);
      rec.bloomShell = bloomMesh;

      const fireMesh = new THREE.Mesh(geo, this.fireShellMat);
      fireMesh.userData.isStageFx = true;
      fireMesh.castShadow = false;
      fireMesh.receiveShadow = false;
      fireMesh.renderOrder = 4;
      rec.mesh.add(fireMesh);
      rec.fireShell = fireMesh;
    }
  }

  detach(disposeMeshResources = true) {
    for (const rec of this.records) {
      if (rec.edgeLines) {
        rec.mesh.remove(rec.edgeLines);
        rec.edgeLines.geometry.dispose();
        rec.edgeLines = null;
      }
      if (rec.bloomShell) {
        rec.mesh.remove(rec.bloomShell);
        rec.bloomShell = null;
      }
      if (rec.fireShell) {
        rec.mesh.remove(rec.fireShell);
        rec.fireShell = null;
      }
      if (rec.shadedMaterials) {
        for (const sm of rec.shadedMaterials) {
          sm.dispose();
        }
        rec.shadedMaterials = null;
      }
      if (disposeMeshResources) {
        for (const rm of rec.rawMaterials) {
          rm.dispose();
        }
      }
    }
    for (const old of this.disposedSources) {
      old.dispose();
    }
    this.disposedSources = [];
    this.records = [];
    this.root = null;
    this.builtEdgeThreshold = -1;
    this.hasBuiltShells = false;
  }

  dispose() {
    this.detach(true);
    this.edgeMat.dispose();
    this.bloomShellMat.dispose();
    this.fireShellMat.dispose();
  }
}
