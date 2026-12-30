import * as THREE from 'three';
import {
  LOCH_CENTER,
  LOCH_WATER_Y,
  SEA_CENTER,
  SEA_WATER_Y,
  type RouteData,
} from './routeData';
import type { WorldTextures } from './textures';
import type { QualityPreset } from '../config/quality';
import { sampleTerrainHeight } from './terrainMath';
import { smoothstep } from './noise';

export const CHUNK_SIZE = 512;

interface TerrainChunk {
  cx: number;
  cz: number;
  lod: 0 | 1 | 2;
  mesh: THREE.Mesh;
}

export interface TerrainSystem {
  group: THREE.Group;
  update(focusPos: THREE.Vector3, dt: number, quality: QualityPreset): void;
  setFog(color: THREE.Color, density: number): void;
  setHeightFog(baseY: number, falloff: number, density: number, color: THREE.Color): void;
  setShadow(shadowMap: THREE.Texture | null, shadowMatrix: THREE.Matrix4, enabled: boolean, texelSize: number): void;
  setAtmosphere(
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    hemiSky: THREE.Color,
    hemiGround: THREE.Color,
    waterDeep: THREE.Color,
    waterSky: THREE.Color,
    waterSun: THREE.Color,
    grassTint: THREE.Color,
    peatTint: THREE.Color,
    snowCover: number,
    sunIntensity?: number,
    hemiIntensity?: number
  ): void;
  dispose(): void;
}

function createTerrainBiomeMaterial(
  route: RouteData,
  textures: WorldTextures,
  sunDir: THREE.Vector3
): THREE.ShaderMaterial {
  const lowerSp = route.sampleAtS(route.tunnel.lowerPortalS);
  const upperSp = route.sampleAtS(route.tunnel.upperPortalS);
  return new THREE.ShaderMaterial({
    uniforms: {
      uGrass: { value: textures.grass.map },
      uPeat: { value: textures.peat.map },
      uRock: { value: textures.rock.map },
      uRockNormal: { value: textures.rock.normalMap },
      uSnow: { value: textures.snow.map },
      uSunDir: { value: sunDir.clone().normalize() },
      uSunColor: { value: new THREE.Color(0xffdfa6) },
      uSunIntensity: { value: 1.48 },
      uHemiSky: { value: new THREE.Color(0x9abfd9) },
      uHemiGround: { value: new THREE.Color(0x4c4030) },
      uHemiIntensity: { value: 1.32 },
      uFogColor: { value: new THREE.Color(0xc9d2d9) },
      uFogDensity: { value: 0.00048 },
      uHeightFogBaseY: { value: 16.0 },
      uHeightFogFalloff: { value: 0.028 },
      uHeightFogDensity: { value: 0.78 },
      uHeightFogColor: { value: new THREE.Color(0xe6d6c8) },
      uShadowMap: { value: null },
      uShadowMatrix: { value: new THREE.Matrix4() },
      uShadowEnabled: { value: 0.0 },
      uShadowTexelSize: { value: 1 / 1024 },
      uLochCenter: { value: LOCH_CENTER.clone() },
      uSeaCenter: { value: SEA_CENTER.clone() },
      uSeasonGrassTint: { value: new THREE.Color(0xffffff) },
      uSeasonPeatTint: { value: new THREE.Color(0xffffff) },
      uSnowCover: { value: 0.0 },
      uPortal0Pos: { value: lowerSp.pos.clone() },
      uPortal0Into: { value: lowerSp.tan.clone().normalize() },
      uPortal1Pos: { value: upperSp.pos.clone() },
      uPortal1Into: { value: upperSp.tan.clone().negate().normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vFogDepth;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 mvPos = viewMatrix * wp;
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uGrass;
      uniform sampler2D uPeat;
      uniform sampler2D uRock;
      uniform sampler2D uRockNormal;
      uniform sampler2D uSnow;
      uniform sampler2DShadow uShadowMap;
      uniform mat4 uShadowMatrix;
      uniform float uShadowEnabled;
      uniform float uShadowTexelSize;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunIntensity;
      uniform vec3 uHemiSky;
      uniform vec3 uHemiGround;
      uniform float uHemiIntensity;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uHeightFogBaseY;
      uniform float uHeightFogFalloff;
      uniform float uHeightFogDensity;
      uniform vec3 uHeightFogColor;
      uniform vec2 uLochCenter;
      uniform vec2 uSeaCenter;
      uniform vec3 uSeasonGrassTint;
      uniform vec3 uSeasonPeatTint;
      uniform float uSnowCover;
      uniform vec3 uPortal0Pos;
      uniform vec3 uPortal0Into;
      uniform vec3 uPortal1Pos;
      uniform vec3 uPortal1Into;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vFogDepth;

      bool insidePortalArch(vec3 wp, vec3 pPos, vec3 intoDir) {
        vec3 d = wp - pPos;
        float along = dot(d, intoDir);
        if (along < -16.0 || along > 42.0) return false;
        float hlen = max(length(intoDir.xz), 1e-4);
        vec2 r = vec2(-intoDir.z / hlen, intoDir.x / hlen);
        float lat = abs(dot(d.xz, r));
        if (lat > 3.42) return false;
        float relY = d.y - along * intoDir.y;
        if (relY < -0.35) return false;
        if (relY <= 3.20) return true;
        float archDy = relY - 3.20;
        return lat * lat + archDy * archDy <= 3.42 * 3.42;
      }

      void main() {
        if (insidePortalArch(vWorldPos, uPortal0Pos, uPortal0Into) ||
            insidePortalArch(vWorldPos, uPortal1Pos, uPortal1Into)) {
          discard;
        }
        vec3 n = normalize(vWorldNormal);
        vec2 uv = vWorldPos.xz * 0.020;

        // Crisp single-pass biome texture lookups (2x faster on mobile & software WebGL)
        vec3 grassCol = texture2D(uGrass, uv).rgb * uSeasonGrassTint;
        vec3 peatCol  = texture2D(uPeat,  uv * 1.15).rgb * uSeasonPeatTint;
        vec3 rockCol  = texture2D(uRock,  uv * 0.9).rgb;
        vec3 snowCol  = texture2D(uSnow,  uv * 0.72).rgb;

        float macroVar = 0.90 + 0.18 * sin(vWorldPos.x * 0.0045) * cos(vWorldPos.z * 0.0041);
        float y = vWorldPos.y;
        float slope = clamp(n.y, 0.0, 1.0);

        // Peat moor zone (northern plateau)
        float moorDist = length((vWorldPos.xz + vec2(500.0, 2250.0)) * vec2(0.68, 1.0));
        float moorMask = (1.0 - smoothstep(460.0, 1500.0, moorDist)) * smoothstep(38.0, 72.0, y);

        // Exposed Scottish granite cliffs + high alpine crags
        float rockMask = clamp((1.0 - smoothstep(0.56, 0.84, slope)) + smoothstep(168.0, 245.0, y) * 0.44, 0.0, 1.0);

        // Phase 10: triplanar rock sampling & sign-aware Whiteout normal relief on steep cliffs
        vec3 litN = n;
        if (rockMask > 0.08) {
          vec3 bw = pow(abs(n), vec3(4.0));
          bw /= (bw.x + bw.y + bw.z + 1e-4);
          vec2 uvX = vWorldPos.zy * 0.022;
          vec2 uvY = uv * 0.9;
          vec2 uvZ = vWorldPos.xy * 0.022;
          vec3 rx = texture2D(uRock, uvX).rgb;
          vec3 rz = texture2D(uRock, uvZ).rgb;
          rockCol = rx * bw.x + rockCol * bw.y + rz * bw.z;

          vec3 nx = texture2D(uRockNormal, uvX).xyz * 2.0 - 1.0;
          vec3 ny = texture2D(uRockNormal, uvY).xyz * 2.0 - 1.0;
          vec3 nz = texture2D(uRockNormal, uvZ).xyz * 2.0 - 1.0;
          // Sign-aware Whiteout/UDN blend so opposite gorge walls are never inverted
          vec3 tX = vec3(0.0, nx.y, nx.x * sign(n.x));
          vec3 tY = vec3(ny.x, 0.0, ny.y * sign(n.y));
          vec3 tZ = vec3(nz.x * sign(n.z), nz.y, 0.0);
          vec3 nRock = normalize(n + (tX * bw.x + tY * bw.y + tZ * bw.z) * 0.85);
          litN = normalize(mix(n, nRock, rockMask));
        }

        // Crisp wind-rippled snowline on Cairn Summit + dynamic Winter / snow weather accumulation
        float alpineSnow = smoothstep(150.0, 182.0, y) * smoothstep(0.46, 0.74, slope);
        float weatherSnow = uSnowCover * smoothstep(0.52, 0.84, slope) * (0.72 + 0.28 * sin(vWorldPos.x * 0.015 + vWorldPos.z * 0.013));
        float snowMask = clamp(max(alpineSnow, weatherSnow), 0.0, 1.0);

        // Blend biomes in linear-sRGB space (routed through ACES + sRGB output encoding below)
        vec3 peatLit = mix(peatCol * 1.12, vec3(0.12, 0.068, 0.044), 0.24) * macroVar;
        vec3 albedo = mix(grassCol * macroVar, peatLit, moorMask);

        // Phase 9: full-loop Highland moss, golden bracken & heather variation (0 extra draw calls)
        float varMask = (1.0 - rockMask * 0.75) * (1.0 - snowMask) * (1.0 - moorMask * 0.55);
        if (varMask > 0.01) {
          float p1 = sin(vWorldPos.x * 0.013 + vWorldPos.z * 0.009) * cos(vWorldPos.x * 0.007 - vWorldPos.z * 0.017);
          float p2 = sin(vWorldPos.x * 0.031 - vWorldPos.z * 0.023 + p1 * 1.4);
          float heather = smoothstep(0.18, 0.72, p1 * 0.7 + p2 * 0.3) * smoothstep(18.0, 44.0, y);
          float bracken = smoothstep(0.08, 0.68, -p1 * 0.65 + p2 * 0.45);
          float moss    = smoothstep(-0.65, -0.15, p2) * (1.0 - smoothstep(22.0, 62.0, y));
          albedo = mix(albedo, vec3(0.084, 0.147, 0.027) * macroVar, moss * varMask * 0.32);
          albedo = mix(albedo, vec3(0.275, 0.162, 0.036) * macroVar, bracken * varMask * 0.34);
          albedo = mix(albedo, vec3(0.171, 0.078, 0.119) * macroVar, heather * varMask * 0.38);
        }

        // Subtle pebble shingle near Loch & Sea shore
        float dLoch = length((vWorldPos.xz - uLochCenter) / vec2(1280.0, 740.0));
        float dSea  = length((vWorldPos.xz - uSeaCenter)  / vec2(1320.0, 780.0));
        float shoreL = (1.0 - smoothstep(8.0, 12.2, y)) * (1.0 - smoothstep(1.05, 1.38, dLoch));
        float shoreS = (1.0 - smoothstep(3.5, 8.2, y))  * (1.0 - smoothstep(1.05, 1.38, dSea));
        float shoreMask = clamp(max(shoreL, shoreS), 0.0, 1.0);
        albedo = mix(albedo, rockCol * vec3(1.08, 0.98, 0.84), shoreMask * 0.65);

        // Subtle gorge/slope cavity shading on steep rock faces
        float cavity = mix(0.76, 1.0, smoothstep(0.28, 0.88, slope));
        albedo = mix(albedo, rockCol * cavity, rockMask);
        albedo = mix(albedo, snowCol, snowMask);

        // 4-tap PCF directional shadow lookup using WebGL2 sampler2DShadow with smooth [0.02..0.06..0.94..0.98] edge fade
        float shadowFactor = 1.0;
        if (uShadowEnabled > 0.5) {
          vec4 sc = uShadowMatrix * vec4(vWorldPos + litN * 0.08, 1.0);
          sc.xyz /= max(sc.w, 1e-5);
          sc.z -= 0.0006;
          float fadeX = smoothstep(0.02, 0.06, sc.x) * smoothstep(0.98, 0.94, sc.x);
          float fadeY = smoothstep(0.02, 0.06, sc.y) * smoothstep(0.98, 0.94, sc.y);
          float edgeFade = fadeX * fadeY * step(0.0, sc.z) * step(sc.z, 1.0);
          if (edgeFade > 0.001) {
            vec2 ts = vec2(uShadowTexelSize * 1.35);
            float s0 = texture(uShadowMap, vec3(sc.xy + vec2(-ts.x, -ts.y * 0.5), sc.z));
            float s1 = texture(uShadowMap, vec3(sc.xy + vec2( ts.x,  ts.y * 0.5), sc.z));
            float s2 = texture(uShadowMap, vec3(sc.xy + vec2(-ts.x * 0.5,  ts.y), sc.z));
            float s3 = texture(uShadowMap, vec3(sc.xy + vec2( ts.x * 0.5, -ts.y), sc.z));
            float pcf = (s0 + s1 + s2 + s3) * 0.25;
            shadowFactor = mix(1.0, pcf, edgeFade);
          }
        }

        float ndl = max(dot(litN, normalize(uSunDir)), 0.0);
        vec3 hemi = mix(uHemiGround, uHemiSky, litN.y * 0.5 + 0.5);
        vec3 lit = albedo * (hemi * uHemiIntensity * 0.54 + uSunColor * ndl * uSunIntensity * 0.72 * shadowFactor);

        // Height-based valley mist pooling in lochs & gorges while peaks stay crisp
        if (uHeightFogDensity > 0.001) {
          float hTerm = exp(-max(0.0, vWorldPos.y - uHeightFogBaseY) * uHeightFogFalloff);
          float dTerm = 1.0 - exp(-vFogDepth * uHeightFogDensity * 0.0028);
          float hFog = clamp(hTerm * dTerm * clamp(uHeightFogDensity, 0.0, 1.5), 0.0, 0.92);
          lit = mix(lit, uHeightFogColor, hFog);
        }

        // Exponential aerial perspective fog matching scene.fog identically in linear space
        float fogFactor = clamp(1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth), 0.0, 1.0);
        lit = mix(lit, uFogColor, fogFactor);

        gl_FragColor = vec4(lit, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createReflectiveWaterMesh(
  route: RouteData,
  centerX: number,
  centerZ: number,
  waterY: number,
  width: number,
  depth: number,
  sunDir: THREE.Vector3,
  fogColor: THREE.Color,
  fogDensity: number,
  tintHex: number
): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const geo = new THREE.PlaneGeometry(width, depth, 64, 48);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const depths = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    depths[i] = waterY - sampleTerrainHeight(route, centerX + pos.getX(i), centerZ + pos.getZ(i));
  }
  geo.setAttribute('aWaterDepth', new THREE.BufferAttribute(depths, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uDeepColor: { value: new THREE.Color(tintHex) },
      uSkyColor: { value: new THREE.Color(0x98bed6) },
      uSunColor: { value: new THREE.Color(0xffe6b2) },
      uFogColor: { value: fogColor.clone() },
      uFogDensity: { value: fogDensity },
      uHeightFogBaseY: { value: 16.0 },
      uHeightFogFalloff: { value: 0.028 },
      uHeightFogDensity: { value: 0.78 },
      uHeightFogColor: { value: new THREE.Color(0xe6d6c8) },
    },
    vertexShader: /* glsl */ `
      attribute float aWaterDepth;
      varying vec3 vWorldPos;
      varying float vFogDepth;
      varying float vWaterDepth;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWaterDepth = aWaterDepth;
        vec4 mv = viewMatrix * wp;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepColor;
      uniform vec3 uSkyColor;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uHeightFogBaseY;
      uniform float uHeightFogFalloff;
      uniform float uHeightFogDensity;
      uniform vec3 uHeightFogColor;
      varying vec3 vWorldPos;
      varying float vFogDepth;
      varying float vWaterDepth;

      void main() {
        if (vWaterDepth <= 0.0) discard;
        vec2 p = vWorldPos.xz;
        float w1 = sin(dot(p, vec2(0.032, 0.021)) + uTime * 0.75);
        float w2 = sin(dot(p, vec2(-0.047, 0.036)) - uTime * 0.95) * 0.6;
        float w3 = cos(dot(p, vec2(0.019, -0.068)) + uTime * 1.15) * 0.4;
        vec3 n = normalize(vec3((w1 + w2) * 0.022, 1.0, (w2 - w3) * 0.022));
        vec3 v = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.0);

        float depthFactor = clamp((vWaterDepth - 0.6) / 3.9, 0.0, 1.0);
        vec3 shallowCol = mix(uDeepColor * vec3(1.25, 1.35, 1.05), vec3(0.24, 0.22, 0.14), 0.48);
        vec3 waterBase = mix(shallowCol, uDeepColor, depthFactor);
        vec3 col = mix(waterBase, uSkyColor, clamp(0.16 + fresnel * 0.78, 0.0, 1.0));
        vec3 h = normalize(normalize(uSunDir) + v);
        float spec = pow(max(dot(n, h), 0.0), 96.0);
        col += uSunColor * spec * 0.95;

        // Animated lapping shoreline foam along 0.0 < depth < 0.85 m
        float foamBand = smoothstep(0.0, 0.14, vWaterDepth) * (1.0 - smoothstep(0.28, 0.85, vWaterDepth));
        float foamRipple = 0.5 + 0.5 * sin(vWaterDepth * 14.0 - uTime * 2.2 + sin(p.x * 0.11 + p.y * 0.09) * 2.4);
        float foam = clamp(foamBand * (0.45 + 0.55 * foamRipple), 0.0, 1.0);
        vec3 foamCol = mix(vec3(0.84, 0.88, 0.90), uSkyColor * 1.15, 0.35);
        col = mix(col, foamCol, foam * 0.72);

        if (uHeightFogDensity > 0.001) {
          float hTerm = exp(-max(0.0, vWorldPos.y - uHeightFogBaseY) * uHeightFogFalloff);
          float dTerm = 1.0 - exp(-vFogDepth * uHeightFogDensity * 0.0028);
          float hFog = clamp(hTerm * dTerm * clamp(uHeightFogDensity, 0.0, 1.5), 0.0, 0.92);
          col = mix(col, uHeightFogColor, hFog);
        }

        float fogFactor = clamp(1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth), 0.0, 1.0);
        col = mix(col, uFogColor, fogFactor);
        float alpha = smoothstep(0.0, 0.40, vWaterDepth) * 0.94;
        alpha = max(alpha, foam * 0.82 * smoothstep(0.0, 0.08, vWaterDepth));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  return { mesh: new THREE.Mesh(geo, mat), mat };
}

export function buildChunkGeometry(route: RouteData, cx: number, cz: number, segs: number, lod: 0 | 1 | 2): THREE.BufferGeometry {
  const x0 = cx * CHUNK_SIZE;
  const z0 = cz * CHUNK_SIZE;
  const plane = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segs, segs);
  plane.rotateX(-Math.PI / 2);
  plane.translate(x0 + CHUNK_SIZE * 0.5, 0, z0 + CHUNK_SIZE * 0.5);

  const cellStep = CHUNK_SIZE / segs;
  const extraDrop = lod === 0 ? 0 : lod === 1 ? 0.40 : 0.85;
  const pPos = plane.attributes.position;
  for (let i = 0; i < pPos.count; i++) {
    pPos.setY(i, sampleTerrainHeight(route, pPos.getX(i), pPos.getZ(i), extraDrop, cellStep));
  }
  plane.computeVertexNormals();

  // Append vertical downward skirts (28m deep) along all 4 borders to hide T-junction LOD cracks 100%!
  const baseCount = pPos.count;
  const stride = segs + 1;
  const skirtDepth = 28;
  const posArr = new Float32Array((baseCount + stride * 4) * 3);
  const normArr = new Float32Array((baseCount + stride * 4) * 3);
  posArr.set(pPos.array as Float32Array, 0);
  normArr.set(plane.attributes.normal.array as Float32Array, 0);

  const baseIdx = Array.from(plane.index!.array);
  let nextV = baseCount;

  const addSkirtEdge = (getIdx: (k: number) => number, flip: boolean) => {
    const startV = nextV;
    for (let k = 0; k <= segs; k++) {
      const topI = getIdx(k);
      const x = pPos.getX(topI);
      const y = pPos.getY(topI);
      const z = pPos.getZ(topI);
      posArr[nextV * 3] = x;
      posArr[nextV * 3 + 1] = y - skirtDepth;
      posArr[nextV * 3 + 2] = z;
      normArr[nextV * 3] = plane.attributes.normal.getX(topI);
      normArr[nextV * 3 + 1] = plane.attributes.normal.getY(topI);
      normArr[nextV * 3 + 2] = plane.attributes.normal.getZ(topI);
      nextV++;
    }
    for (let k = 0; k < segs; k++) {
      const t0 = getIdx(k);
      const t1 = getIdx(k + 1);
      const b0 = startV + k;
      const b1 = startV + k + 1;
      if (flip) {
        baseIdx.push(t0, b0, t1, t1, b0, b1);
      } else {
        baseIdx.push(t0, t1, b0, t1, b1, b0);
      }
    }
  };

  addSkirtEdge((k) => k, false);                           // North edge (z = z0)
  addSkirtEdge((k) => segs * stride + k, true);            // South edge (z = z0 + SIZE)
  addSkirtEdge((k) => k * stride, true);                   // West edge (x = x0)
  addSkirtEdge((k) => k * stride + segs, false);           // East edge (x = x0 + SIZE)

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  geo.setIndex(baseIdx);
  plane.dispose();
  return geo;
}

export function createTerrainSystem(
  route: RouteData,
  textures: WorldTextures,
  sunDir: THREE.Vector3,
  initialQuality: QualityPreset
): TerrainSystem {
  const group = new THREE.Group();
  group.name = 'chunked_terrain';

  const terrainMat = createTerrainBiomeMaterial(route, textures, sunDir);
  const chunks = new Map<string, TerrainChunk>();
  const keyOf = (cx: number, cz: number) => `${cx},${cz}`;

  // Reflective Highland Loch & Sea Loch / Coastal Harbour water planes
  const fogCol = new THREE.Color(0xc9d2d9);
  const lochWater = createReflectiveWaterMesh(route, LOCH_CENTER.x, LOCH_CENTER.y, LOCH_WATER_Y, 2700, 1750, sunDir, fogCol, initialQuality.fogDensity, 0x1b4254);
  lochWater.mesh.position.set(LOCH_CENTER.x, LOCH_WATER_Y, LOCH_CENTER.y);
  group.add(lochWater.mesh);

  const seaWater = createReflectiveWaterMesh(route, SEA_CENTER.x, SEA_CENTER.y, SEA_WATER_Y, 3600, 2300, sunDir, fogCol, initialQuality.fogDensity, 0x183c4e);
  seaWater.mesh.position.set(SEA_CENTER.x, SEA_WATER_Y, SEA_CENTER.y);
  group.add(seaWater.mesh);

  let currentQuality = initialQuality;
  let lastCenterKey = '';
  let hasInitialized = false;
  const lastFocusPos = new THREE.Vector3();
  let waterTime = 0;
  void smoothstep;

  const CHUNK_BUILD_BUDGET = 4;

  function updateChunks(focusPos: THREE.Vector3, force = false): void {
    const jumped = !hasInitialized || lastFocusPos.distanceTo(focusPos) > CHUNK_SIZE * 1.5;
    const syncRebuild = force || jumped;
    hasInitialized = true;
    lastFocusPos.copy(focusPos);

    const centerCx = Math.floor(focusPos.x / CHUNK_SIZE);
    const centerCz = Math.floor(focusPos.z / CHUNK_SIZE);
    const qCx = Math.floor(focusPos.x / 128);
    const qCz = Math.floor(focusPos.z / 128);
    const cKey = `${qCx},${qCz},${currentQuality.id}`;
    if (!syncRebuild && cKey === lastCenterKey) return;

    const r = currentQuality.terrainChunkViewDist;
    const needed = new Set<string>();
    const pending: Array<{
      k: string;
      cx: number;
      cz: number;
      dist: number;
      targetLod: 0 | 1 | 2;
      segs: number;
      existing: TerrainChunk | undefined;
    }> = [];

    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        const k = keyOf(cx, cz);
        needed.add(k);

        const chunkCenterX = (cx + 0.5) * CHUNK_SIZE;
        const chunkCenterZ = (cz + 0.5) * CHUNK_SIZE;
        const dist = Math.hypot(chunkCenterX - focusPos.x, chunkCenterZ - focusPos.z);
        const forceHigh = Math.max(Math.abs(dx), Math.abs(dz)) <= 1;
        const targetLod: 0 | 1 | 2 =
          forceHigh || dist < currentQuality.terrainHighLodDist ? 0 : dist < currentQuality.terrainMidLodDist ? 1 : 2;
        const segs =
          targetLod === 0 ? currentQuality.terrainHighSegs : targetLod === 1 ? currentQuality.terrainMidSegs : currentQuality.terrainLowSegs;

        const existing = chunks.get(k);
        if (!existing || existing.lod !== targetLod) {
          pending.push({ k, cx, cz, dist, targetLod, segs, existing });
        }
      }
    }

    // Evict out-of-range chunks cleanly
    for (const [k, ch] of chunks) {
      if (!needed.has(k)) {
        group.remove(ch.mesh);
        ch.mesh.geometry.dispose();
        chunks.delete(k);
      }
    }

    if (!syncRebuild && pending.length > 1) {
      pending.sort((a, b) => (a.targetLod - b.targetLod) || (a.dist - b.dist));
    }
    const limit = syncRebuild ? pending.length : Math.min(CHUNK_BUILD_BUDGET, pending.length);
    for (let i = 0; i < limit; i++) {
      const p = pending[i];
      if (!p.existing) {
        const geo = buildChunkGeometry(route, p.cx, p.cz, p.segs, p.targetLod);
        const mesh = new THREE.Mesh(geo, terrainMat);
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        group.add(mesh);
        chunks.set(p.k, { cx: p.cx, cz: p.cz, lod: p.targetLod, mesh });
      } else {
        p.existing.mesh.geometry.dispose();
        p.existing.mesh.geometry = buildChunkGeometry(route, p.cx, p.cz, p.segs, p.targetLod);
        p.existing.lod = p.targetLod;
      }
    }

    // Keep lastCenterKey dirty until the per-frame build queue finishes draining
    if (pending.length <= limit) {
      lastCenterKey = cKey;
    }
  }

  return {
    group,
    update(focusPos, dt, quality) {
      const qChanged = quality.id !== currentQuality.id;
      currentQuality = quality;
      waterTime += dt;
      lochWater.mat.uniforms.uTime.value = waterTime;
      seaWater.mat.uniforms.uTime.value = waterTime;
      updateChunks(focusPos, qChanged);
    },
    setFog(color, density) {
      terrainMat.uniforms.uFogColor.value.copy(color);
      terrainMat.uniforms.uFogDensity.value = density;
      lochWater.mat.uniforms.uFogColor.value.copy(color);
      lochWater.mat.uniforms.uFogDensity.value = density;
      seaWater.mat.uniforms.uFogColor.value.copy(color);
      seaWater.mat.uniforms.uFogDensity.value = density;
    },
    setHeightFog(baseY, falloff, density, color) {
      terrainMat.uniforms.uHeightFogBaseY.value = baseY;
      terrainMat.uniforms.uHeightFogFalloff.value = falloff;
      terrainMat.uniforms.uHeightFogDensity.value = density;
      terrainMat.uniforms.uHeightFogColor.value.copy(color);
      lochWater.mat.uniforms.uHeightFogBaseY.value = baseY;
      lochWater.mat.uniforms.uHeightFogFalloff.value = falloff;
      lochWater.mat.uniforms.uHeightFogDensity.value = density;
      lochWater.mat.uniforms.uHeightFogColor.value.copy(color);
      seaWater.mat.uniforms.uHeightFogBaseY.value = baseY;
      seaWater.mat.uniforms.uHeightFogFalloff.value = falloff;
      seaWater.mat.uniforms.uHeightFogDensity.value = density;
      seaWater.mat.uniforms.uHeightFogColor.value.copy(color);
    },
    setShadow(shadowMap, shadowMatrix, enabled, texelSize) {
      terrainMat.uniforms.uShadowMap.value = shadowMap;
      terrainMat.uniforms.uShadowMatrix.value.copy(shadowMatrix);
      terrainMat.uniforms.uShadowEnabled.value = enabled ? 1.0 : 0.0;
      terrainMat.uniforms.uShadowTexelSize.value = texelSize;
    },
    setAtmosphere(sunDirV, sunColor, hemiSky, hemiGround, waterDeep, waterSky, waterSun, grassTint, peatTint, snowCover, sunIntensity = 1.48, hemiIntensity = 1.32) {
      terrainMat.uniforms.uSunDir.value.copy(sunDirV);
      terrainMat.uniforms.uSunColor.value.copy(sunColor);
      terrainMat.uniforms.uSunIntensity.value = sunIntensity;
      terrainMat.uniforms.uHemiSky.value.copy(hemiSky);
      terrainMat.uniforms.uHemiGround.value.copy(hemiGround);
      terrainMat.uniforms.uHemiIntensity.value = hemiIntensity;
      terrainMat.uniforms.uSeasonGrassTint.value.copy(grassTint);
      terrainMat.uniforms.uSeasonPeatTint.value.copy(peatTint);
      terrainMat.uniforms.uSnowCover.value = snowCover;

      lochWater.mat.uniforms.uSunDir.value.copy(sunDirV);
      lochWater.mat.uniforms.uDeepColor.value.copy(waterDeep);
      lochWater.mat.uniforms.uSkyColor.value.copy(waterSky);
      lochWater.mat.uniforms.uSunColor.value.copy(waterSun);

      seaWater.mat.uniforms.uSunDir.value.copy(sunDirV);
      seaWater.mat.uniforms.uDeepColor.value.copy(waterDeep);
      seaWater.mat.uniforms.uSkyColor.value.copy(waterSky);
      seaWater.mat.uniforms.uSunColor.value.copy(waterSun);
    },
    dispose() {
      for (const ch of chunks.values()) {
        group.remove(ch.mesh);
        ch.mesh.geometry.dispose();
      }
      chunks.clear();
      group.remove(lochWater.mesh, seaWater.mesh);
      lochWater.mesh.geometry.dispose();
      lochWater.mat.dispose();
      seaWater.mesh.geometry.dispose();
      seaWater.mat.dispose();
      terrainMat.dispose();
    },
  };
}
