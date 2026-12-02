import * as THREE from 'three';
import type {
  AvatarGender,
  ClothingCategory,
  ClothingItem,
  EquippedOutfit,
  Garment3DSilhouette,
  Hair3DSilhouette,
} from '../types/game';
import {
  createSculptedHeadGeometry,
  getAvatarMetrics,
  sampleArmBodyPoint,
  sampleHeadSurfacePoint,
  sampleLegBodyPoint,
  samplePelvisBodyPoint,
  sampleTorsoBodyPoint,
  type Avatar3DRig,
  type AvatarRigMetrics,
} from './avatar3d';
import type { LoadedAvatarGLTFResult } from './gltfAvatarLoader';
import {
  createFashionMaterial,
  disposeObject3D,
  getForgedDarkIronTextures,
  getGraphicTeeTexture,
  getTigerAmberEyeTexture,
  getWhiteTigerFaceTexture,
  getWhiteTigerFurTexture,
  isSoftwareWebGL,
} from './studioEngine';
import { getEquippedAccessoriesList } from '../utils/storage';

function createHairMaterial(item: ClothingItem): THREE.MeshPhysicalMaterial {
  const base = item.swatchColor || '#2C221E';
  const hi = item.threeSpec?.highlightColor || item.secondaryColor || base;
  const finish = item.threeSpec?.finish || 'cotton';
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(base),
    roughness: finish === 'crystal' ? 0.12 : finish === 'silk' ? 0.22 : 0.36,
    metalness: finish === 'crystal' ? 0.28 : 0.04,
    sheen: 0.88,
    sheenRoughness: 0.32,
    sheenColor: new THREE.Color(hi),
    clearcoat: finish === 'crystal' ? 0.82 : 0.24,
    clearcoatRoughness: 0.22,
  });
  if (item.threeSpec?.emissiveIntensity && item.threeSpec.emissiveIntensity > 0) {
    mat.emissive = new THREE.Color(hi);
    mat.emissiveIntensity = item.threeSpec.emissiveIntensity * 0.45;
  }
  return mat;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Gera uma calota capilar anatômica moldada exatamente sobre a superfície do crânio 3D
 * (com borda arredondada embutida na linha do cabelo para zero frestas e normais para fora).
 */
function createConformalHairCapGeometry(opts: {
  headRadius: number;
  headHalfH: number;
  gender: AvatarGender;
  hairlineNy: (phi: number) => number;
  thicknessAt: (ny: number, phi: number) => number;
  segPhi?: number;
  segV?: number;
}): THREE.BufferGeometry {
  const segPhi = opts.segPhi ?? 56;
  const segV = opts.segV ?? 22;
  const totalRows = segV + 2; // segV anéis da superfície + 1 anel interno na borda (bevel)
  const stride = segPhi + 1;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();

  for (let i = 0; i < totalRows; i++) {
    const isBevel = i === totalRows - 1;
    const t = isBevel ? 1 : i / segV;
    const vFactor = Math.pow(t, 0.92);

    for (let j = 0; j <= segPhi; j++) {
      const u = j / segPhi;
      const phi = -Math.PI + u * Math.PI * 2;
      const endNy = opts.hairlineNy(phi);
      const ny = THREE.MathUtils.lerp(1.0, endNy, vFactor);
      const offset = isBevel ? -0.0042 : opts.thicknessAt(ny, phi);

      sampleHeadSurfacePoint(ny, phi, opts.headRadius, opts.headHalfH, opts.gender, offset, p);
      positions.push(p.x, p.y, p.z);
      uvs.push(u, 1 - t);
    }
  }

  for (let i = 0; i < totalRows - 1; i++) {
    for (let j = 0; j < segPhi; j++) {
      const v00 = i * stride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = v10 + 1;
      indices.push(v00, v10, v11);
      indices.push(v00, v11, v01);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  weldGarmentSeamNormals(geo, totalRows, stride);
  return geo;
}

/**
 * Gera uma mecha esculpida afunilada ao longo de uma curva 3D, alinhada à curvatura do crânio.
 */
function createTaperedStrandGeometry(
  points: THREE.Vector3[],
  radiusStart: number,
  radiusMid: number,
  radiusEnd: number,
  segments = 18,
  radialSegs = 8,
  widthAspect = 1.25,
  heightAspect = 0.72
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const stride = radialSegs + 1;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const pt = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();

    // Vetor normal aproximado saindo do centro da cabeça para evitar torção
    const outward = new THREE.Vector3(pt.x, pt.y * 0.45, pt.z);
    if (outward.lengthSq() < 1e-6) outward.set(0, 1, 0);
    outward.normalize();

    const binormal = new THREE.Vector3().crossVectors(outward, tangent);
    if (binormal.lengthSq() < 1e-5) {
      binormal.set(1, 0, 0).cross(tangent);
    }
    binormal.normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, binormal).normalize();

    const baseR =
      t < 0.45
        ? THREE.MathUtils.lerp(radiusStart, radiusMid, smoothstep(0, 0.45, t))
        : THREE.MathUtils.lerp(radiusMid, radiusEnd, smoothstep(0.45, 1, t));

    for (let k = 0; k <= radialSegs; k++) {
      const u = k / radialSegs;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const vx = pt.x + binormal.x * cosT * baseR * widthAspect + normal.x * sinT * baseR * heightAspect;
      const vy = pt.y + binormal.y * cosT * baseR * widthAspect + normal.y * sinT * baseR * heightAspect;
      const vz = pt.z + binormal.z * cosT * baseR * widthAspect + normal.z * sinT * baseR * heightAspect;
      positions.push(vx, vy, vz);
      uvs.push(u, t);
    }
  }

  for (let i = 0; i < segments; i++) {
    for (let k = 0; k < radialSegs; k++) {
      const v00 = i * stride + k;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + k;
      const v11 = v10 + 1;
      indices.push(v00, v01, v11);
      indices.push(v00, v11, v10);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  weldGarmentSeamNormals(geo, segments + 1, stride);
  return geo;
}

/** Linha natural do cabelo masculina: limpa acima das sobrancelhas, contorno de orelha e nuca */
function maleHairlineNy(phi: number): number {
  const absP = Math.abs(phi);
  // Testa levemente assimétrica com entrada suave (phi ≈ -0.18π) deixando sobrancelhas (0.31) livres
  const sweepBias = Math.sin(phi * 1.4 - 0.35) * 0.045;
  const forehead = 0.48 + sweepBias;
  // Costeleta na frente da orelha (|phi| ~ 0.39π)
  const sideburnDip = -0.44 * Math.exp(-Math.pow((absP - Math.PI * 0.38) / (Math.PI * 0.08), 2));
  // Arco limpo ACIMA da orelha (|phi| ~ 0.52π) para nunca engolir a orelha
  const earArch = 0.22 * Math.exp(-Math.pow((absP - Math.PI * 0.52) / (Math.PI * 0.085), 2));
  // Queda natural na nuca atrás da orelha
  const backDrop = -1.02 * smoothstep(Math.PI * 0.56, Math.PI * 0.86, absP);
  return Math.max(-0.56, Math.min(0.68, forehead + sideburnDip + earArch + backDrop));
}

/** Linha natural do cabelo feminina/neutra: dividida ao meio ou em moldura limpa das têmporas */
function femaleHairlineNy(phi: number, centerPeak = 0.54): number {
  const absP = Math.abs(phi);
  // Bico central discreto na risca e curva suave até as têmporas
  const forehead =
    centerPeak - 0.18 * smoothstep(0.05, Math.PI * 0.34, absP);
  // Contorno elegante na frente/cima da orelha
  const templeDip = -0.26 * Math.exp(-Math.pow((absP - Math.PI * 0.39) / (Math.PI * 0.08), 2));
  const earClear = 0.16 * Math.exp(-Math.pow((absP - Math.PI * 0.52) / (Math.PI * 0.085), 2));
  // Descida na nuca atrás das orelhas
  const backDrop = -0.96 * smoothstep(Math.PI * 0.55, Math.PI * 0.86, absP);
  return Math.max(-0.62, Math.min(0.66, forehead + templeDip + earClear + backDrop));
}

/**
 * Gera um cacho espiralado 3D real ao longo de uma curva guia para cachos definidos e volumosos.
 */
function createHelicalCurlGeometry(
  guidePoints: THREE.Vector3[],
  curlRadius = 0.011,
  curlTurns = 3.2,
  tubeRadiusStart = 0.0085,
  tubeRadiusEnd = 0.0042,
  segments = 28,
  radialSegs = 6
): THREE.BufferGeometry {
  const guide = new THREE.CatmullRomCurve3(guidePoints);
  const spiralPts: THREE.Vector3[] = [];
  const sampleCount = Math.max(14, Math.round(curlTurns * 7));
  const upRef = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i <= sampleCount; i++) {
    const t = i / sampleCount;
    const base = guide.getPointAt(t);
    const tangent = guide.getTangentAt(t).normalize();
    const binormal = new THREE.Vector3().crossVectors(upRef, tangent);
    if (binormal.lengthSq() < 1e-4) {
      binormal.set(1, 0, 0).cross(tangent);
    }
    binormal.normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, binormal).normalize();
    const angle = t * Math.PI * 2 * curlTurns;
    const envelope = Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.85) * (1 - t * 0.25);
    const r = curlRadius * (0.35 + 0.65 * envelope);
    spiralPts.push(
      new THREE.Vector3(
        base.x + (binormal.x * Math.cos(angle) + normal.x * Math.sin(angle)) * r,
        base.y + (binormal.y * Math.cos(angle) + normal.y * Math.sin(angle)) * r,
        base.z + (binormal.z * Math.cos(angle) + normal.z * Math.sin(angle)) * r
      )
    );
  }

  return createTaperedStrandGeometry(
    spiralPts,
    tubeRadiusStart,
    (tubeRadiusStart + tubeRadiusEnd) * 0.56,
    tubeRadiusEnd,
    segments,
    radialSegs,
    1.05,
    0.95
  );
}

/**
 * Gera uma trança de 3 mechas entrelaçadas ao longo de uma curva anatômica.
 */
function createMultiStrandBraidGeometry(
  guidePoints: THREE.Vector3[],
  weaveWidth = 0.011,
  strandRadius = 0.0082,
  weaveCycles = 5.5
): THREE.BufferGeometry[] {
  const guide = new THREE.CatmullRomCurve3(guidePoints);
  const steps = 20;
  const geos: THREE.BufferGeometry[] = [];
  const strandCount = 3;

  for (let sIdx = 0; sIdx < strandCount; sIdx++) {
    const phase = (sIdx * Math.PI * 2) / strandCount;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const base = guide.getPointAt(t);
      const tangent = guide.getTangentAt(t).normalize();
      const outward = new THREE.Vector3(base.x, 0, base.z);
      if (outward.lengthSq() < 1e-5) outward.set(0, 0, 1);
      outward.normalize();
      const sideVec = new THREE.Vector3().crossVectors(outward, tangent).normalize();
      const depthVec = new THREE.Vector3().crossVectors(tangent, sideVec).normalize();

      const taper = 1 - t * 0.42;
      const theta = t * Math.PI * 2 * weaveCycles + phase;
      const dx = Math.sin(theta) * weaveWidth * taper;
      const dz = Math.cos(theta * 2) * weaveWidth * 0.42 * taper;
      pts.push(
        new THREE.Vector3(
          base.x + sideVec.x * dx + depthVec.x * dz,
          base.y + sideVec.y * dx + depthVec.y * dz,
          base.z + sideVec.z * dx + depthVec.z * dz
        )
      );
    }
    geos.push(
      createTaperedStrandGeometry(
        pts,
        strandRadius,
        strandRadius * 0.88,
        strandRadius * 0.36,
        24,
        7,
        1.1,
        0.85
      )
    );
  }
  return geos;
}

function buildHairGroup(
  item: ClothingItem,
  headRadius: number,
  headHalfH: number,
  gender: AvatarGender
): THREE.Group {
  const g = new THREE.Group();
  const mat = createHairMaterial(item);
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(item.threeSpec?.highlightColor || item.secondaryColor || item.swatchColor),
    roughness: 0.34,
    metalness: 0.08,
    sheen: 0.85,
  });

  const sil: Hair3DSilhouette =
    item.threeSpec?.hairSilhouette ||
    (gender === 'masculino' ? 'base_swept' : 'base_chignon');
  const vol = item.threeSpec?.volumeScale ?? 1.0;
  const len = item.threeSpec?.lengthScale ?? 1.0;

  const surf = (ny: number, phi: number, offset: number) =>
    sampleHeadSurfacePoint(ny, phi, headRadius, headHalfH, gender, offset);

  // 1. Cabelo base masculino coerente com a cabeça (varrido assimétrico, contorno de orelha e nuca)
  if (sil === 'base_swept') {
    const capGeo = createConformalHairCapGeometry({
      headRadius,
      headHalfH,
      gender,
      hairlineNy: maleHairlineNy,
      thicknessAt: (ny, phi) => {
        const crown = 0.011 * vol;
        const topBoost = 0.012 * vol * smoothstep(0.24, 0.82, ny);
        const frontWave = 0.004 * vol * smoothstep(0.35, 0.85, ny) * smoothstep(Math.PI * 0.55, 0.1, Math.abs(phi));
        const strandRip = 0.0018 * Math.sin(phi * 5 + ny * 3);
        return crown + topBoost + frontWave + strandRip;
      },
    });
    const capMesh = new THREE.Mesh(capGeo, mat);
    capMesh.castShadow = true;
    capMesh.receiveShadow = true;
    g.add(capMesh);

    // Mechas varrendo suavemente a testa sem cobrir as sobrancelhas (todas ancoradas na superfície)
    const lockSpecs = [
      { phi0: -0.20 * Math.PI, ny0: 0.72, phi1: 0.04 * Math.PI, ny1: 0.45, r0: 0.014, r1: 0.003, hi: false },
      { phi0: -0.06 * Math.PI, ny0: 0.78, phi1: 0.22 * Math.PI, ny1: 0.46, r0: 0.015, r1: 0.003, hi: true },
      { phi0: 0.08 * Math.PI, ny0: 0.72, phi1: 0.34 * Math.PI, ny1: 0.42, r0: 0.013, r1: 0.0025, hi: false },
      { phi0: -0.26 * Math.PI, ny0: 0.58, phi1: -0.37 * Math.PI, ny1: 0.24, r0: 0.011, r1: 0.002, hi: false },
    ];
    for (const ls of lockSpecs) {
      const midPhi = THREE.MathUtils.lerp(ls.phi0, ls.phi1, 0.52);
      const midNy = THREE.MathUtils.lerp(ls.ny0, ls.ny1, 0.48) + 0.03;
      const strandGeo = createTaperedStrandGeometry(
        [
          surf(ls.ny0, ls.phi0, 0.014 * vol),
          surf(midNy, midPhi, 0.022 * vol),
          surf(ls.ny1, ls.phi1, 0.011 * vol),
        ],
        ls.r0 * vol,
        ls.r0 * 0.82 * vol,
        ls.r1,
        14,
        8,
        1.45,
        0.58
      );
      const lock = new THREE.Mesh(strandGeo, ls.hi ? accentMat : mat);
      lock.castShadow = true;
      g.add(lock);
    }

    // Onda suave de brilho no topo do penteado
    const waveHighlightGeo = createTaperedStrandGeometry(
      [
        surf(0.84, -0.18 * Math.PI, 0.024 * vol),
        surf(0.90, 0.03 * Math.PI, 0.026 * vol),
        surf(0.82, 0.24 * Math.PI, 0.022 * vol),
      ],
      0.005,
      0.0085,
      0.004,
      14,
      6,
      1.3,
      0.45
    );
    g.add(new THREE.Mesh(waveHighlightGeo, accentMat));

    return g;
  }

  // 2. Cabelo base feminino/neutro coerente com a cabeça (dividido ao meio em ondas + coque baixo)
  if (sil === 'base_chignon') {
    const capGeo = createConformalHairCapGeometry({
      headRadius,
      headHalfH,
      gender,
      hairlineNy: (phi) => femaleHairlineNy(phi, 0.54),
      thicknessAt: (ny, phi) => {
        const absP = Math.abs(phi);
        const base = 0.011 * vol;
        // Sulco discreto na risca central + volume suave nas têmporas
        const partDip = -0.0035 * Math.exp(-Math.pow(absP / 0.14, 2)) * smoothstep(0.45, 0.85, ny);
        const sideSwell = 0.0065 * vol * smoothstep(0.08, 0.45, absP) * smoothstep(0.85, 0.18, absP);
        return base + partDip + sideSwell;
      },
    });
    const capMesh = new THREE.Mesh(capGeo, mat);
    capMesh.castShadow = true;
    capMesh.receiveShadow = true;
    g.add(capMesh);

    // Ondas emoldurando as têmporas com fluidez sobre o crânio (atrás das orelhas até a nuca)
    for (const side of [-1, 1]) {
      const waveGeo = createTaperedStrandGeometry(
        [
          surf(0.86, side * 0.05 * Math.PI, 0.012 * vol),
          surf(0.54, side * 0.26 * Math.PI, 0.016 * vol),
          surf(0.14, side * 0.40 * Math.PI, 0.014 * vol),
          surf(-0.34, side * 0.68 * Math.PI, 0.011 * vol),
        ],
        0.010 * vol,
        0.015 * vol,
        0.007 * vol,
        20,
        8,
        1.42,
        0.60
      );
      const sideWave = new THREE.Mesh(waveGeo, mat);
      sideWave.castShadow = true;
      g.add(sideWave);

      // Mecha de reflexo sutil acompanhando a curva da onda
      const glossGeo = createTaperedStrandGeometry(
        [
          surf(0.82, side * 0.08 * Math.PI, 0.018 * vol),
          surf(0.64, side * 0.22 * Math.PI, 0.021 * vol),
          surf(0.38, side * 0.34 * Math.PI, 0.018 * vol),
        ],
        0.004,
        0.0065,
        0.003,
        12,
        6,
        1.25,
        0.42
      );
      g.add(new THREE.Mesh(glossGeo, accentMat));
    }

    // Risca central discreta exatamente sobre o couro cabeludo
    const partGeo = createTaperedStrandGeometry(
      [
        surf(0.55, 0, 0.010 * vol),
        surf(0.74, 0, 0.010 * vol),
        surf(0.92, 0, 0.011 * vol),
      ],
      0.0022,
      0.0024,
      0.0018,
      10,
      6,
      0.9,
      0.5
    );
    g.add(new THREE.Mesh(partGeo, new THREE.MeshBasicMaterial({ color: 0x1e130f })));

    // Coque baixo traseiro acoplado diretamente na nuca (sem espaço flutuante nem colisão com o pescoço)
    const bunMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#2A1B15'),
      roughness: 0.45,
      sheen: 0.65,
      sheenColor: new THREE.Color(item.threeSpec?.highlightColor || '#614436'),
    });
    const napeAnchor = surf(-0.46, Math.PI, 0.011 * vol);
    const bunR = headRadius * 0.44 * vol;
    const lowBun = new THREE.Mesh(new THREE.SphereGeometry(bunR, 18, 14), bunMat);
    lowBun.position.set(0, napeAnchor.y + 0.004, napeAnchor.z - bunR * 0.44);
    lowBun.scale.set(1.12, 0.94, 0.80);
    lowBun.castShadow = true;
    g.add(lowBun);

    // Prendedor discreto na base do coque
    const bunTie = new THREE.Mesh(new THREE.TorusGeometry(bunR * 0.64, 0.0045, 8, 18), accentMat);
    bunTie.position.set(0, napeAnchor.y + 0.004, napeAnchor.z - bunR * 0.14);
    g.add(bunTie);

    return g;
  }

  // 3. Base anatômica comum para todos os estilos de catálogo (10 masculinos + 10 femininos distintos)
  const deepMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(item.accentColor || item.swatchColor).lerp(new THREE.Color('#0B0908'), 0.35),
    roughness: 0.46,
    sheen: 0.45,
  });

  const isMaleStyle =
    sil === 'quiff_textured' ||
    sil === 'pompadour' ||
    sil === 'executive_part' ||
    sil === 'undercut_fade' ||
    sil === 'curly_fade' ||
    sil === 'dreads_short' ||
    sil === 'buzz_taper' ||
    sil === 'slick_back' ||
    sil === 'surfer_medium' ||
    sil === 'wolf_cut';

  const capGeo = createConformalHairCapGeometry({
    headRadius,
    headHalfH,
    gender,
    hairlineNy: (phi) => {
      if (sil === 'undercut_fade' || sil === 'buzz_taper') {
        const absP = Math.abs(phi);
        const crispEdge = 0.50 - 0.12 * smoothstep(Math.PI * 0.25, Math.PI * 0.5, absP);
        const napeFade = -0.78 * smoothstep(Math.PI * 0.62, Math.PI * 0.88, absP);
        return Math.max(-0.45, Math.min(0.66, crispEdge + napeFade));
      }
      if (sil === 'executive_part') {
        const partBias = phi > -0.18 * Math.PI ? 0.025 : -0.025;
        return maleHairlineNy(phi) + partBias;
      }
      return isMaleStyle ? maleHairlineNy(phi) : femaleHairlineNy(phi, 0.52);
    },
    thicknessAt: (ny, phi) => {
      const absP = Math.abs(phi);
      if (sil === 'buzz_taper') {
        return 0.0024 + 0.0052 * smoothstep(-0.2, 0.58, ny);
      }
      if (sil === 'undercut_fade') {
        return 0.0025 + 0.017 * vol * smoothstep(0.32, 0.56, ny);
      }
      if (sil === 'curly_fade') {
        return 0.0026 + 0.015 * vol * smoothstep(0.28, 0.54, ny);
      }
      if (sil === 'pompadour') {
        const crest = 0.026 * vol * smoothstep(0.25, 0.85, ny) * smoothstep(Math.PI * 0.72, 0.0, absP);
        return 0.008 * vol + crest;
      }
      if (sil === 'quiff_textured') {
        return 0.009 * vol + 0.018 * vol * smoothstep(0.32, 0.86, ny);
      }
      if (sil === 'slick_back') {
        const ridge = 0.0022 * Math.cos(phi * 16) * smoothstep(0.25, 0.85, ny);
        return 0.011 * vol + 0.012 * vol * smoothstep(0.30, 0.88, ny) + ridge;
      }
      if (sil === 'executive_part') {
        const partGroove = -0.004 * Math.exp(-Math.pow((phi + 0.22 * Math.PI) / 0.09, 2)) * smoothstep(0.35, 0.85, ny);
        return 0.010 * vol + 0.011 * vol * smoothstep(0.30, 0.85, ny) + partGroove;
      }
      const base = 0.011 * vol;
      const topHeight = isMaleStyle
        ? 0.012 * vol * smoothstep(0.28, 0.86, ny)
        : 0.010 * vol * smoothstep(0.30, 0.88, ny);
      const partDip = !isMaleStyle
        ? -0.0032 * Math.exp(-Math.pow(absP / 0.13, 2)) * smoothstep(0.45, 0.88, ny)
        : 0;
      const sideVol = isMaleStyle
        ? 0.004 * smoothstep(0.26, 0.75, ny)
        : 0.007 * vol * smoothstep(0.10, 0.55, absP);
      return base + topHeight + sideVol + partDip;
    },
  });
  const capMesh = new THREE.Mesh(capGeo, mat);
  capMesh.castShadow = true;
  capMesh.receiveShadow = true;
  g.add(capMesh);

  // --- ESTILOS MASCULINOS (10 silhuetas únicas) ---
  if (sil === 'quiff_textured') {
    for (let k = -2; k <= 2; k++) {
      const phi = k * 0.095 * Math.PI;
      const p0 = surf(0.56, phi - 0.06, 0.018 * vol);
      const p1 = surf(0.76, phi + 0.08, 0.036 * vol);
      const p2 = new THREE.Vector3(p1.x + 0.012 + k * 0.004, p1.y + 0.028 * vol, p1.z + 0.018);
      const lock = new THREE.Mesh(
        createTaperedStrandGeometry([p0, p1, p2], 0.015 * vol, 0.017 * vol, 0.0025, 14, 8, 1.35, 0.62),
        k % 2 === 0 ? mat : accentMat
      );
      lock.castShadow = true;
      g.add(lock);
    }
    for (const side of [-1, 1]) {
      g.add(
        new THREE.Mesh(
          createTaperedStrandGeometry(
            [surf(0.44, side * 0.36 * Math.PI, 0.010), surf(0.14, side * 0.40 * Math.PI, 0.008)],
            0.010,
            0.008,
            0.002,
            10,
            6,
            1.2,
            0.55
          ),
          deepMat
        )
      );
    }
  } else if (sil === 'pompadour') {
    for (let k = -2; k <= 2; k++) {
      const phiOffset = k * 0.075 * Math.PI;
      const wavePts = [
        surf(0.48, phiOffset, 0.022 * vol),
        surf(0.72, phiOffset * 0.85, 0.052 * vol),
        surf(0.92, phiOffset * 0.65, 0.044 * vol),
        surf(0.68, Math.PI - phiOffset * 0.7, 0.022 * vol),
      ];
      const pomp = new THREE.Mesh(
        createTaperedStrandGeometry(wavePts, 0.016 * vol, 0.024 * vol, 0.010, 20, 8, 1.48, 0.74),
        k === 0 ? accentMat : mat
      );
      pomp.castShadow = true;
      g.add(pomp);
    }
  } else if (sil === 'executive_part') {
    const partLine = new THREE.Mesh(
      createTaperedStrandGeometry(
        [surf(0.48, -0.22 * Math.PI, 0.014), surf(0.78, -0.20 * Math.PI, 0.014), surf(0.94, -0.14 * Math.PI, 0.014)],
        0.0022,
        0.0022,
        0.0018,
        10,
        6,
        0.8,
        0.5
      ),
      deepMat
    );
    g.add(partLine);
    for (let k = 0; k < 4; k++) {
      const ny0 = 0.56 + k * 0.08;
      const comb = new THREE.Mesh(
        createTaperedStrandGeometry(
          [
            surf(ny0, -0.18 * Math.PI, 0.018 * vol),
            surf(ny0 + 0.05, 0.06 * Math.PI, 0.024 * vol),
            surf(ny0 - 0.04, 0.30 * Math.PI, 0.014 * vol),
          ],
          0.014 * vol,
          0.016 * vol,
          0.004,
          14,
          8,
          1.45,
          0.54
        ),
        k === 1 ? accentMat : mat
      );
      comb.castShadow = true;
      g.add(comb);
    }
  } else if (sil === 'undercut_fade') {
    for (let k = -2; k <= 2; k++) {
      const tBias = k * 0.07 * Math.PI;
      const topLock = new THREE.Mesh(
        createTaperedStrandGeometry(
          [
            surf(0.60, -0.24 * Math.PI + tBias, 0.026 * vol),
            surf(0.78, 0.02 * Math.PI + tBias, 0.036 * vol),
            surf(0.56, 0.34 * Math.PI + tBias * 0.5, 0.024 * vol),
          ],
          0.017 * vol,
          0.022 * vol,
          0.006,
          16,
          8,
          1.42,
          0.68
        ),
        k % 2 === 0 ? mat : accentMat
      );
      topLock.castShadow = true;
      g.add(topLock);
    }
  } else if (sil === 'curly_fade') {
    const curlAnchors: Array<[number, number, number]> = [
      [0.62, -0.24 * Math.PI, 0.030],
      [0.64, -0.08 * Math.PI, 0.034],
      [0.66, 0.08 * Math.PI, 0.034],
      [0.62, 0.24 * Math.PI, 0.030],
      [0.78, -0.18 * Math.PI, 0.032],
      [0.82, 0.0, 0.036],
      [0.78, 0.18 * Math.PI, 0.032],
      [0.92, -0.12 * Math.PI, 0.030],
      [0.92, 0.12 * Math.PI, 0.030],
      [0.72, -0.44 * Math.PI, 0.028],
      [0.72, 0.44 * Math.PI, 0.028],
      [0.72, 0.82 * Math.PI, 0.028],
      [0.72, -0.82 * Math.PI, 0.028],
    ];
    curlAnchors.forEach(([ny, phi, lift], idx) => {
      const p0 = surf(ny, phi, 0.016 * vol);
      const dir = new THREE.Vector3(p0.x, p0.y * 0.5 + 0.05, p0.z).normalize();
      const p1 = p0.clone().addScaledVector(dir, lift * vol);
      const curl = new THREE.Mesh(
        createHelicalCurlGeometry([p0, p1], 0.0105 * vol, 2.5, 0.0085 * vol, 0.0055 * vol, 20, 6),
        idx % 3 === 0 ? accentMat : mat
      );
      curl.castShadow = true;
      g.add(curl);
    });
  } else if (sil === 'slick_back') {
    for (let k = -3; k <= 3; k++) {
      const phiFront = k * 0.095 * Math.PI;
      const phiBack = k < 0 ? -Math.PI + (-k * 0.10) * Math.PI : Math.PI - k * 0.10 * Math.PI;
      const backStrand = new THREE.Mesh(
        createTaperedStrandGeometry(
          [
            surf(0.50, phiFront, 0.022 * vol),
            surf(0.86, phiFront * 0.72, 0.030 * vol),
            surf(0.45, phiBack, 0.022 * vol),
            surf(-0.34, phiBack * 0.96, 0.016 * vol),
          ],
          0.013 * vol,
          0.016 * vol,
          0.006,
          20,
          8,
          1.45,
          0.56
        ),
        k % 2 === 0 ? mat : accentMat
      );
      backStrand.castShadow = true;
      g.add(backStrand);
    }
  } else if (sil === 'buzz_taper') {
    const lineup = new THREE.Mesh(
      createTaperedStrandGeometry(
        [
          surf(0.42, -0.34 * Math.PI, 0.0065),
          surf(0.50, -0.18 * Math.PI, 0.0075),
          surf(0.50, 0.0, 0.0075),
          surf(0.50, 0.18 * Math.PI, 0.0075),
          surf(0.42, 0.34 * Math.PI, 0.0065),
        ],
        0.0045,
        0.0052,
        0.0045,
        20,
        6,
        1.1,
        0.55
      ),
      deepMat
    );
    g.add(lineup);
  } else if (sil === 'surfer_medium') {
    for (const side of [-1, 1]) {
      for (let layer = 0; layer < 3; layer++) {
        const phi0 = side * (0.08 + layer * 0.14) * Math.PI;
        const p0 = surf(0.76 - layer * 0.10, phi0, 0.016 * vol);
        const p1 = surf(0.24 - layer * 0.08, side * (0.34 + layer * 0.12) * Math.PI, 0.022 * vol);
        const p2 = new THREE.Vector3(
          p1.x + side * (0.018 + layer * 0.006),
          p1.y - (0.095 + layer * 0.018) * len,
          p1.z - 0.015 * layer
        );
        const wave = new THREE.Mesh(
          createTaperedStrandGeometry([p0, p1, p2], 0.016 * vol, 0.020 * vol, 0.0055, 16, 8, 1.38, 0.66),
          layer === 1 ? accentMat : mat
        );
        wave.castShadow = true;
        g.add(wave);
      }
    }
    for (let b = -1; b <= 1; b++) {
      const topNape = surf(-0.22, Math.PI + b * 0.22 * Math.PI, 0.016 * vol);
      const endNape = new THREE.Vector3(topNape.x * 1.15, topNape.y - 0.085 * len, topNape.z - 0.024);
      g.add(
        new THREE.Mesh(
          createTaperedStrandGeometry([topNape, endNape], 0.022 * vol, 0.020 * vol, 0.006, 12, 8, 1.35, 0.65),
          mat
        )
      );
    }
  } else if (sil === 'dreads_short') {
    const locSpecs: Array<[number, number, number, number, number]> = [
      [0.62, -0.22 * Math.PI, -0.022, -0.055, 0.032],
      [0.64, -0.07 * Math.PI, -0.008, -0.060, 0.038],
      [0.64, 0.08 * Math.PI, 0.010, -0.058, 0.036],
      [0.62, 0.23 * Math.PI, 0.024, -0.054, 0.030],
      [0.76, -0.36 * Math.PI, -0.042, -0.078, 0.012],
      [0.76, 0.36 * Math.PI, 0.042, -0.078, 0.012],
      [0.82, -0.52 * Math.PI, -0.045, -0.088, -0.012],
      [0.82, 0.52 * Math.PI, 0.045, -0.088, -0.012],
      [0.82, -0.74 * Math.PI, -0.035, -0.092, -0.036],
      [0.82, 0.74 * Math.PI, 0.035, -0.092, -0.036],
      [0.80, Math.PI, 0.0, -0.095, -0.044],
      [0.92, -0.14 * Math.PI, -0.018, -0.034, 0.042],
      [0.92, 0.14 * Math.PI, 0.018, -0.034, 0.042],
      [0.94, 0.85 * Math.PI, 0.012, -0.042, -0.042],
    ];
    locSpecs.forEach(([ny, phi, dx, dy, dz], idx) => {
      const p0 = surf(ny, phi, 0.016 * vol);
      const p1 = new THREE.Vector3(p0.x + dx * 0.65, p0.y + 0.016, p0.z + dz * 0.65);
      const p2 = new THREE.Vector3(p0.x + dx, p0.y + dy * len, p0.z + dz);
      const loc = new THREE.Mesh(
        createHelicalCurlGeometry([p0, p1, p2], 0.0042 * vol, 4.2, 0.0105 * vol, 0.0075 * vol, 18, 6),
        idx % 3 === 0 ? accentMat : mat
      );
      loc.castShadow = true;
      g.add(loc);
    });
  } else if (sil === 'wolf_cut') {
    for (let k = -2; k <= 2; k++) {
      g.add(
        new THREE.Mesh(
          createTaperedStrandGeometry(
            [
              surf(0.74, k * 0.10 * Math.PI, 0.020 * vol),
              surf(0.46, k * 0.13 * Math.PI, 0.022 * vol),
              surf(0.28, k * 0.15 * Math.PI, 0.012 * vol),
            ],
            0.012 * vol,
            0.014 * vol,
            0.0025,
            12,
            7,
            1.3,
            0.55
          ),
          k === 0 ? accentMat : mat
        )
      );
    }
    for (const side of [-1, 1]) {
      g.add(
        new THREE.Mesh(
          createTaperedStrandGeometry(
            [
              surf(0.48, side * 0.34 * Math.PI, 0.017 * vol),
              surf(0.02, side * 0.50 * Math.PI, 0.020 * vol),
              surf(-0.56, side * 0.64 * Math.PI, 0.018 * vol),
            ],
            0.015 * vol,
            0.019 * vol,
            0.005,
            14,
            8,
            1.35,
            0.62
          ),
          mat
        )
      );
    }
    for (let b = -2; b <= 2; b++) {
      const topNape = surf(-0.18, Math.PI + b * 0.14 * Math.PI, 0.018 * vol);
      const midNape = new THREE.Vector3(topNape.x * 1.10, topNape.y - 0.08 * len, topNape.z - 0.025);
      const endNape = new THREE.Vector3(topNape.x * 1.18, topNape.y - 0.16 * len, topNape.z - 0.012);
      const mulletLock = new THREE.Mesh(
        createTaperedStrandGeometry([topNape, midNape, endNape], 0.020 * vol, 0.018 * vol, 0.004, 14, 7, 1.35, 0.60),
        b % 2 === 0 ? mat : accentMat
      );
      mulletLock.castShadow = true;
      g.add(mulletLock);
    }
  } else {
    // --- ESTILOS FEMININOS (10 silhuetas únicas) ---
    if (sil !== 'ponytail_high' && sil !== 'high_bun' && sil !== 'half_up') {
      for (const side of [-1, 1]) {
        const bang = new THREE.Mesh(
          createTaperedStrandGeometry(
            [
              surf(0.84, side * 0.05 * Math.PI, 0.014 * vol),
              surf(0.56, side * 0.24 * Math.PI, 0.019 * vol),
              surf(0.16, side * 0.40 * Math.PI, 0.014 * vol),
            ],
            0.009 * vol,
            0.014 * vol,
            0.0045 * vol,
            14,
            8,
            1.35,
            0.56
          ),
          side === 1 ? accentMat : mat
        );
        bang.castShadow = true;
        g.add(bang);
      }
    }

    if (sil === 'waves_long' || sil === 'straight_sleek' || sil === 'layered_midi') {
      const dropLen = (sil === 'layered_midi' ? 0.22 : 0.34) * len;
      const isSleek = sil === 'straight_sleek';
      const waveAmp = isSleek ? 0.004 : sil === 'waves_long' ? 0.024 : 0.014;
      const strandW = isSleek ? 0.023 : 0.025;

      for (const side of [-1, 1]) {
        const topA = surf(0.18, side * 0.44 * Math.PI, 0.015 * vol);
        const earBack = surf(-0.28, side * 0.62 * Math.PI, 0.017 * vol);
        const midDrop = new THREE.Vector3(
          earBack.x + side * (isSleek ? 0.006 : 0.016 + waveAmp * 0.6),
          earBack.y - dropLen * 0.48,
          earBack.z - (isSleek ? 0.010 : 0.022)
        );
        const endDrop = new THREE.Vector3(
          earBack.x + side * (isSleek ? 0.004 : 0.010 - waveAmp * 0.3),
          earBack.y - dropLen,
          earBack.z - (isSleek ? 0.008 : 0.018) + (sil === 'layered_midi' ? 0.022 : 0)
        );
        const strand = new THREE.Mesh(
          createTaperedStrandGeometry([topA, earBack, midDrop, endDrop], strandW * 0.85 * vol, strandW * vol, 0.007, 18, 8, 1.38, 0.72),
          mat
        );
        strand.castShadow = true;
        g.add(strand);

        const frontLock = new THREE.Mesh(
          createTaperedStrandGeometry(
            [
              surf(0.34, side * 0.38 * Math.PI, 0.015 * vol),
              surf(-0.16, side * 0.45 * Math.PI, 0.017 * vol),
              new THREE.Vector3(side * headRadius * 1.08, -headHalfH * 0.72, 0.054),
              new THREE.Vector3(side * headRadius * (isSleek ? 1.04 : 1.16), -dropLen * 0.56, 0.068),
            ],
            0.013 * vol,
            0.016 * vol,
            0.0045,
            16,
            7,
            1.28,
            0.66
          ),
          accentMat
        );
        frontLock.castShadow = true;
        g.add(frontLock);
      }

      const backArcAngles = [0.66 * Math.PI, 0.84 * Math.PI, Math.PI, -0.84 * Math.PI, -0.66 * Math.PI];
      for (let b = 0; b < backArcAngles.length; b++) {
        const pAngle = backArcAngles[b];
        const topBack = surf(-0.34, pAngle, 0.016 * vol);
        const swayZ = isSleek ? -0.018 : -0.032 + Math.sin(b * 1.5) * 0.010;
        const midBack = new THREE.Vector3(topBack.x * 1.08, topBack.y - dropLen * 0.48, topBack.z + swayZ * 0.7);
        const endBack = new THREE.Vector3(topBack.x * 1.12, topBack.y - dropLen * 0.98, topBack.z + swayZ);
        const curtainStrand = new THREE.Mesh(
          createTaperedStrandGeometry([topBack, midBack, endBack], 0.028 * vol, 0.030 * vol, 0.010 * vol, 14, 8, 1.5, 0.65),
          b % 2 === 0 ? mat : accentMat
        );
        curtainStrand.castShadow = true;
        g.add(curtainStrand);
      }
    } else if (sil === 'curly_voluminous') {
      const dropLen = 0.30 * len;
      const ringCols = [-0.46, -0.64, -0.82, 1.0, 0.82, 0.64, 0.46];
      ringCols.forEach((pRatio, idx) => {
        const phi = pRatio * Math.PI;
        const p0 = surf(0.18, phi, 0.018 * vol);
        const p1 = surf(-0.28, phi * 0.95, 0.024 * vol);
        const spreadX = Math.sin(phi) * 0.038 * vol;
        const spreadZ = Math.cos(phi) * 0.024 * vol;
        const p2 = new THREE.Vector3(p1.x + spreadX * 0.8, p1.y - dropLen * 0.48, p1.z + spreadZ * 0.6);
        const p3 = new THREE.Vector3(p1.x + spreadX * 1.1, p1.y - dropLen, p1.z + spreadZ);
        const curlMesh = new THREE.Mesh(
          createHelicalCurlGeometry([p0, p1, p2, p3], 0.016 * vol, 3.6, 0.013 * vol, 0.007 * vol, 32, 7),
          idx % 2 === 0 ? mat : accentMat
        );
        curlMesh.castShadow = true;
        g.add(curlMesh);
      });
    } else if (sil === 'bob_classic') {
      const bobLen = 0.145 * len;
      for (const side of [-1, 1]) {
        const p0 = surf(0.36, side * 0.38 * Math.PI, 0.016 * vol);
        const p1 = surf(-0.14, side * 0.48 * Math.PI, 0.024 * vol);
        const p2 = new THREE.Vector3(side * headRadius * 0.94, -headHalfH * 0.72 - bobLen * 0.32, 0.018);
        const p3 = new THREE.Vector3(side * headRadius * 0.76, -headHalfH * 0.90 - bobLen * 0.34, 0.026);
        const sideBob = new THREE.Mesh(
          createTaperedStrandGeometry([p0, p1, p2, p3], 0.018 * vol, 0.026 * vol, 0.009, 16, 8, 1.38, 0.72),
          mat
        );
        sideBob.castShadow = true;
        g.add(sideBob);
      }
      for (let b = -2; b <= 2; b++) {
        const p0 = surf(-0.22, Math.PI + b * 0.16 * Math.PI, 0.018 * vol);
        const p1 = new THREE.Vector3(p0.x * 1.06, -headHalfH * 0.88 - bobLen * 0.25, p0.z - 0.012);
        const p2 = new THREE.Vector3(p0.x * 0.92, -headHalfH * 0.98 - bobLen * 0.26, p0.z + 0.010);
        g.add(new THREE.Mesh(createTaperedStrandGeometry([p0, p1, p2], 0.022 * vol, 0.024 * vol, 0.010, 12, 8, 1.4, 0.68), mat));
      }
    } else if (sil === 'pixie_chic') {
      for (let k = 0; k < 3; k++) {
        const pixieLock = new THREE.Mesh(
          createTaperedStrandGeometry(
            [
              surf(0.76 - k * 0.06, -0.18 * Math.PI, 0.015 * vol),
              surf(0.58 - k * 0.05, 0.08 * Math.PI, 0.018 * vol),
              surf(0.32 - k * 0.04, 0.34 * Math.PI, 0.012 * vol),
            ],
            0.012 * vol,
            0.014 * vol,
            0.0025,
            12,
            7,
            1.35,
            0.55
          ),
          k === 1 ? accentMat : mat
        );
        pixieLock.castShadow = true;
        g.add(pixieLock);
      }
      for (const side of [-1, 1]) {
        g.add(
          new THREE.Mesh(
            createTaperedStrandGeometry(
              [surf(0.32, side * 0.36 * Math.PI, 0.013), surf(-0.08, side * 0.42 * Math.PI, 0.011)],
              0.009,
              0.007,
              0.002,
              10,
              6,
              1.2,
              0.5
            ),
            mat
          )
        );
      }
    } else if (sil === 'high_bun') {
      const bunAnchor = surf(0.84, Math.PI * 0.85, 0.018 * vol);
      const bunR = 0.056 * vol;
      const coreBun = new THREE.Mesh(new THREE.SphereGeometry(bunR, 18, 16), mat);
      coreBun.position.set(0, bunAnchor.y + bunR * 0.50, bunAnchor.z - bunR * 0.25);
      coreBun.scale.set(1.06, 0.90, 1.06);
      coreBun.castShadow = true;
      g.add(coreBun);

      const wrapRing = new THREE.Mesh(new THREE.TorusGeometry(bunR * 0.86, 0.015 * vol, 10, 24), accentMat);
      wrapRing.rotation.x = Math.PI * 0.42;
      wrapRing.position.copy(coreBun.position);
      g.add(wrapRing);

      const tieMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(item.accentColor || '#F472B6'),
        roughness: 0.3,
        metalness: 0.4,
      });
      const baseTie = new THREE.Mesh(new THREE.TorusGeometry(bunR * 0.68, 0.0055, 8, 20), tieMat);
      baseTie.rotation.x = Math.PI * 0.42;
      baseTie.position.set(0, coreBun.position.y - bunR * 0.56, coreBun.position.z + 0.006);
      g.add(baseTie);

      for (const side of [-1, 1]) {
        g.add(
          new THREE.Mesh(
            createTaperedStrandGeometry(
              [surf(0.42, side * 0.34 * Math.PI, 0.011), surf(0.06, side * 0.38 * Math.PI, 0.012)],
              0.006,
              0.005,
              0.0015,
              10,
              6,
              1.1,
              0.6
            ),
            accentMat
          )
        );
      }
    } else if (sil === 'ponytail_high') {
      const tieMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(item.accentColor || '#F472B6'),
        roughness: 0.32,
      });
      const ponyAnchor = surf(0.76, Math.PI * 0.90, 0.020 * vol);
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.025 * vol, 0.008, 8, 18), tieMat);
      cuff.position.copy(ponyAnchor);
      cuff.lookAt(ponyAnchor.x, ponyAnchor.y + 0.05, ponyAnchor.z - 0.12);
      g.add(cuff);

      const tailLen = 0.36 * len;
      for (let k = -1; k <= 1; k++) {
        const p0 = ponyAnchor.clone();
        const p1 = new THREE.Vector3(ponyAnchor.x + k * 0.020, ponyAnchor.y + 0.048, ponyAnchor.z - 0.058);
        const p2 = new THREE.Vector3(ponyAnchor.x + k * 0.036, ponyAnchor.y - tailLen * 0.42, ponyAnchor.z - 0.095);
        const p3 = new THREE.Vector3(ponyAnchor.x + k * 0.024, ponyAnchor.y - tailLen * 0.96, ponyAnchor.z - 0.062);
        const strand = new THREE.Mesh(
          createTaperedStrandGeometry([p0, p1, p2, p3], 0.020 * vol, 0.032 * vol, 0.008, 20, 10, 1.25, 0.82),
          k === 0 ? mat : accentMat
        );
        strand.castShadow = true;
        g.add(strand);
      }
    } else if (sil === 'half_up') {
      const bunAnchor = surf(0.78, Math.PI * 0.88, 0.016 * vol);
      const halfBun = new THREE.Mesh(new THREE.SphereGeometry(0.044 * vol, 14, 12), accentMat);
      halfBun.position.set(0, bunAnchor.y + 0.020, bunAnchor.z - 0.018);
      halfBun.castShadow = true;
      g.add(halfBun);

      const tailLen = 0.28 * len;
      for (let b = -1; b <= 1; b++) {
        const t0 = new THREE.Vector3(b * 0.016, halfBun.position.y - 0.018, halfBun.position.z - 0.008);
        const t1 = surf(-0.32, Math.PI + b * 0.18 * Math.PI, 0.024 * vol);
        const t2 = new THREE.Vector3(t1.x * 1.15, t1.y - tailLen * 0.88, t1.z - 0.038);
        const tail = new THREE.Mesh(
          createTaperedStrandGeometry([t0, t1, t2], 0.022 * vol, 0.028 * vol, 0.009, 16, 8, 1.35, 0.72),
          b === 0 ? mat : accentMat
        );
        tail.castShadow = true;
        g.add(tail);
      }
    } else if (sil === 'braids_twin') {
      const tieMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(item.accentColor || '#F472B6'),
        roughness: 0.32,
      });
      for (const side of [-1, 1]) {
        const rootAnchor = surf(-0.20, side * 0.56 * Math.PI, 0.016 * vol);
        const midPt = new THREE.Vector3(rootAnchor.x + side * 0.016, rootAnchor.y - 0.12 * len, rootAnchor.z + 0.046);
        const endPt = new THREE.Vector3(rootAnchor.x + side * 0.022, rootAnchor.y - 0.25 * len, rootAnchor.z + 0.088);
        const braidGeos = createMultiStrandBraidGeometry([rootAnchor, midPt, endPt], 0.011 * vol, 0.0088 * vol, 5.2);
        braidGeos.forEach((bGeo, bIdx) => {
          const bMesh = new THREE.Mesh(bGeo, bIdx === 1 ? accentMat : mat);
          bMesh.castShadow = true;
          g.add(bMesh);
        });

        const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.010 * vol, 0.004, 8, 14), tieMat);
        cuff.rotation.x = Math.PI / 2;
        cuff.position.set(endPt.x, endPt.y + 0.016, endPt.z - 0.006);
        g.add(cuff);
      }
    }
  }

  if (item.isLegendary) {
    const haloMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(item.threeSpec?.highlightColor || '#FBBF24'),
      emissive: new THREE.Color(item.threeSpec?.highlightColor || '#FBBF24'),
      emissiveIntensity: 0.7,
      roughness: 0.15,
      metalness: 0.85,
    });
    const pin = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 0), haloMat);
    pin.position.copy(surf(0.68, 0.32 * Math.PI, 0.026 * vol));
    g.add(pin);
  }

  return g;
}

function createPleatedSkirtGeometry(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  radialSegs = 40,
  pleatDepth = 0.015,
  heightSegs = 12
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const stride = radialSegs + 1;

  for (let i = 0; i <= heightSegs; i++) {
    const v = i / heightSegs;
    const y = (0.5 - v) * height;
    const currentR = THREE.MathUtils.lerp(radiusTop, radiusBottom, Math.pow(v, 0.92));

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const pleatMod = Math.sin(theta * 18) * pleatDepth * (0.45 + v * 0.65);
      const softWave = Math.cos(theta * 5 + v * 2.2) * pleatDepth * 0.25 * v;
      const r = Math.max(0.01, currentR + pleatMod + softWave);

      positions.push(Math.cos(theta) * r, y, Math.sin(theta) * r);
      uvs.push(u, 1 - v);
    }
  }

  for (let i = 0; i < heightSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const v00 = i * stride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = v10 + 1;
      indices.push(v00, v10, v11);
      indices.push(v00, v11, v01);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Saia/barra de vestido conformal à pélvis e coxas no espaço local de `pelvis`:
 * começa colada ao cós (`samplePelvisBodyPoint`) e abre suavemente com envelope anatômico anti-recorte
 * para impedir que quadris, glúteos ou coxas atravessem o tecido em qualquer gênero.
 */
function createConformalSkirtGeometry(opts: {
  metrics: AvatarRigMetrics;
  yTop: number;
  yBottom: number;
  waistOffset?: number;
  bottomRadiusX: number;
  bottomZScale?: number;
  pleatDepth?: number;
  pleatFreq?: number;
  heightSegs?: number;
  radialSegs?: number;
  vStart?: number;
  vEnd?: number;
  flarePower?: number;
  openFrontAngle?: number;
  worldUvScale?: number;
}): THREE.BufferGeometry {
  const m = opts.metrics;
  const heightSegs = opts.heightSegs ?? 16;
  const radialSegs = opts.radialSegs ?? 44;
  const stride = radialSegs + 1;
  const waistOffset = opts.waistOffset ?? 0.0062;
  const bottomZScale = opts.bottomZScale ?? 0.78;
  const pleatDepth = opts.pleatDepth ?? 0.008;
  const pleatFreq = opts.pleatFreq ?? 18;
  const vStart = opts.vStart ?? 0;
  const vEnd = opts.vEnd ?? 1;
  const flarePower = opts.flarePower ?? 0.86;
  const openGap = opts.openFrontAngle ?? 0;
  const thetaStart = openGap * 0.5;
  const thetaLen = Math.PI * 2 - openGap;
  const uvScale = opts.worldUvScale ?? 0.44;

  const isMale = m.gender === 'masculino';
  const isNeutral = m.gender === 'neutro';
  const thighTopR = isMale ? 0.0565 : isNeutral ? 0.0585 : 0.0605;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const topPt = new THREE.Vector3();
  const bodyCheck = new THREE.Vector3();

  for (let i = 0; i <= heightSegs; i++) {
    const t = i / heightSegs;
    const v = THREE.MathUtils.lerp(vStart, vEnd, t);
    const y = THREE.MathUtils.lerp(opts.yTop, opts.yBottom, v);
    const flareT = Math.pow(v, flarePower);
    const hemTuck = i === 0 ? -0.0014 : 0;

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const angle = thetaStart + u * thetaLen;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);

      samplePelvisBodyPoint(opts.yTop, angle, m, waistOffset + hemTuck, topPt);

      const pleatMod = Math.sin(angle * pleatFreq) * pleatDepth * smoothstep(0.06, 0.82, v);
      const softWave = Math.cos(angle * 5 + v * 2.1) * pleatDepth * 0.22 * v;
      const targetRx = Math.max(0.02, opts.bottomRadiusX + pleatMod + softWave);
      const targetRz = Math.max(0.02, opts.bottomRadiusX * bottomZScale + pleatMod * 0.85 + softWave);

      let px = THREE.MathUtils.lerp(topPt.x, sinA * targetRx, flareT);
      let pz = THREE.MathUtils.lerp(topPt.z, cosA * targetRz - 0.004 * v, flareT);

      if (y >= -0.032) {
        samplePelvisBodyPoint(y, angle, m, waistOffset + 0.0035, bodyCheck);
        const curRad = Math.hypot(px, pz);
        const minRad = Math.hypot(bodyCheck.x, bodyCheck.z);
        if (curRad < minRad && curRad > 1e-5) {
          const push = minRad / curRad;
          px *= push;
          pz *= push;
        }
      } else if (y >= -m.thighLen * 0.85) {
        const yInThigh = y + 0.01;
        const thighEnvX = m.hipX + thighTopR * (1 - 0.16 * smoothstep(-0.02, -m.thighLen * 0.85, yInThigh)) + 0.012;
        const thighEnvZ = thighTopR * 1.12 + 0.014;
        const normSq = (px / thighEnvX) * (px / thighEnvX) + (pz / thighEnvZ) * (pz / thighEnvZ);
        if (normSq < 1.0 && normSq > 1e-5) {
          const push = 1.0 / Math.sqrt(normSq);
          px *= push;
          pz *= push;
        }
      }

      positions.push(px, y, pz);
      uvs.push((u * (thetaLen / (Math.PI * 2)) * 0.72) / uvScale, (opts.yTop - y) / uvScale);
    }
  }

  for (let i = 0; i < heightSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const v00 = i * stride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = v10 + 1;
      indices.push(v00, v01, v11);
      indices.push(v00, v11, v10);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  if (openGap === 0) weldGarmentSeamNormals(geo, heightSegs + 1, stride);
  return geo;
}

/**
 * Malha tubular de tronco com dobras orgânicas (pregas/caimento de tecido) e recorte frontal opcional para casacos abertos.
 */
function createDrapedTorsoGeometry(opts: {
  radiiY: Array<[number, number]>;
  zScale?: number;
  radialSegs?: number;
  foldAmplitude?: number;
  foldFrequency?: number;
  openFrontAngle?: number;
}): THREE.BufferGeometry {
  const segR = opts.radialSegs ?? 32;
  const zScale = opts.zScale ?? 0.72;
  const foldAmp = opts.foldAmplitude ?? 0.0028;
  const foldFreq = opts.foldFrequency ?? 10;
  const openGap = opts.openFrontAngle ?? 0;

  // Em Three.js, +Z é phi = PI/2 -> abertura frontal fica centrada em theta = 0 (convertido para +Z via sin/cos)
  const thetaStart = openGap * 0.5;
  const thetaLen = Math.PI * 2 - openGap;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const rows = opts.radiiY.length;
  const stride = segR + 1;

  for (let i = 0; i < rows; i++) {
    const v = i / Math.max(1, rows - 1);
    const [baseR, y] = opts.radiiY[i];
    for (let j = 0; j <= segR; j++) {
      const u = j / segR;
      const angle = thetaStart + u * thetaLen;
      // ângulo 0 aponta para frente (+Z), então x = sin(angle), z = cos(angle)
      const drape =
        Math.sin(angle * foldFreq + v * 2.4) * foldAmp * (0.4 + 0.6 * Math.sin(v * Math.PI));
      const r = Math.max(0.012, baseR + drape);
      const x = Math.sin(angle) * r;
      const z = Math.cos(angle) * r * zScale;
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < segR; j++) {
      const v00 = i * stride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = v10 + 1;
      indices.push(v00, v01, v11);
      indices.push(v00, v11, v10);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function weldGarmentSeamNormals(geo: THREE.BufferGeometry, rows: number, stride: number): void {
  const norm = geo.attributes.normal;
  if (!norm) return;
  const segR = stride - 1;
  for (let r = 0; r < rows; r++) {
    const i0 = r * stride;
    const i1 = r * stride + segR;
    const nx = norm.getX(i0) + norm.getX(i1);
    const ny = norm.getY(i0) + norm.getY(i1);
    const nz = norm.getZ(i0) + norm.getZ(i1);
    const len = Math.hypot(nx, ny, nz) || 1;
    norm.setXYZ(i0, nx / len, ny / len, nz / len);
    norm.setXYZ(i1, nx / len, ny / len, nz / len);
  }
  norm.needsUpdate = true;
}

/** Malha de tronco/casaco ajustada exatamente à anatomia orgânica do corpo com decotes esculpidos e UVs proporcionais */
function createConformalTorsoGarmentGeometry(opts: {
  metrics: AvatarRigMetrics;
  yStart: number;
  yEnd: number;
  yStartAt?: (angle: number) => number;
  yEndAt?: (angle: number) => number;
  rows?: number;
  segR?: number;
  offsetAt: (v: number, angle: number) => number;
  openFrontAngle?: number;
  foldAmplitude?: number;
  foldFrequency?: number;
  worldUvScale?: number;
}): THREE.BufferGeometry {
  const rows = opts.rows ?? 18;
  const segR = opts.segR ?? 36;
  const stride = segR + 1;
  const openGap = opts.openFrontAngle ?? 0;
  const thetaStart = openGap * 0.5;
  const thetaLen = Math.PI * 2 - openGap;
  const foldAmp = opts.foldAmplitude ?? 0.0022;
  const foldFreq = opts.foldFrequency ?? 10;
  const uvScale = opts.worldUvScale ?? 0.45;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();

  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const hemTuck = i === 0 || i === rows ? -0.0016 : 0;

    for (let j = 0; j <= segR; j++) {
      const u = j / segR;
      const angle = thetaStart + u * thetaLen;
      const y0 = opts.yStartAt ? opts.yStartAt(angle) : opts.yStart;
      const y1 = opts.yEndAt ? opts.yEndAt(angle) : opts.yEnd;
      const y = THREE.MathUtils.lerp(y0, y1, v);
      const drape =
        Math.sin(angle * foldFreq + v * 2.5) * foldAmp * (0.25 + 0.75 * Math.sin(v * Math.PI));
      const offset = opts.offsetAt(v, angle) + drape + hemTuck;
      sampleTorsoBodyPoint(y, angle, opts.metrics, offset, p);
      positions.push(p.x, p.y, p.z);
      uvs.push((u * (thetaLen / (Math.PI * 2)) * 0.65) / uvScale, (y - y0) / uvScale);
    }
  }

  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < segR; j++) {
      const v00 = i * stride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = v10 + 1;
      indices.push(v00, v01, v11);
      indices.push(v00, v11, v10);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  if (openGap === 0) weldGarmentSeamNormals(geo, rows + 1, stride);
  return geo;
}

/** Cós/quadril orgânico ajustado perfeitamente à pélvis com UVs sem distorção */
function createConformalPelvisGarmentGeometry(opts: {
  metrics: AvatarRigMetrics;
  yStart: number;
  yEnd: number;
  rows?: number;
  segR?: number;
  offsetAt: (v: number, angle: number) => number;
  foldAmplitude?: number;
  worldUvScale?: number;
}): THREE.BufferGeometry {
  const rows = opts.rows ?? 14;
  const segR = opts.segR ?? 36;
  const stride = segR + 1;
  const foldAmp = opts.foldAmplitude ?? 0.0014;
  const uvScale = opts.worldUvScale ?? 0.42;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();

  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const y = THREE.MathUtils.lerp(opts.yStart, opts.yEnd, v);
    const hemTuck = i === 0 || i === rows ? -0.0016 : 0;

    for (let j = 0; j <= segR; j++) {
      const u = j / segR;
      const angle = u * Math.PI * 2;
      const drape = Math.sin(angle * 8 + v * 2) * foldAmp * Math.sin(v * Math.PI);
      const offset = opts.offsetAt(v, angle) + drape + hemTuck;
      samplePelvisBodyPoint(y, angle, opts.metrics, offset, p);
      positions.push(p.x, p.y, p.z);
      uvs.push((u * 0.68) / uvScale, (y - opts.yStart) / uvScale);
    }
  }

  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < segR; j++) {
      const v00 = i * stride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = v10 + 1;
      indices.push(v00, v01, v11);
      indices.push(v00, v11, v10);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  weldGarmentSeamNormals(geo, rows + 1, stride);
  return geo;
}

/** Malha tubular orgânica para calças/shorts/mangas abraçando o membro sem aspecto de tubo duro */
function createConformalLimbGarmentGeometry(opts: {
  side: -1 | 1;
  isArm: boolean;
  metrics: AvatarRigMetrics;
  yStart: number;
  yEnd: number;
  yPivotOffset?: number;
  rows?: number;
  segR?: number;
  easeStart: number;
  easeEnd: number;
  foldAmplitude?: number;
  cuffFold?: boolean;
  worldUvScale?: number;
}): THREE.BufferGeometry {
  const rows = opts.rows ?? 16;
  const segR = opts.segR ?? 24;
  const stride = segR + 1;
  const foldAmp = opts.foldAmplitude ?? 0.0018;
  const uvScale = opts.worldUvScale ?? 0.42;
  const pivotOffset = opts.yPivotOffset ?? 0;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();

  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const ySample = THREE.MathUtils.lerp(opts.yStart, opts.yEnd, v);
    const yOut = ySample - pivotOffset;
    const baseEase = THREE.MathUtils.lerp(opts.easeStart, opts.easeEnd, v);
    const edgeTuck =
      opts.cuffFold && (i === 0 || i === rows) ? -0.0022 : 0;

    for (let j = 0; j <= segR; j++) {
      const u = j / segR;
      const angle = u * Math.PI * 2;
      const drape = Math.sin(angle * 6 + v * 3.1) * foldAmp * Math.sin(v * Math.PI);
      const offset = baseEase + drape + edgeTuck;

      if (opts.isArm) {
        sampleArmBodyPoint(opts.side, ySample, angle, opts.metrics, offset, p);
      } else {
        sampleLegBodyPoint(opts.side, ySample, angle, opts.metrics, offset, p);
        // Fecha suavemente o topo medial na virilha para eliminar fresta no cavalo
        if (i === 0 && ySample > -0.04) {
          const innerMask = Math.max(0, -opts.side * Math.sin(angle));
          p.x -= opts.side * innerMask * 0.010;
        }
      }

      positions.push(p.x, yOut, p.z);
      uvs.push((u * 0.36) / uvScale, (ySample - opts.yStart) / uvScale);
    }
  }

  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < segR; j++) {
      const v00 = i * stride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = v10 + 1;
      indices.push(v00, v10, v11);
      indices.push(v00, v11, v01);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  weldGarmentSeamNormals(geo, rows + 1, stride);
  return geo;
}

/** Constrói cabedal + cano contínuo e esculpido para botas e tênis, cobrindo calcanhar (-0.043) até biqueira (+0.119) */
function createSculptedBootUpperGeometry(opts: {
  side: -1 | 1;
  metrics: AvatarRigMetrics;
  shaftHeight: number;
  ankleEase: number;
  topEase: number;
  isBoot: boolean;
  yBot?: number;
}): THREE.BufferGeometry {
  const segV = 24;
  const segR = 28;
  const stride = segR + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const m = opts.metrics;
  const legSample = new THREE.Vector3();

  // Base do calçado alinhada exatamente ao pé anatômico (calcanhar Z=-0.034..pontas Z=+0.111, base Y=-0.0415)
  const yBot = opts.yBot ?? -0.038;
  const yTop = opts.shaftHeight;

  for (let i = 0; i <= segV; i++) {
    const v = i / segV;
    const y = THREE.MathUtils.lerp(yBot, yTop, v);

    // Transição contínua: caixa anatômica do pé (v = 0..0.42) -> tornozelo/cano (v = 0.42..1.0)
    const footBlend = 1 - smoothstep(0.06, 0.46, v);
    const yInLeg = -(m.thighLen + m.calfLen) + Math.max(-0.012, y);
    const curEase =
      THREE.MathUtils.lerp(opts.ankleEase, opts.topEase, smoothstep(0.32, 1.0, v)) +
      (i === segV ? -0.0020 : 0);

    // Dobra orgânica de couro no tornozelo (sem aspecto de cano plástico rígido)
    const ankleCrease =
      opts.isBoot && v > 0.28 && v < 0.78
        ? Math.sin((v - 0.30) * 22) * 0.0014 * Math.sin(smoothstep(0.28, 0.78, v) * Math.PI)
        : 0;

    for (let j = 0; j <= segR; j++) {
      const u = j / segR;
      const angle = u * Math.PI * 2;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);

      // Perfil anatômico do cano abraçando a panturrilha/tornozelo
      sampleLegBodyPoint(opts.side, yInLeg, angle, m, curEase + ankleCrease, legSample);

      // Calcanhar (-0.043) até biqueira (+0.119) na sola, afinando suavemente em direção ao peito do pé
      const forwardMax = 0.081 * (1 - 0.56 * smoothstep(0.0, 0.45, v));
      const backMax = 0.081 * (1 - 0.48 * smoothstep(0.0, 0.45, v));
      const footCenterZ = 0.038 - 0.022 * smoothstep(0.0, 0.45, v);
      const footZ = footCenterZ + (cosA >= 0 ? cosA * forwardMax : cosA * backMax);

      // Largura anatômica: calcanhar mais estreito atrás, antepé mais cheio à frente
      const forefootWiden = smoothstep(-0.35, 0.55, cosA);
      const footRx =
        THREE.MathUtils.lerp(0.028, 0.0385, forefootWiden) *
        (1 - 0.14 * smoothstep(0.0, 0.32, v));
      const footX = sinA * footRx - opts.side * 0.002;

      const x = THREE.MathUtils.lerp(legSample.x, footX, footBlend);
      const z = THREE.MathUtils.lerp(legSample.z, footZ, footBlend);
      const finalY = i === 0 ? y + 0.0015 : y;

      positions.push(x, finalY, z);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < segV; i++) {
    for (let j = 0; j < segR; j++) {
      const v00 = i * stride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = v10 + 1;
      indices.push(v00, v01, v11);
      indices.push(v00, v11, v10);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  weldGarmentSeamNormals(geo, segV + 1, stride);
  return geo;
}

/** Lapela/gola chanfrada via extrusão e bevel */
function createBeveledLapelGeometry(width = 0.044, height = 0.19, depth = 0.01): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(width * 0.45, -height * 0.92);
  shape.lineTo(0, -height);
  shape.lineTo(-width * 0.55, -height * 0.25);
  shape.lineTo(-width * 0.22, -height * 0.14);
  shape.lineTo(-width * 0.52, 0.01);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.0035,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geo.center();
  return geo;
}

/** Bolso chanfrado com aba superior extrudada */
function createPocketFlapGeometry(w = 0.046, h = 0.056, depth = 0.012): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const hw = w * 0.5;
  const hh = h * 0.5;
  shape.moveTo(-hw, hh);
  shape.lineTo(hw, hh);
  shape.lineTo(hw, -hh * 0.55);
  shape.quadraticCurveTo(0, -hh * 1.15, -hw, -hh * 0.55);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

/** Fivela metálica extrudada com vão central e bevel */
function createBeveledBuckleGeometry(w = 0.036, h = 0.026, depth = 0.007): THREE.ExtrudeGeometry {
  const outer = new THREE.Shape();
  const hw = w * 0.5;
  const hh = h * 0.5;
  outer.moveTo(-hw, -hh);
  outer.lineTo(hw, -hh);
  outer.lineTo(hw, hh);
  outer.lineTo(-hw, hh);
  outer.closePath();

  const hole = new THREE.Path();
  const ihw = hw * 0.56;
  const ihh = hh * 0.52;
  hole.moveTo(-ihw, -ihh);
  hole.lineTo(ihw, -ihh);
  hole.lineTo(ihw, ihh);
  hole.lineTo(-ihw, ihh);
  hole.closePath();
  outer.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(outer, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.0022,
    bevelSize: 0.0022,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

/** Sola anatômica de calçado extrudada com curvatura suave */
function createSculptedSoleGeometry(width = 0.092, length = 0.21, thickness = 0.018): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const hw = width * 0.5;
  const hl = length * 0.5;
  shape.moveTo(-hw * 0.72, -hl);
  shape.quadraticCurveTo(0, -hl * 1.08, hw * 0.72, -hl);
  shape.bezierCurveTo(hw * 0.92, -hl * 0.3, hw * 1.04, hl * 0.35, hw * 0.85, hl * 0.84);
  shape.quadraticCurveTo(0, hl * 1.12, -hw * 0.85, hl * 0.84);
  shape.bezierCurveTo(-hw * 1.04, hl * 0.35, -hw * 0.92, -hl * 0.3, -hw * 0.72, -hl);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geo.rotateX(Math.PI / 2);
  geo.center();
  return geo;
}

function pushTriNonIndexed(
  positions: number[],
  uvs: number[],
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  uva: [number, number] = [0, 0],
  uvb: [number, number] = [1, 0],
  uvc: [number, number] = [0.5, 1]
): void {
  positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  uvs.push(uva[0], uva[1], uvb[0], uvb[1], uvc[0], uvc[1]);
}

/** Cria uma ponta gótica 3D facetada com nervura central vertical e face interna sólida */
function createDarkFantasySpikeGeometry(
  R: number,
  spikeHeight: number,
  halfSpan: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];

  const yWing = R * 0.135;
  const yRidge = spikeHeight * 0.25;

  const vCenterBot: [number, number, number] = [0, 0, R * 0.026];
  const vFrontRidge: [number, number, number] = [0, yRidge, R * 0.064];
  const vTip: [number, number, number] = [0, spikeHeight, R * 0.014];
  const vRightWing: [number, number, number] = [halfSpan, yWing, -R * 0.004];
  const vLeftWing: [number, number, number] = [-halfSpan, yWing, -R * 0.004];
  const vBackBot: [number, number, number] = [0, R * 0.032, -R * 0.034];
  const vBackRidge: [number, number, number] = [0, yRidge, -R * 0.04];

  const uvOf = (v: [number, number, number]): [number, number] => [
    v[0] / (2 * halfSpan) + 0.5,
    Math.max(0, Math.min(1, v[1] / spikeHeight)),
  ];

  // Faces frontais chanfradas (esquerda/direita da nervura central)
  pushTriNonIndexed(
    positions,
    uvs,
    vCenterBot,
    vRightWing,
    vFrontRidge,
    uvOf(vCenterBot),
    uvOf(vRightWing),
    uvOf(vFrontRidge)
  );
  pushTriNonIndexed(
    positions,
    uvs,
    vFrontRidge,
    vRightWing,
    vTip,
    uvOf(vFrontRidge),
    uvOf(vRightWing),
    uvOf(vTip)
  );
  pushTriNonIndexed(
    positions,
    uvs,
    vCenterBot,
    vFrontRidge,
    vLeftWing,
    uvOf(vCenterBot),
    uvOf(vFrontRidge),
    uvOf(vLeftWing)
  );
  pushTriNonIndexed(
    positions,
    uvs,
    vFrontRidge,
    vTip,
    vLeftWing,
    uvOf(vFrontRidge),
    uvOf(vTip),
    uvOf(vLeftWing)
  );

  // Faces internas traseiras para volume 3D fechado
  pushTriNonIndexed(
    positions,
    uvs,
    vBackBot,
    vBackRidge,
    vRightWing,
    uvOf(vBackBot),
    uvOf(vBackRidge),
    uvOf(vRightWing)
  );
  pushTriNonIndexed(
    positions,
    uvs,
    vBackRidge,
    vTip,
    vRightWing,
    uvOf(vBackRidge),
    uvOf(vTip),
    uvOf(vRightWing)
  );
  pushTriNonIndexed(
    positions,
    uvs,
    vBackBot,
    vLeftWing,
    vBackRidge,
    uvOf(vBackBot),
    uvOf(vLeftWing),
    uvOf(vBackRidge)
  );
  pushTriNonIndexed(
    positions,
    uvs,
    vBackRidge,
    vLeftWing,
    vTip,
    uvOf(vBackRidge),
    uvOf(vLeftWing),
    uvOf(vTip)
  );

  // Fechamento inferior da ponta
  pushTriNonIndexed(
    positions,
    uvs,
    vCenterBot,
    vBackBot,
    vRightWing,
    uvOf(vCenterBot),
    uvOf(vBackBot),
    uvOf(vRightWing)
  );
  pushTriNonIndexed(
    positions,
    uvs,
    vCenterBot,
    vLeftWing,
    vBackBot,
    uvOf(vCenterBot),
    uvOf(vLeftWing),
    uvOf(vBackBot)
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Cria rubi vermelho facetado em forma de diamante (mesa central + biséis em losango) */
function createFacetedDiamondRubyGeometry(
  halfW: number,
  halfH: number,
  depth: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];

  const zGirdle = depth * 0.24;
  const bT: [number, number, number] = [0, halfH * 1.03, 0];
  const bR: [number, number, number] = [halfW * 1.03, 0, 0];
  const bB: [number, number, number] = [0, -halfH * 1.03, 0];
  const bL: [number, number, number] = [-halfW * 1.03, 0, 0];

  const gT: [number, number, number] = [0, halfH, zGirdle];
  const gR: [number, number, number] = [halfW, 0, zGirdle];
  const gB: [number, number, number] = [0, -halfH, zGirdle];
  const gL: [number, number, number] = [-halfW, 0, zGirdle];

  const tScale = 0.48;
  const tT: [number, number, number] = [0, halfH * tScale, depth];
  const tR: [number, number, number] = [halfW * tScale, 0, depth];
  const tB: [number, number, number] = [0, -halfH * tScale, depth];
  const tL: [number, number, number] = [-halfW * tScale, 0, depth];

  // Mesa frontal em diamante (2 triângulos)
  pushTriNonIndexed(positions, uvs, tT, tL, tB);
  pushTriNonIndexed(positions, uvs, tT, tB, tR);

  // 4 biséis trapezoidais da coroa do rubi
  const quads: Array<[[number, number, number], [number, number, number], [number, number, number], [number, number, number]]> = [
    [gT, gR, tR, tT],
    [gR, gB, tB, tR],
    [gB, gL, tL, tB],
    [gL, gT, tT, tL],
  ];
  for (const [q0, q1, q2, q3] of quads) {
    pushTriNonIndexed(positions, uvs, q0, q3, q2);
    pushTriNonIndexed(positions, uvs, q0, q2, q1);
  }

  // Laterais do cinturão até a base
  const skirt: Array<[[number, number, number], [number, number, number], [number, number, number], [number, number, number]]> = [
    [bT, bR, gR, gT],
    [bR, bB, gB, gR],
    [bB, bL, gL, gB],
    [bL, bT, gT, gL],
  ];
  for (const [s0, s1, s2, s3] of skirt) {
    pushTriNonIndexed(positions, uvs, s0, s3, s2);
    pushTriNonIndexed(positions, uvs, s0, s2, s1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Cria barra metálica chanfrada conectando dois pontos 3D com destaque sutil de desgaste na borda */
function createWornLatticeBarMesh(
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  barW: number,
  barD: number,
  ironMat: THREE.Material,
  edgeWearMat: THREE.Material
): THREE.Group {
  const barGroup = new THREE.Group();
  const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
  const delta = new THREE.Vector3().subVectors(p2, p1);
  const len = delta.length();
  const dir = delta.clone().normalize();
  const out = new THREE.Vector3(mid.x, 0, mid.z).normalize();
  const side = new THREE.Vector3().crossVectors(dir, out).normalize();
  const orthoOut = new THREE.Vector3().crossVectors(side, dir).normalize();

  const basis = new THREE.Matrix4().makeBasis(side, dir, orthoOut);
  barGroup.position.copy(mid);
  barGroup.quaternion.setFromRotationMatrix(basis);

  const core = new THREE.Mesh(new THREE.BoxGeometry(barW, len, barD), ironMat);
  core.castShadow = true;
  core.receiveShadow = true;
  barGroup.add(core);

  const edgeRidge = new THREE.Mesh(
    new THREE.BoxGeometry(barW * 0.44, len * 0.98, barD * 0.34),
    edgeWearMat
  );
  edgeRidge.position.z = barD * 0.44;
  barGroup.add(edgeRidge);

  return barGroup;
}

/**
 * Constrói a Coroa Negra Diamantes Vermelhos em estética de fantasia sombria:
 * pontas altas afiadas e facetadas, faixa inferior com hachura cruzada angular,
 * faixa interna com pregos metálicos redondos centrados e rubis vermelhos em diamante.
 */
function buildDarkFantasyDiamondCrown(baseRadius: number): THREE.Group {
  const crown = new THREE.Group();
  const R = baseRadius;
  const N = 8;
  const angleOffset = Math.PI / 2; // Ponta principal frontal alinhada em +Z

  const ironTex = getForgedDarkIronTextures();

  // Material base: ferro/aço escuro e desgastado (metalness: 0.85, roughness: 0.35)
  const forgedIronMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3b404a'),
    map: ironTex.map,
    bumpMap: ironTex.bumpMap,
    bumpScale: 0.0045,
    metalness: 0.85,
    roughness: 0.35,
    side: THREE.DoubleSide,
  });

  // Ferro mais escuro para faixa interna recuada (contraste de profundidade)
  const recessedIronMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#252931'),
    map: ironTex.map,
    bumpMap: ironTex.bumpMap,
    bumpScale: 0.0035,
    metalness: 0.85,
    roughness: 0.38,
    side: THREE.DoubleSide,
  });

  // Desgaste sutil nas bordas, biséis e pregos metálicos
  const edgeWearMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#778090'),
    map: ironTex.map,
    bumpMap: ironTex.bumpMap,
    bumpScale: 0.0022,
    metalness: 0.85,
    roughness: 0.35,
  });

  // Rubis vermelhos facetados em diamante com leve brilho emissivo (#ff0033, 0.4)
  const rubyMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#c80a2e'),
    emissive: new THREE.Color('#ff0033'),
    emissiveIntensity: 0.4,
    roughness: 0.09,
    metalness: 0.12,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    reflectivity: 1,
    flatShading: true,
  });

  const ringPoint = (angle: number, radius: number, y: number): THREE.Vector3 =>
    new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);

  // 1. Aro inferior sólido chanfrado (borda inferior da coroa)
  const bottomRimProfile = [
    new THREE.Vector2(R * 0.915, 0),
    new THREE.Vector2(R * 1.025, 0),
    new THREE.Vector2(R * 1.032, R * 0.025),
    new THREE.Vector2(R * 1.015, R * 0.056),
    new THREE.Vector2(R * 0.915, R * 0.056),
    new THREE.Vector2(R * 0.915, 0),
  ];
  const bottomRim = new THREE.Mesh(new THREE.LatheGeometry(bottomRimProfile, 48), forgedIronMat);
  bottomRim.castShadow = true;
  bottomRim.receiveShadow = true;
  crown.add(bottomRim);

  // Fio sutil de desgaste metálico na borda inferior externa
  const bottomEdgeHighlight = new THREE.Mesh(
    new THREE.TorusGeometry(R * 1.028, R * 0.011, 8, 48),
    edgeWearMat
  );
  bottomEdgeHighlight.rotation.x = Math.PI / 2;
  bottomEdgeHighlight.position.y = R * 0.026;
  crown.add(bottomEdgeHighlight);

  // 2. Faixa horizontal interna recuada (suporte para os pregos redondos)
  const strapProfile = [
    new THREE.Vector2(R * 0.905, R * 0.14),
    new THREE.Vector2(R * 0.968, R * 0.14),
    new THREE.Vector2(R * 0.972, R * 0.165),
    new THREE.Vector2(R * 0.952, R * 0.172),
    new THREE.Vector2(R * 0.952, R * 0.305),
    new THREE.Vector2(R * 0.972, R * 0.312),
    new THREE.Vector2(R * 0.968, R * 0.335),
    new THREE.Vector2(R * 0.905, R * 0.335),
    new THREE.Vector2(R * 0.905, R * 0.14),
  ];
  const innerStrap = new THREE.Mesh(new THREE.LatheGeometry(strapProfile, 48), recessedIronMat);
  innerStrap.castShadow = true;
  innerStrap.receiveShadow = true;
  crown.add(innerStrap);

  // 3. Geometrias compartilhadas para montagens de diamante, rubis e pregos
  const bezelOuterW = R * 0.128;
  const bezelOuterH = R * 0.172;
  const bezelShape = new THREE.Shape();
  bezelShape.moveTo(0, bezelOuterH);
  bezelShape.lineTo(bezelOuterW, 0);
  bezelShape.lineTo(0, -bezelOuterH);
  bezelShape.lineTo(-bezelOuterW, 0);
  bezelShape.closePath();

  const bezelHole = new THREE.Path();
  bezelHole.moveTo(0, bezelOuterH * 0.62);
  bezelHole.lineTo(bezelOuterW * 0.62, 0);
  bezelHole.lineTo(0, -bezelOuterH * 0.62);
  bezelHole.lineTo(-bezelOuterW * 0.62, 0);
  bezelHole.closePath();
  bezelShape.holes.push(bezelHole);

  const bezelGeo = new THREE.ExtrudeGeometry(bezelShape, {
    depth: R * 0.044,
    bevelEnabled: true,
    bevelThickness: R * 0.012,
    bevelSize: R * 0.011,
    bevelSegments: 2,
  });
  bezelGeo.center();

  // Aro interno desgastado do engaste de diamante
  const rimFrameShape = new THREE.Shape();
  rimFrameShape.moveTo(0, bezelOuterH * 0.78);
  rimFrameShape.lineTo(bezelOuterW * 0.78, 0);
  rimFrameShape.lineTo(0, -bezelOuterH * 0.78);
  rimFrameShape.lineTo(-bezelOuterW * 0.78, 0);
  rimFrameShape.closePath();

  const rimFrameHole = new THREE.Path();
  rimFrameHole.moveTo(0, bezelOuterH * 0.58);
  rimFrameHole.lineTo(bezelOuterW * 0.58, 0);
  rimFrameHole.lineTo(0, -bezelOuterH * 0.58);
  rimFrameHole.lineTo(-bezelOuterW * 0.58, 0);
  rimFrameHole.closePath();
  rimFrameShape.holes.push(rimFrameHole);

  const bezelEdgeGeo = new THREE.ExtrudeGeometry(rimFrameShape, {
    depth: R * 0.016,
    bevelEnabled: true,
    bevelThickness: R * 0.005,
    bevelSize: R * 0.004,
    bevelSegments: 1,
  });
  bezelEdgeGeo.center();

  const bezelBackShape = new THREE.Shape();
  bezelBackShape.moveTo(0, bezelOuterH * 0.7);
  bezelBackShape.lineTo(bezelOuterW * 0.7, 0);
  bezelBackShape.lineTo(0, -bezelOuterH * 0.7);
  bezelBackShape.lineTo(-bezelOuterW * 0.7, 0);
  bezelBackShape.closePath();
  const bezelBackGeo = new THREE.ExtrudeGeometry(bezelBackShape, {
    depth: R * 0.014,
    bevelEnabled: false,
  });
  bezelBackGeo.center();

  const rubyGeo = createFacetedDiamondRubyGeometry(
    bezelOuterW * 0.62,
    bezelOuterH * 0.62,
    R * 0.052
  );

  const rivetCollarGeo = new THREE.CylinderGeometry(R * 0.036, R * 0.041, R * 0.018, 16);
  rivetCollarGeo.rotateX(Math.PI / 2);
  const rivetDomeGeo = new THREE.SphereGeometry(
    R * 0.032,
    14,
    10,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.56
  );
  rivetDomeGeo.rotateX(Math.PI / 2);

  // Geometrias das pontas altas (alternância dramática entre cardeais e intermediárias)
  const halfSpikeSpan = R * Math.sin(Math.PI / N) * 1.03;
  const tallSpikeGeo = createDarkFantasySpikeGeometry(R, R * 0.78, halfSpikeSpan);
  const midSpikeGeo = createDarkFantasySpikeGeometry(R, R * 0.63, halfSpikeSpan);

  // 4. Montagem dos 8 segmentos ao redor da circunferência
  const step = (Math.PI * 2) / N;
  const barW = R * 0.044;
  const barD = R * 0.042;

  for (let i = 0; i < N; i++) {
    const a = angleOffset + i * step;
    const aNext = angleOffset + (i + 1) * step;
    const v = a + step * 0.5; // Ângulo médio do vale entre pontas (onde ficam os pregos)
    const rotY = Math.PI / 2 - a;

    // 4A. Ponta alta afiada e facetada
    const spikeMesh = new THREE.Mesh(i % 2 === 0 ? tallSpikeGeo : midSpikeGeo, forgedIronMat);
    spikeMesh.position.set(Math.cos(a) * R * 0.99, R * 0.4, Math.sin(a) * R * 0.99);
    spikeMesh.rotation.set(0.16, rotY, 0, 'YXZ'); // Inclinação sutil para fora
    spikeMesh.castShadow = true;
    spikeMesh.receiveShadow = true;
    crown.add(spikeMesh);

    // Realce metálico sutil na nervura central frontal da ponta
    const spikeH = i % 2 === 0 ? R * 0.78 : R * 0.63;
    const spineEdge = new THREE.Mesh(
      new THREE.CylinderGeometry(R * 0.004, R * 0.012, spikeH * 0.78, 6),
      edgeWearMat
    );
    spineEdge.position.set(0, spikeH * 0.54, R * 0.042);
    spineEdge.rotation.x = -0.062;
    spikeMesh.add(spineEdge);

    // 4B. Engaste em diamante + rubi vermelho facetado na borda inferior
    const mountGroup = new THREE.Group();
    mountGroup.position.set(Math.cos(a) * R * 1.015, R * 0.228, Math.sin(a) * R * 1.015);
    mountGroup.rotation.set(0.05, rotY, 0, 'YXZ');

    const bezelMesh = new THREE.Mesh(bezelGeo, forgedIronMat);
    bezelMesh.castShadow = true;
    bezelMesh.receiveShadow = true;
    mountGroup.add(bezelMesh);

    const bezelEdgeMesh = new THREE.Mesh(bezelEdgeGeo, edgeWearMat);
    bezelEdgeMesh.position.z = R * 0.022;
    mountGroup.add(bezelEdgeMesh);

    const bezelBackMesh = new THREE.Mesh(bezelBackGeo, recessedIronMat);
    bezelBackMesh.position.z = -R * 0.018;
    mountGroup.add(bezelBackMesh);

    const rubyMesh = new THREE.Mesh(rubyGeo, rubyMat);
    rubyMesh.position.z = R * 0.006;
    mountGroup.add(rubyMesh);

    crown.add(mountGroup);

    // 4C. Prego metálico redondo centrado na faixa interna entre os engastes de diamante
    const rivetGroup = new THREE.Group();
    rivetGroup.position.set(Math.cos(v) * R * 0.958, R * 0.238, Math.sin(v) * R * 0.958);
    rivetGroup.rotation.set(0, Math.PI / 2 - v, 0, 'YXZ');

    const collar = new THREE.Mesh(rivetCollarGeo, forgedIronMat);
    const dome = new THREE.Mesh(rivetDomeGeo, edgeWearMat);
    dome.position.z = R * 0.006;
    rivetGroup.add(collar, dome);
    crown.add(rivetGroup);

    // 4D. Estrutura de hachura cruzada angular na faixa inferior (conectando engastes, aro e pontas)
    const pBezelTop = ringPoint(a, R * 1.005, R * 0.395);
    const pBezelRight = ringPoint(a + 0.125, R * 1.005, R * 0.232);
    const pNextBezelLeft = ringPoint(aNext - 0.125, R * 1.005, R * 0.232);
    const pNextBezelTop = ringPoint(aNext, R * 1.005, R * 0.395);
    const pValleyApex = ringPoint(v, R * 1.005, R * 0.515);
    const pValleyMid = ringPoint(v, R * 1.01, R * 0.425);
    const pRimLeft = ringPoint(a + 0.145, R * 1.015, R * 0.045);
    const pRimRight = ringPoint(aNext - 0.145, R * 1.015, R * 0.045);

    // Arco angular principal em "∧" sobre o prego metálico
    crown.add(
      createWornLatticeBarMesh(pBezelRight, pValleyMid, barW, barD, forgedIronMat, edgeWearMat),
      createWornLatticeBarMesh(pValleyMid, pNextBezelLeft, barW, barD, forgedIronMat, edgeWearMat)
    );

    // Barras cruzadas diagonais superiores ligando o topo dos diamantes ao vale das pontas ("X")
    crown.add(
      createWornLatticeBarMesh(pBezelTop, pValleyApex, barW * 0.88, barD * 0.9, forgedIronMat, edgeWearMat),
      createWornLatticeBarMesh(pValleyApex, pNextBezelTop, barW * 0.88, barD * 0.9, forgedIronMat, edgeWearMat)
    );

    // Escoras inferiores inclinadas ancorando os lados dos diamantes ao aro inferior
    crown.add(
      createWornLatticeBarMesh(pBezelRight, pRimLeft, barW * 0.78, barD * 0.85, forgedIronMat, edgeWearMat),
      createWornLatticeBarMesh(pNextBezelLeft, pRimRight, barW * 0.78, barD * 0.85, forgedIronMat, edgeWearMat)
    );
  }

  return crown;
}

/** Materiais físicos translúcidos em degradê safira->gelo para a Coroa e Asas de Cristal Azul */
function createBlueCrystalMaterialSet() {
  const softwareGl = isSoftwareWebGL();
  const crystalGradMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    color: 0xffffff,
    emissive: new THREE.Color('#0ea5e9'),
    emissiveIntensity: 0.24,
    roughness: 0.08,
    metalness: 0.06,
    ior: 1.56,
    reflectivity: 0.96,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    thickness: 0.42,
    attenuationColor: new THREE.Color('#1d4ed8'),
    attenuationDistance: 0.24,
    transmission: softwareGl ? 0 : 0.72,
    transparent: softwareGl,
    opacity: softwareGl ? 0.86 : 1.0,
    flatShading: true,
  });

  const darkCrystalMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    color: 0xdbeafe,
    emissive: new THREE.Color('#1d4ed8'),
    emissiveIntensity: 0.2,
    roughness: 0.11,
    metalness: 0.08,
    ior: 1.55,
    reflectivity: 0.92,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    thickness: 0.35,
    attenuationColor: new THREE.Color('#0b1f66'),
    attenuationDistance: 0.18,
    transmission: softwareGl ? 0 : 0.46,
    transparent: softwareGl,
    opacity: softwareGl ? 0.92 : 1.0,
    flatShading: true,
  });

  const iceGemMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#e0f2fe'),
    emissive: new THREE.Color('#7dd3fc'),
    emissiveIntensity: 0.44,
    roughness: 0.04,
    metalness: 0.04,
    ior: 1.68,
    reflectivity: 1.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    thickness: 0.32,
    attenuationColor: new THREE.Color('#38bdf8'),
    attenuationDistance: 0.28,
    transmission: softwareGl ? 0 : 0.82,
    transparent: softwareGl,
    opacity: softwareGl ? 0.84 : 1.0,
    flatShading: true,
  });

  const silverSettingMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#e2e8f0'),
    emissive: new THREE.Color('#38bdf8'),
    emissiveIntensity: 0.1,
    metalness: 0.92,
    roughness: 0.16,
    clearcoat: 0.75,
  });

  return { crystalGradMat, darkCrystalMat, iceGemMat, silverSettingMat };
}

/** Gera prisma de cristal poligonal facetado com ponta chanfrada e gradiente vertical de cores por vértice */
function createCrystalPrismGeometry(opts: {
  width: number;
  height: number;
  depth: number;
  sides?: number;
  tipRatio?: number;
  rootDrop?: number;
  topWidthScale?: number;
  baseColor: THREE.Color;
  midColor: THREE.Color;
  tipColor: THREE.Color;
}): THREE.BufferGeometry {
  const {
    width,
    height,
    depth,
    sides = 6,
    tipRatio = 0.62,
    rootDrop = height * 0.1,
    topWidthScale = 0.86,
    baseColor,
    midColor,
    tipColor,
  } = opts;

  const rx = width * 0.5;
  const rz = depth * 0.5;
  const shoulderY = height * tipRatio;

  const pos: number[] = [];
  const cols: number[] = [];

  const pushTri = (
    a: THREE.Vector3,
    ca: THREE.Color,
    b: THREE.Vector3,
    cb: THREE.Color,
    c: THREE.Vector3,
    cc: THREE.Color
  ) => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    cols.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
  };

  const baseRing: THREE.Vector3[] = [];
  const midRing: THREE.Vector3[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
    const cx = Math.cos(a) * rx;
    const cz = Math.sin(a) * rz;
    baseRing.push(new THREE.Vector3(cx, 0, cz));
    midRing.push(new THREE.Vector3(cx * topWidthScale, shoulderY, cz * topWidthScale));
  }

  const rootApex = new THREE.Vector3(0, -rootDrop, 0);
  const topApex = new THREE.Vector3(0, height, 0);

  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    // Corpo principal do prisma (base azul-escura -> ombro azul médio/claro)
    pushTri(baseRing[i], baseColor, baseRing[j], baseColor, midRing[j], midColor);
    pushTri(baseRing[i], baseColor, midRing[j], midColor, midRing[i], midColor);
    // Ponta piramidal superior (ombro -> ápice brilhante claro)
    pushTri(midRing[i], midColor, midRing[j], midColor, topApex, tipColor);
    // Base facetada inferior (dando o acabamento cristalino de image_2.png)
    pushTri(baseRing[j], baseColor, baseRing[i], baseColor, rootApex, baseColor);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Constrói a Coroa de Cristal Azul translúcida e brilhante baseada em image_2.png */
function buildBlueCrystalCrownGroup(baseRadius: number): THREE.Group {
  const crown = new THREE.Group();
  crown.name = 'BlueCrystalCrown';
  const R = baseRadius * 1.04;

  const { crystalGradMat, darkCrystalMat, iceGemMat, silverSettingMat } =
    createBlueCrystalMaterialSet();

  const cDeepNavy = new THREE.Color('#07184A');
  const cSapphire = new THREE.Color('#163B9E');
  const cRoyal = new THREE.Color('#2563EB');
  const cAzure = new THREE.Color('#38BDF8');
  const cIce = new THREE.Color('#E0F2FE');

  // 1. Aro base facetado em cristal azul-escuro
  const baseBand = new THREE.Mesh(
    new THREE.CylinderGeometry(R * 1.03, R * 0.99, R * 0.2, 16, 1),
    darkCrystalMat
  );
  // Preenche vertex colors no cilindro base para combinar com darkCrystalMat
  const bandCount = baseBand.geometry.attributes.position.count;
  const bandColors = new Float32Array(bandCount * 3);
  for (let i = 0; i < bandCount; i++) {
    const py = baseBand.geometry.attributes.position.getY(i);
    const t = THREE.MathUtils.clamp((py / (R * 0.2)) + 0.5, 0, 1);
    const col = new THREE.Color().lerpColors(cDeepNavy, cSapphire, t);
    bandColors[i * 3] = col.r;
    bandColors[i * 3 + 1] = col.g;
    bandColors[i * 3 + 2] = col.b;
  }
  baseBand.geometry.setAttribute('color', new THREE.BufferAttribute(bandColors, 3));
  baseBand.position.y = R * 0.08;
  baseBand.castShadow = true;
  crown.add(baseBand);

  // 2. Grande ponta cristalina central frontal (+Z) com gema em losango encastoada no centro
  const centerSpire = new THREE.Mesh(
    createCrystalPrismGeometry({
      width: R * 0.62,
      height: R * 1.48,
      depth: R * 0.24,
      sides: 6,
      tipRatio: 0.58,
      rootDrop: R * 0.14,
      topWidthScale: 0.92,
      baseColor: cSapphire,
      midColor: cRoyal,
      tipColor: cIce,
    }),
    crystalGradMat
  );
  centerSpire.position.set(0, R * 0.04, R * 0.98);
  centerSpire.rotation.x = 0.06;
  centerSpire.castShadow = true;
  crown.add(centerSpire);

  // Moldura em V de cristal claro frontal destacando a grande gema losango central
  const vFrameGeo = createCrystalPrismGeometry({
    width: R * 0.4,
    height: R * 0.96,
    depth: R * 0.14,
    sides: 4,
    tipRatio: 0.54,
    rootDrop: R * 0.16,
    topWidthScale: 0.94,
    baseColor: cRoyal,
    midColor: cAzure,
    tipColor: cIce,
  });
  const centerVFrame = new THREE.Mesh(vFrameGeo, crystalGradMat);
  centerVFrame.position.set(0, R * 0.34, R * 1.07);
  centerVFrame.rotation.x = 0.05;
  crown.add(centerVFrame);

  // Grande gema de cristal em formato de losango no centro da coroa (image_2.png)
  const centerLozenge = new THREE.Mesh(new THREE.OctahedronGeometry(R * 0.19, 0), iceGemMat);
  centerLozenge.scale.set(0.68, 1.48, 0.52);
  centerLozenge.position.set(0, R * 0.78, R * 1.15);
  centerLozenge.castShadow = true;
  crown.add(centerLozenge);

  const lozengeHalo = new THREE.Mesh(new THREE.OctahedronGeometry(R * 0.225, 0), silverSettingMat);
  lozengeHalo.scale.set(0.74, 1.54, 0.36);
  lozengeHalo.position.set(0, R * 0.78, R * 1.12);
  crown.add(lozengeHalo);

  // 3. Pontas cristalinas maiores em degradê azul-escuro -> azul-claro ao redor da coroa
  const majorSpireSpecs: Array<{
    angle: number;
    w: number;
    h: number;
    d: number;
    tilt: number;
    dark: boolean;
  }> = [
    // Dois picos piramidais largos ladeando o centro (silhueta de image_2)
    { angle: 0.68, w: R * 0.5, h: R * 1.02, d: R * 0.22, tilt: 0.08, dark: true },
    { angle: -0.68, w: R * 0.5, h: R * 1.02, d: R * 0.22, tilt: 0.08, dark: true },
    // Pontas laterais altas imponentes
    { angle: 1.24, w: R * 0.36, h: R * 1.22, d: R * 0.22, tilt: 0.15, dark: false },
    { angle: -1.24, w: R * 0.36, h: R * 1.22, d: R * 0.22, tilt: 0.15, dark: false },
    // Pontas posteriores mantendo o volume 360° da coroa
    { angle: 2.02, w: R * 0.38, h: R * 0.96, d: R * 0.21, tilt: 0.12, dark: true },
    { angle: -2.02, w: R * 0.38, h: R * 0.96, d: R * 0.21, tilt: 0.12, dark: true },
    { angle: Math.PI, w: R * 0.44, h: R * 1.06, d: R * 0.22, tilt: 0.1, dark: false },
  ];

  for (const sp of majorSpireSpecs) {
    const geo = createCrystalPrismGeometry({
      width: sp.w,
      height: sp.h,
      depth: sp.d,
      sides: 6,
      tipRatio: 0.62,
      rootDrop: R * 0.12,
      topWidthScale: 0.84,
      baseColor: sp.dark ? cDeepNavy : cSapphire,
      midColor: sp.dark ? cSapphire : cRoyal,
      tipColor: sp.dark ? cRoyal : cIce,
    });
    const mesh = new THREE.Mesh(geo, sp.dark ? darkCrystalMat : crystalGradMat);
    const sinA = Math.sin(sp.angle);
    const cosA = Math.cos(sp.angle);
    mesh.position.set(sinA * R * 1.01, R * 0.04, cosA * R * 1.01);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = sp.angle;
    mesh.rotation.x = sp.tilt;
    mesh.castShadow = true;
    crown.add(mesh);
  }

  // 4. Pequenos cristais verticais adicionais em tom azul-claro e safira intercalando as pontas maiores
  const miniCount = 20;
  const lightMiniGeo = createCrystalPrismGeometry({
    width: R * 0.185,
    height: R * 0.56,
    depth: R * 0.145,
    sides: 6,
    tipRatio: 0.74,
    rootDrop: R * 0.11,
    topWidthScale: 0.9,
    baseColor: cRoyal,
    midColor: cAzure,
    tipColor: cIce,
  });
  const darkMiniGeo = createCrystalPrismGeometry({
    width: R * 0.165,
    height: R * 0.48,
    depth: R * 0.135,
    sides: 6,
    tipRatio: 0.72,
    rootDrop: R * 0.09,
    topWidthScale: 0.88,
    baseColor: cDeepNavy,
    midColor: cSapphire,
    tipColor: cAzure,
  });

  for (let i = 0; i < miniCount; i++) {
    const a = (i / miniCount) * Math.PI * 2;
    // Evita cobrir a face frontal da grande gema central
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.24) continue;
    const isLight = i % 2 === 1;
    const mini = new THREE.Mesh(
      isLight ? lightMiniGeo : darkMiniGeo,
      isLight ? crystalGradMat : darkCrystalMat
    );
    const sinA = Math.sin(a);
    const cosA = Math.cos(a);
    const radiusOut = isLight ? R * 1.08 : R * 1.04;
    const hScale = 0.88 + ((i * 7) % 5) * 0.075;
    mini.scale.set(1, hScale, 1);
    mini.position.set(sinA * radiusOut, -R * 0.01, cosA * radiusOut);
    mini.rotation.order = 'YXZ';
    mini.rotation.y = a;
    mini.rotation.x = isLight ? 0.14 : 0.08;
    mini.castShadow = true;
    crown.add(mini);
  }

  return crown;
}

/** Cria uma coroa real esculpida com arcos, florões chanfrados e gemas multifacetadas */
function buildOrnateCrownGroup(
  item: ClothingItem,
  mat: THREE.Material,
  trimMat: THREE.Material,
  baseRadius: number
): THREE.Group {
  const idLower = (item.id || '').toLowerCase();
  const isBlackRedDiamond =
    idLower.includes('negra') || idLower.includes('diamantes');

  if (isBlackRedDiamond) {
    return buildDarkFantasyDiamondCrown(baseRadius);
  }

  const isBlueCrystal =
    idLower.includes('cristal') ||
    idLower.includes('crystal') ||
    idLower.includes('azul') ||
    (item.threeSpec?.finish === 'crystal' &&
      !idLower.includes('2023') &&
      !idLower.includes('2024') &&
      !idLower.includes('2025') &&
      !idLower.includes('2026'));

  if (isBlueCrystal) {
    return buildBlueCrystalCrownGroup(baseRadius);
  }

  const crown = new THREE.Group();
  const yearVariant = idLower.includes('2026')
    ? 4
    : idLower.includes('2025')
      ? 3
      : idLower.includes('2024')
        ? 2
        : 1;

  const frameMat: THREE.Material = trimMat;
  const gemMat: THREE.Material = mat;

  // Anel principal chanfrado (base dupla)
  const band = new THREE.Mesh(new THREE.TorusGeometry(baseRadius, baseRadius * 0.13, 12, 32), frameMat);
  band.rotation.x = Math.PI / 2;
  band.castShadow = true;
  crown.add(band);

  const upperRing = new THREE.Mesh(
    new THREE.TorusGeometry(baseRadius * 1.04, baseRadius * 0.065, 10, 32),
    frameMat
  );
  upperRing.rotation.x = Math.PI / 2;
  upperRing.position.y = baseRadius * 0.16;
  crown.add(upperRing);

  // Forro interno de veludo real
  const velvetMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(item.secondaryColor || '#6D1431'),
    roughness: 0.85,
    sheen: 1,
    sheenColor: new THREE.Color(item.accentColor || '#FDE68A'),
  });
  const velvetCap = new THREE.Mesh(
    new THREE.SphereGeometry(baseRadius * 0.84, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.45),
    velvetMat
  );
  velvetCap.position.y = baseRadius * 0.05;
  crown.add(velvetCap);

  // Florões / pontas chanfradas em extrusão ao redor da coroa
  const spireCount = 6 + (yearVariant % 3) * 2;
  const spireShape = new THREE.Shape();
  spireShape.moveTo(-baseRadius * 0.12, 0);
  spireShape.lineTo(0, baseRadius * (0.48 + yearVariant * 0.04));
  spireShape.lineTo(baseRadius * 0.12, 0);
  spireShape.closePath();
  const spireGeo = new THREE.ExtrudeGeometry(spireShape, {
    depth: baseRadius * 0.045,
    bevelEnabled: true,
    bevelThickness: baseRadius * 0.015,
    bevelSize: baseRadius * 0.014,
    bevelSegments: 2,
  });
  spireGeo.center();

  for (let i = 0; i < spireCount; i++) {
    const a = (i / spireCount) * Math.PI * 2;
    const isMajor = i % 2 === 0;
    const spire = new THREE.Mesh(spireGeo, frameMat);
    const sScale = isMajor ? 1.15 : 0.78;
    spire.scale.set(sScale, sScale, sScale);
    spire.position.set(
      Math.cos(a) * baseRadius * 0.99,
      baseRadius * (isMajor ? 0.34 : 0.26),
      Math.sin(a) * baseRadius * 0.99
    );
    spire.lookAt(Math.cos(a) * 4, spire.position.y, Math.sin(a) * 4);
    crown.add(spire);

    // Gema/diamante facetado na ponta e no cinturão frontal
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(baseRadius * (isMajor ? 0.135 : 0.095), 0),
      gemMat
    );
    gem.position.set(
      Math.cos(a) * baseRadius * 1.03,
      baseRadius * (isMajor ? 0.58 : 0.09),
      Math.sin(a) * baseRadius * 1.03
    );
    crown.add(gem);
  }

  // Arcos imperiais cruzados e orbe/diamante superior
  if (yearVariant >= 2) {
    const archCount = yearVariant >= 4 ? 4 : 2;
    for (let k = 0; k < archCount; k++) {
      const arch = new THREE.Mesh(
        new THREE.TorusGeometry(baseRadius * 0.92, baseRadius * 0.045, 8, 22, Math.PI),
        frameMat
      );
      arch.rotation.y = (k / archCount) * Math.PI;
      arch.position.y = baseRadius * 0.2;
      crown.add(arch);
    }
    const apexOrb = new THREE.Mesh(
      new THREE.OctahedronGeometry(baseRadius * 0.21, 1),
      gemMat
    );
    apexOrb.position.y = baseRadius * 1.18;
    crown.add(apexOrb);
  }

  return crown;
}

function makeGarmentMat(item: ClothingItem, useSecondary = false): THREE.MeshPhysicalMaterial {
  return createFashionMaterial({
    color: useSecondary ? item.secondaryColor || item.swatchColor : item.swatchColor,
    secondaryColor: item.secondaryColor || item.swatchColor,
    accentColor: item.accentColor || '#D4AF37',
    pattern: item.pattern || 'solid',
    finish: item.threeSpec?.finish || 'cotton',
    emissiveIntensity: item.threeSpec?.emissiveIntensity ?? (item.isLegendary ? 0.35 : 0),
  });
}

function makeTrimMat(item: ClothingItem): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(item.accentColor || '#D4AF37'),
    roughness: 0.16,
    metalness: 0.92,
    clearcoat: 0.65,
    clearcoatRoughness: 0.15,
    emissive: new THREE.Color(item.accentColor || '#D4AF37'),
    emissiveIntensity: item.isLegendary ? 0.35 : 0.05,
  });
}

const _invRootMat = new THREE.Matrix4();
const _relMat = new THREE.Matrix4();
const _syncPos = new THREE.Vector3();
const _syncQuat = new THREE.Quaternion();
const _syncScale = new THREE.Vector3();

type ClothingSlotCategory = Exclude<ClothingCategory, 'cabelo'>;

const CLOTHING_SLOT_CATEGORIES: readonly ClothingSlotCategory[] = [
  'sapatos',
  'calcas',
  'vestidos',
  'blusas',
  'casacos',
  'acessorios',
];

export interface AvatarAttachmentTargets {
  root: THREE.Object3D;
  head: THREE.Object3D;
  eyes: THREE.Object3D;
  neck: THREE.Object3D;
  pelvis: THREE.Object3D;
  torso: THREE.Object3D;
  leftUpperArm: THREE.Object3D;
  rightUpperArm: THREE.Object3D;
  leftForearm: THREE.Object3D;
  rightForearm: THREE.Object3D;
  leftThigh: THREE.Object3D;
  rightThigh: THREE.Object3D;
  leftCalf: THREE.Object3D;
  rightCalf: THREE.Object3D;
  leftFoot: THREE.Object3D;
  rightFoot: THREE.Object3D;
  handR: THREE.Object3D;
  wristL: THREE.Object3D;
  wristR: THREE.Object3D;
}

/**
 * Hierarquia Three.js unificada por nós pai-filho para MeDollStudio e Viewports 3D:
 * - rootGroup -> [ baseNode, clothingNode (com sub-nós por categoria), hairNode ]
 */
export interface AvatarAssemblyGroup {
  rootGroup: THREE.Group;
  baseNode: THREE.Group;
  clothingNode: THREE.Group;
  hairNode: THREE.Group;
  clothingSlots: Record<ClothingSlotCategory, THREE.Group>;
  metrics: AvatarRigMetrics;
  targets: AvatarAttachmentTargets;
  proceduralRig?: Avatar3DRig;
  gltfResult?: LoadedAvatarGLTFResult;
  syncTargets: Array<{ follower: THREE.Group; target: THREE.Object3D }>;
  dispose: () => void;
}

function buildTargetsFromLoadedModel(loaded: {
  gltfResult?: LoadedAvatarGLTFResult;
  proceduralRig?: Avatar3DRig;
  root?: THREE.Group;
  sockets: Avatar3DRig['sockets'];
}): AvatarAttachmentTargets {
  if (loaded.proceduralRig) {
    const r = loaded.proceduralRig;
    return {
      root: r.root,
      head: r.sockets.head,
      eyes: r.sockets.eyes,
      neck: r.sockets.neck,
      pelvis: r.sockets.pelvis,
      torso: r.torso,
      leftUpperArm: r.leftUpperArm,
      rightUpperArm: r.rightUpperArm,
      leftForearm: r.leftForearm,
      rightForearm: r.rightForearm,
      leftThigh: r.leftThigh,
      rightThigh: r.rightThigh,
      leftCalf: r.leftCalf,
      rightCalf: r.rightCalf,
      leftFoot: r.sockets.leftFoot,
      rightFoot: r.sockets.rightFoot,
      handR: r.sockets.handR,
      wristL: r.sockets.wristL,
      wristR: r.sockets.wristR,
    };
  }

  const s = loaded.sockets;
  const b = loaded.gltfResult?.bones ?? {};
  return {
    root: loaded.root ?? loaded.gltfResult?.root ?? s.pelvis,
    head: s.head,
    eyes: s.eyes,
    neck: s.neck,
    pelvis: s.pelvis,
    torso: b.spine ?? s.waist,
    leftUpperArm: b.leftUpperArm ?? s.wristL,
    rightUpperArm: b.rightUpperArm ?? s.wristR,
    leftForearm: b.leftForearm ?? s.wristL,
    rightForearm: b.rightForearm ?? s.wristR,
    leftThigh: b.leftThigh ?? s.pelvis,
    rightThigh: b.rightThigh ?? s.pelvis,
    leftCalf: b.leftCalf ?? s.leftFoot,
    rightCalf: b.rightCalf ?? s.rightFoot,
    leftFoot: s.leftFoot,
    rightFoot: s.rightFoot,
    handR: s.handR,
    wristL: s.wristL,
    wristR: s.wristR,
  };
}

/**
 * Cria o Group Three.js raiz que gerencia o avatar base, as malhas de roupa e o cabelo como nós pai-filho.
 */
export function createAvatarAssemblyGroup(loaded: {
  gltfResult?: LoadedAvatarGLTFResult;
  proceduralRig?: Avatar3DRig;
  root: THREE.Group;
  sockets: Avatar3DRig['sockets'];
  metrics: AvatarRigMetrics;
}): AvatarAssemblyGroup {
  const rootGroup = new THREE.Group();
  rootGroup.name = 'MeDoll_AvatarAssemblyRoot';

  const baseNode = new THREE.Group();
  baseNode.name = 'AvatarBaseNode';
  baseNode.add(loaded.root);

  const clothingNode = new THREE.Group();
  clothingNode.name = 'AvatarClothingNode';

  const clothingSlots = {} as Record<ClothingSlotCategory, THREE.Group>;
  for (const cat of CLOTHING_SLOT_CATEGORIES) {
    const slotGrp = new THREE.Group();
    slotGrp.name = `ClothingSlot_${cat}`;
    clothingSlots[cat] = slotGrp;
    clothingNode.add(slotGrp);
  }

  const hairNode = new THREE.Group();
  hairNode.name = 'AvatarHairNode';

  rootGroup.add(baseNode, clothingNode, hairNode);

  const targets = buildTargetsFromLoadedModel(loaded);
  const syncTargets: Array<{ follower: THREE.Group; target: THREE.Object3D }> = [];

  const assembly: AvatarAssemblyGroup = {
    rootGroup,
    baseNode,
    clothingNode,
    hairNode,
    clothingSlots,
    metrics: loaded.metrics,
    targets,
    proceduralRig: loaded.proceduralRig,
    gltfResult: loaded.gltfResult,
    syncTargets,
    dispose: () => {
      syncTargets.length = 0;
      disposeObject3D(clothingNode);
      disposeObject3D(hairNode);
      if (loaded.gltfResult) {
        loaded.gltfResult.dispose();
      } else {
        disposeObject3D(baseNode);
      }
      rootGroup.removeFromParent();
    },
  };

  return assembly;
}

/**
 * Sincroniza as matrizes dos nós filhos de roupa e cabelo com os ossos/soquetes animados do avatar base
 * usando objetos scratch em escopo de módulo (zero alocação de memória no loop de renderização).
 */
export function syncAvatarAssemblyTransforms(assembly: AvatarAssemblyGroup): void {
  assembly.rootGroup.updateMatrixWorld(true);
  _invRootMat.copy(assembly.rootGroup.matrixWorld).invert();

  for (let i = 0; i < assembly.syncTargets.length; i++) {
    const { follower, target } = assembly.syncTargets[i];
    _relMat.multiplyMatrices(_invRootMat, target.matrixWorld);
    _relMat.decompose(_syncPos, _syncQuat, _syncScale);
    follower.position.copy(_syncPos);
    follower.quaternion.copy(_syncQuat);
  }
}

/**
 * Atualiza os nós filhos de cabelo e vestuário dentro de um AvatarAssemblyGroup mantendo o avatar base intacto.
 */
export function updateAvatarAssemblyEquipment(
  assembly: AvatarAssemblyGroup,
  equipped: EquippedOutfit,
  catalog: ClothingItem[]
): void {
  // Limpa nós anteriores de cabelo e vestuário com descarte limpo de GPU
  while (assembly.hairNode.children.length > 0) {
    const child = assembly.hairNode.children[0];
    assembly.hairNode.remove(child);
    disposeObject3D(child);
  }
  for (const cat of CLOTHING_SLOT_CATEGORIES) {
    const slotGrp = assembly.clothingSlots[cat];
    while (slotGrp.children.length > 0) {
      const child = slotGrp.children[0];
      slotGrp.remove(child);
      disposeObject3D(child);
    }
  }
  assembly.syncTargets.length = 0;

  // Mapeia sub-grupos seguidores por (categoria, alvo esquelético) dentro de clothingNode
  const followerBySlotTarget = new Map<string, THREE.Group>();
  const getFollowerFor = (category: ClothingSlotCategory, target: THREE.Object3D): THREE.Group => {
    const key = `${category}:${target.uuid}`;
    let follower = followerBySlotTarget.get(key);
    if (!follower) {
      follower = new THREE.Group();
      follower.name = `Node_${category}_${target.name || 'socket'}`;
      assembly.clothingSlots[category].add(follower);
      assembly.syncTargets.push({ follower, target });
      followerBySlotTarget.set(key, follower);
    }
    return follower;
  };

  attachOutfitNodes({
    metrics: assembly.metrics,
    targets: assembly.targets,
    equipped,
    catalog,
    attachHair: (hairObj) => {
      assembly.hairNode.add(hairObj);
      assembly.syncTargets.push({ follower: assembly.hairNode, target: assembly.targets.head });
    },
    attachClothing: (category, target, obj) => {
      getFollowerFor(category, target).add(obj);
    },
  });

  syncAvatarAssemblyTransforms(assembly);
}

/**
 * Remove todas as roupas e cabelos acoplados anteriormente ao esqueleto 3D com descarte de GPU.
 */
export function clearAvatarClothing3D(rig: Avatar3DRig): void {
  for (const part of rig.attachedParts) {
    part.parent?.remove(part);
    disposeObject3D(part);
  }
  rig.attachedParts.length = 0;
}

/**
 * Modela e acopla todas as peças equipadas perfeitamente sobre o novo corpo 3D estilizado (masculino e feminino).
 */
export function attachClothingAndHair3D(
  rig: Avatar3DRig,
  equipped: EquippedOutfit,
  catalog: ClothingItem[]
): void {
  clearAvatarClothing3D(rig);
  const targets = buildTargetsFromLoadedModel({
    proceduralRig: rig,
    sockets: rig.sockets,
  });
  attachOutfitNodes({
    metrics: rig.metrics,
    targets,
    equipped,
    catalog,
    attachHair: (hairObj) => {
      targets.head.add(hairObj);
      rig.attachedParts.push(hairObj);
    },
    attachClothing: (_category, target, obj) => {
      target.add(obj);
      rig.attachedParts.push(obj);
    },
  });
}

function attachOutfitNodes(params: {
  metrics: AvatarRigMetrics;
  targets: AvatarAttachmentTargets;
  equipped: EquippedOutfit;
  catalog: ClothingItem[];
  attachHair: (hairObj: THREE.Object3D) => void;
  attachClothing: (
    category: ClothingSlotCategory,
    target: THREE.Object3D,
    obj: THREE.Object3D
  ) => void;
}): void {
  const { metrics: m, targets, equipped, catalog, attachHair, attachClothing } = params;
  const isMale = m.gender === 'masculino';
  const byId = new Map(catalog.map((c) => [c.id, c]));

  // 1. Cabelo (usa cabelo base padrão idêntico ao 2D quando nenhuma peça de cabelo está equipada)
  const hairItem = equipped.cabelo ? byId.get(equipped.cabelo) : undefined;
  const resolvedHairItem: ClothingItem = hairItem ?? {
    id: '__default_base_hair__',
    name: 'Cabelo Base',
    brand: 'Nocturne Vale Club',
    category: 'cabelo',
    price: 0,
    zIndex: 50,
    gender: isMale ? 'masculino' : 'feminino',
    genderStyle: isMale ? 'masculino' : 'feminino',
    itemClass: 'am',
    swatchColor: isMale ? '#332119' : '#35231B',
    secondaryColor: isMale ? '#5B3F31' : '#614436',
    accentColor: '#2A1B15',
    pattern: 'solid',
    description: '',
    threeSpec: {
      hairSilhouette: isMale ? 'base_swept' : 'base_chignon',
      finish: 'cotton',
      highlightColor: isMale ? '#5B3F31' : '#614436',
      volumeScale: 1.0,
      lengthScale: 1.0,
    },
  };
  const hairGrp = buildHairGroup(resolvedHairItem, m.headRadius, m.headHalfH, m.gender);
  attachHair(hairGrp);

  // 2. Sapatos estilizados orgânicos (6 silhuetas reais: tênis, bota, salto, sandália, oxford, mocassim)
  const shoeItem = equipped.sapatos ? byId.get(equipped.sapatos) : undefined;
  if (shoeItem) {
    const mat = makeGarmentMat(shoeItem);
    const secMat = makeGarmentMat(shoeItem, true);
    const trimMat = makeTrimMat(shoeItem);
    const sil: Garment3DSilhouette = shoeItem.threeSpec?.garmentSilhouette || 'shoe_sneakers';
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f5f8, roughness: 0.42 });
    const darkDetailMat = new THREE.MeshStandardMaterial({ color: 0x1c1e26, roughness: 0.55 });

    const buildShoeSide = (side: -1 | 1) => {
      const sg = new THREE.Group();
      const ankleR = (m.gender === 'masculino' ? 0.0565 : m.gender === 'neutro' ? 0.0585 : 0.0605) * 0.46;

      const sole = new THREE.Mesh(
        createSculptedSoleGeometry(0.086, 0.172, sil === 'shoe_sneakers' ? 0.011 : 0.0085),
        sil === 'shoe_sneakers' ? whiteMat : secMat
      );
      sole.position.set(-side * 0.002, -0.035, 0.038);
      sole.castShadow = true;
      sole.receiveShadow = true;
      sg.add(sole);

      if (sil === 'shoe_heels') {
        const vamp = new THREE.Mesh(
          createSculptedBootUpperGeometry({
            side,
            metrics: m,
            shaftHeight: -0.009,
            ankleEase: 0.0052,
            topEase: 0.0042,
            isBoot: false,
            yBot: -0.037,
          }),
          mat
        );
        vamp.material.side = THREE.DoubleSide;
        vamp.castShadow = true;
        sg.add(vamp);

        const strap = new THREE.Mesh(new THREE.TorusGeometry(ankleR + 0.0032, 0.0032, 8, 22), trimMat);
        strap.rotation.x = Math.PI / 2;
        strap.position.set(0, 0.007, -0.005);
        sg.add(strap);

        const stiletto = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0042, 0.032, 12), trimMat);
        stiletto.position.set(0, -0.025, -0.030);
        sg.add(stiletto);
      } else if (sil === 'shoe_sandals') {
        for (const zPos of [0.072, 0.044]) {
          const cross = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.0038, 8, 18, Math.PI), mat);
          cross.position.set(-side * 0.002, -0.028, zPos);
          cross.rotation.y = (zPos > 0.055 ? 0.22 : -0.22) * side;
          sg.add(cross);
        }
        const heelCup = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.029, 0.026, 16, 1, true, Math.PI * 0.5, Math.PI), mat);
        heelCup.material.side = THREE.DoubleSide;
        heelCup.position.set(0, -0.020, -0.015);
        const strap = new THREE.Mesh(new THREE.TorusGeometry(ankleR + 0.003, 0.0032, 8, 22), mat);
        strap.rotation.x = Math.PI / 2;
        strap.position.set(0, 0.006, -0.006);
        const heel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.007, 0.024, 12), secMat);
        heel.position.set(0, -0.029, -0.026);
        sg.add(heelCup, strap, heel);
      } else if (sil === 'shoe_boots') {
        const bootMesh = new THREE.Mesh(
          createSculptedBootUpperGeometry({
            side,
            metrics: m,
            shaftHeight: 0.165,
            ankleEase: 0.0085,
            topEase: 0.0072,
            isBoot: true,
            yBot: -0.037,
          }),
          mat
        );
        bootMesh.material.side = THREE.DoubleSide;
        bootMesh.castShadow = true;
        bootMesh.receiveShadow = true;
        sg.add(bootMesh);

        const collarBand = new THREE.Mesh(new THREE.TorusGeometry(ankleR + 0.014, 0.0045, 8, 22), secMat);
        collarBand.rotation.x = Math.PI / 2;
        collarBand.position.set(0, 0.158, -0.004);
        const ankleBelt = new THREE.Mesh(new THREE.TorusGeometry(ankleR + 0.0075, 0.0038, 8, 22), trimMat);
        ankleBelt.rotation.x = Math.PI / 2;
        ankleBelt.position.set(0, 0.016, 0.002);
        const heelBlock = new THREE.Mesh(createSculptedSoleGeometry(0.068, 0.066, 0.012), secMat);
        heelBlock.position.set(-side * 0.002, -0.034, -0.016);
        sg.add(collarBand, ankleBelt, heelBlock);
      } else if (sil === 'shoe_oxford' || sil === 'shoe_loafers') {
        const dressUpper = new THREE.Mesh(
          createSculptedBootUpperGeometry({
            side,
            metrics: m,
            shaftHeight: sil === 'shoe_oxford' ? 0.022 : 0.014,
            ankleEase: 0.0062,
            topEase: 0.0052,
            isBoot: false,
            yBot: -0.037,
          }),
          mat
        );
        dressUpper.material.side = THREE.DoubleSide;
        dressUpper.castShadow = true;
        sg.add(dressUpper);

        const heelBlock = new THREE.Mesh(createSculptedSoleGeometry(0.064, 0.056, 0.009), secMat);
        heelBlock.position.set(-side * 0.002, -0.035, -0.016);
        sg.add(heelBlock);

        if (sil === 'shoe_oxford') {
          for (let l = 0; l < 3; l++) {
            const lace = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.034, 8), darkDetailMat);
            lace.rotation.z = Math.PI / 2;
            lace.position.set(0, -0.009 + l * 0.0065, 0.062 - l * 0.010);
            sg.add(lace);
          }
        } else {
          // Mocassim: tira clássica sobre o peito do pé + detalhe horsebit metálico
          const pennyStrap = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.007, 0.018), secMat);
          pennyStrap.position.set(0, -0.004, 0.054);
          pennyStrap.rotation.x = -0.32;
          const horsebit = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0028, 8, 16), trimMat);
          horsebit.rotation.x = Math.PI / 2 - 0.32;
          horsebit.scale.set(1.4, 0.7, 1);
          horsebit.position.set(0, -0.001, 0.057);
          sg.add(pennyStrap, horsebit);
        }
      } else {
        const sneakerUpper = new THREE.Mesh(
          createSculptedBootUpperGeometry({
            side,
            metrics: m,
            shaftHeight: 0.046,
            ankleEase: 0.0076,
            topEase: 0.0062,
            isBoot: false,
            yBot: -0.037,
          }),
          mat
        );
        sneakerUpper.material.side = THREE.DoubleSide;
        sneakerUpper.castShadow = true;
        sg.add(sneakerUpper);

        const anklePad = new THREE.Mesh(new THREE.TorusGeometry(ankleR + 0.0065, 0.0065, 8, 20), secMat);
        anklePad.rotation.x = Math.PI / 2;
        anklePad.position.set(0, 0.042, -0.004);
        sg.add(anklePad);

        const tongue = new THREE.Mesh(new THREE.CapsuleGeometry(0.015, 0.030, 6, 10), secMat);
        tongue.scale.set(1.25, 1.0, 0.42);
        tongue.position.set(0, 0.022, 0.042);
        tongue.rotation.x = -0.35;
        sg.add(tongue);

        for (let l = 0; l < 4; l++) {
          const lace = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, 0.044, 8), whiteMat);
          lace.rotation.z = Math.PI / 2;
          lace.position.set(0, -0.004 + l * 0.009, 0.078 - l * 0.011);
          sg.add(lace);
        }
      }

      if (shoeItem.threeSpec?.metallicTrim && sil !== 'shoe_sneakers' && sil !== 'shoe_loafers') {
        const buckle = new THREE.Mesh(createBeveledBuckleGeometry(0.024, 0.015, 0.005), trimMat);
        buckle.rotation.x = -0.35;
        buckle.position.set(0, 0.008, 0.054);
        sg.add(buckle);
      }
      return sg;
    };

    attachClothing('sapatos', targets.leftFoot, buildShoeSide(-1));
    attachClothing('sapatos', targets.rightFoot, buildShoeSide(1));
  }

  // 3. Calças, Shorts & Saias conformais ao quadril/coxa com passadores, braguilha, vincos e bolsos 3D
  const bottomItem = equipped.calcas ? byId.get(equipped.calcas) : undefined;
  const dressItem = equipped.vestidos ? byId.get(equipped.vestidos) : undefined;

  if (bottomItem && !dressItem) {
    const mat = makeGarmentMat(bottomItem);
    const secMat = makeGarmentMat(bottomItem, true);
    const trimMat = makeTrimMat(bottomItem);
    const sil: Garment3DSilhouette = bottomItem.threeSpec?.garmentSilhouette || 'pants_tailored';
    const isSkirt = sil === 'skirt_mini' || sil === 'skirt_midi' || sil === 'skirt_pleated';

    const waistGeo = createConformalPelvisGarmentGeometry({
      metrics: m,
      yStart: -0.020,
      yEnd: 0.088,
      rows: 16,
      segR: 36,
      offsetAt: (v) => THREE.MathUtils.lerp(0.0064, 0.0054, v),
      foldAmplitude: 0.0012,
      worldUvScale: 0.42,
    });
    const waistBand = new THREE.Mesh(waistGeo, mat);
    waistBand.material.side = THREE.DoubleSide;
    waistBand.castShadow = true;
    waistBand.receiveShadow = true;
    attachClothing('calcas', targets.pelvis, waistBand);

    const beltGeo = createConformalPelvisGarmentGeometry({
      metrics: m,
      yStart: 0.072,
      yEnd: 0.094,
      rows: 6,
      segR: 36,
      offsetAt: () => 0.0094,
      foldAmplitude: 0.0002,
      worldUvScale: 0.42,
    });
    const belt = new THREE.Mesh(beltGeo, isSkirt ? trimMat : secMat);
    attachClothing('calcas', targets.pelvis, belt);

    // Passadores de cinto ao redor do cós + fivela anatômica
    for (const loopAngle of [-0.65, 0.65, -1.75, 1.75, Math.PI]) {
      const lPt = samplePelvisBodyPoint(0.083, loopAngle, m, 0.0112);
      const loopMesh = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.026, 0.006), mat);
      loopMesh.position.copy(lPt);
      loopMesh.rotation.y = loopAngle;
      attachClothing('calcas', targets.pelvis, loopMesh);
    }

    const waistFrontZ = samplePelvisBodyPoint(0.083, 0, m, 0.012).z;
    const buckle = new THREE.Mesh(createBeveledBuckleGeometry(0.030, 0.024, 0.006), trimMat);
    buckle.position.set(0, 0.083, waistFrontZ);
    attachClothing('calcas', targets.pelvis, buckle);

    if (!isSkirt) {
      // Costura da braguilha frontal + botões metálicos laterais dos bolsos
      const flyCurve = new THREE.CatmullRomCurve3([
        samplePelvisBodyPoint(0.068, 0.02, m, 0.0085),
        samplePelvisBodyPoint(0.032, 0.02, m, 0.0092),
        samplePelvisBodyPoint(-0.006, 0.01, m, 0.0085),
      ]);
      const flySeam = new THREE.Mesh(new THREE.TubeGeometry(flyCurve, 10, 0.0024, 6, false), secMat);
      attachClothing('calcas', targets.pelvis, flySeam);
    }

    if (isSkirt) {
      const skirtH = sil === 'skirt_mini' ? 0.25 : sil === 'skirt_pleated' ? 0.27 : 0.44;
      const skirtFlare = sil === 'skirt_pleated' ? 1.68 : sil === 'skirt_midi' ? 1.44 : 1.28;
      const pleatD = sil === 'skirt_pleated' ? 0.015 : 0.006;
      const skirtGeo = createConformalSkirtGeometry({
        metrics: m,
        yTop: 0.082,
        yBottom: 0.082 - skirtH,
        waistOffset: 0.0066,
        bottomRadiusX: m.hipW * skirtFlare,
        bottomZScale: 0.78,
        pleatDepth: pleatD,
        pleatFreq: sil === 'skirt_pleated' ? 20 : 10,
        heightSegs: 16,
        radialSegs: 44,
        worldUvScale: 0.42,
      });
      const skirt = new THREE.Mesh(skirtGeo, mat);
      skirt.material.side = THREE.DoubleSide;
      skirt.castShadow = true;
      skirt.receiveShadow = true;
      attachClothing('calcas', targets.pelvis, skirt);

      if (sil === 'skirt_pleated') {
        const stripeGeo = createConformalSkirtGeometry({
          metrics: m,
          yTop: 0.082,
          yBottom: 0.082 - skirtH,
          waistOffset: 0.0080,
          bottomRadiusX: m.hipW * skirtFlare + 0.0022,
          bottomZScale: 0.78,
          pleatDepth: pleatD,
          pleatFreq: 20,
          heightSegs: 4,
          radialSegs: 44,
          vStart: 0.89,
          vEnd: 1.0,
          worldUvScale: 0.42,
        });
        const stripe = new THREE.Mesh(stripeGeo, secMat);
        stripe.material.side = THREE.DoubleSide;
        attachClothing('calcas', targets.pelvis, stripe);
      }
    } else {
      const legEase =
        sil === 'pants_wide'
          ? 0.023
          : sil === 'pants_cargo'
            ? 0.0145
            : sil === 'pants_skinny'
              ? 0.0058
              : sil === 'shorts'
                ? 0.0080
                : 0.0105;

      const buildLegCloth = (
        thighSocket: THREE.Object3D,
        calfSocket: THREE.Object3D,
        legSide: -1 | 1
      ) => {
        const thighEnd = sil === 'shorts' ? -m.thighLen * 0.58 : -m.thighLen * 1.04;
        const upperGeo = createConformalLimbGarmentGeometry({
          side: legSide,
          isArm: false,
          metrics: m,
          yStart: 0.014,
          yEnd: thighEnd,
          yPivotOffset: 0,
          rows: 16,
          segR: 26,
          easeStart: 0.0048,
          easeEnd: sil === 'shorts' ? legEase * 0.95 : legEase,
          foldAmplitude: sil === 'pants_skinny' ? 0.0008 : 0.0018,
          cuffFold: true,
          worldUvScale: 0.42,
        });
        const upper = new THREE.Mesh(upperGeo, mat);
        upper.material.side = THREE.DoubleSide;
        upper.castShadow = true;
        upper.receiveShadow = true;
        attachClothing('calcas', thighSocket, upper);

        if (sil === 'pants_tailored') {
          // Vinco frontal de alfaiataria na coxa
          const creaseCurve = new THREE.CatmullRomCurve3([
            sampleLegBodyPoint(legSide, -0.02, 0, m, 0.008),
            sampleLegBodyPoint(legSide, -m.thighLen * 0.5, 0, m, legEase + 0.003),
            sampleLegBodyPoint(legSide, -m.thighLen * 0.96, 0, m, legEase + 0.003),
          ]);
          const crease = new THREE.Mesh(new THREE.TubeGeometry(creaseCurve, 10, 0.0022, 5, false), secMat);
          attachClothing('calcas', thighSocket, crease);
        }

        if (sil === 'shorts') {
          const shortCuffGeo = createConformalLimbGarmentGeometry({
            side: legSide,
            isArm: false,
            metrics: m,
            yStart: thighEnd + 0.026,
            yEnd: thighEnd,
            yPivotOffset: 0,
            rows: 5,
            segR: 24,
            easeStart: legEase * 1.08,
            easeEnd: legEase * 1.08,
            foldAmplitude: 0.0004,
            worldUvScale: 0.42,
          });
          attachClothing('calcas', thighSocket, new THREE.Mesh(shortCuffGeo, secMat));
        }

        if (sil === 'pants_cargo') {
          const pocketAnchor = sampleLegBodyPoint(legSide, -m.thighLen * 0.54, legSide * Math.PI * 0.5, m, legEase + 0.004);
          const pocket = new THREE.Mesh(createPocketFlapGeometry(0.054, 0.084, 0.015), secMat);
          pocket.rotation.y = legSide * (Math.PI / 2);
          pocket.position.copy(pocketAnchor);
          attachClothing('calcas', thighSocket, pocket);

          const pBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.005, 10), trimMat);
          pBtn.rotation.z = Math.PI / 2;
          pBtn.position.set(pocketAnchor.x + legSide * 0.009, pocketAnchor.y + 0.022, pocketAnchor.z);
          attachClothing('calcas', thighSocket, pBtn);
        }

        if (sil !== 'shorts') {
          const lowerGeo = createConformalLimbGarmentGeometry({
            side: legSide,
            isArm: false,
            metrics: m,
            yStart: -m.thighLen * 0.96,
            yEnd: -(m.thighLen + m.calfLen * 0.95),
            yPivotOffset: -m.thighLen,
            rows: 16,
            segR: 24,
            easeStart: legEase,
            easeEnd: sil === 'pants_wide' ? legEase * 1.45 : legEase * 0.85,
            foldAmplitude: sil === 'pants_skinny' ? 0.0008 : 0.0016,
            cuffFold: true,
            worldUvScale: 0.42,
          });
          const lower = new THREE.Mesh(lowerGeo, mat);
          lower.material.side = THREE.DoubleSide;
          lower.castShadow = true;
          lower.receiveShadow = true;
          attachClothing('calcas', calfSocket, lower);

          if (sil === 'pants_tailored') {
            const cuffGeo = createConformalLimbGarmentGeometry({
              side: legSide,
              isArm: false,
              metrics: m,
              yStart: -(m.thighLen + m.calfLen * 0.86),
              yEnd: -(m.thighLen + m.calfLen * 0.95),
              yPivotOffset: -m.thighLen,
              rows: 5,
              segR: 22,
              easeStart: legEase * 0.98,
              easeEnd: legEase * 0.98,
              foldAmplitude: 0.0004,
            });
            attachClothing('calcas', calfSocket, new THREE.Mesh(cuffGeo, secMat));
          }
        }
      };

      buildLegCloth(targets.leftThigh, targets.leftCalf, -1);
      buildLegCloth(targets.rightThigh, targets.rightCalf, 1);
    }
  }

  // 4. Vestidos conformais com corpete/decote esculpido ao torso e saia fluida sem clipping
  if (dressItem) {
    const mat = makeGarmentMat(dressItem);
    const secMat = makeGarmentMat(dressItem, true);
    const trimMat = makeTrimMat(dressItem);
    const sil: Garment3DSilhouette = dressItem.threeSpec?.garmentSilhouette || 'dress_aline';
    const lenScale = dressItem.threeSpec?.lengthScale ?? 1.0;

    const dressNecklineAt = (angle: number): number => {
      const absSin = Math.abs(Math.sin(angle));
      const frontC = Math.max(0, Math.cos(angle));
      const backC = Math.max(0, -Math.cos(angle));
      if (sil === 'dress_blazer') {
        const centerDip = Math.exp(-Math.pow(absSin / 0.34, 2));
        return m.torsoH * (0.94 - 0.22 * frontC * centerDip - 0.04 * backC);
      }
      if (sil === 'dress_mini_party') {
        return m.torsoH * (0.63 + 0.08 * frontC);
      }
      if (sil === 'dress_slip') {
        const cowl = Math.exp(-Math.pow(absSin / 0.32, 2));
        return m.torsoH * (0.66 - 0.06 * frontC * cowl - 0.08 * backC);
      }
      const centerDip = Math.exp(-Math.pow(absSin / 0.22, 2));
      const bustPeak = Math.exp(-Math.pow((absSin - 0.45) / 0.28, 2));
      return m.torsoH * (0.60 + 0.14 * frontC * bustPeak - 0.07 * frontC * centerDip);
    };

    const bodiceGeo = createConformalTorsoGarmentGeometry({
      metrics: m,
      yStart: -0.02,
      yEnd: m.torsoH * 0.88,
      yEndAt: dressNecklineAt,
      rows: 18,
      segR: 36,
      offsetAt: () => 0.0058,
      foldAmplitude: 0.0018,
      worldUvScale: 0.45,
    });
    const bodice = new THREE.Mesh(bodiceGeo, mat);
    bodice.material.side = THREE.DoubleSide;
    bodice.castShadow = true;
    bodice.receiveShadow = true;
    attachClothing('vestidos', targets.torso, bodice);

    if (sil === 'dress_ballgown' || sil === 'dress_aline' || sil === 'dress_slip') {
      const strapR = sil === 'dress_slip' ? 0.0028 : 0.0048;
      for (const side of [-1, 1]) {
        const strap = new THREE.Mesh(
          new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([
              sampleTorsoBodyPoint(m.torsoH * 0.70, side * 0.46, m, 0.0065),
              sampleTorsoBodyPoint(m.torsoH * 0.82, side * 0.62, m, 0.0070),
              sampleTorsoBodyPoint(m.torsoH * 0.88, side * 1.15, m, 0.0070),
              sampleTorsoBodyPoint(m.torsoH * 0.58, side * (Math.PI - 0.50), m, 0.0065),
            ]),
            18,
            strapR,
            8,
            false
          ),
          sil === 'dress_slip' ? trimMat : secMat
        );
        attachClothing('vestidos', targets.torso, strap);
      }
    }

    if (sil === 'dress_ballgown' || sil === 'dress_mermaid') {
      for (const bAngle of [-0.34, -0.14, 0.14, 0.34]) {
        const boneCurve = new THREE.CatmullRomCurve3([
          sampleTorsoBodyPoint(0.03, bAngle, m, 0.008),
          sampleTorsoBodyPoint(m.torsoH * 0.34, bAngle, m, 0.008),
          sampleTorsoBodyPoint(m.torsoH * 0.60, bAngle * 0.9, m, 0.008),
        ]);
        const boning = new THREE.Mesh(new THREE.TubeGeometry(boneCurve, 10, 0.0026, 6, false), secMat);
        attachClothing('vestidos', targets.torso, boning);
      }
    }

    const sashGeo = createConformalTorsoGarmentGeometry({
      metrics: m,
      yStart: -0.004,
      yEnd: 0.034,
      rows: 5,
      segR: 34,
      offsetAt: () => 0.0084,
      foldAmplitude: 0.0003,
    });
    const sash = new THREE.Mesh(sashGeo, trimMat);
    attachClothing('vestidos', targets.torso, sash);

    const broochZ = sampleTorsoBodyPoint(0.016, 0, m, 0.0108).z;
    const brooch = new THREE.Mesh(createBeveledBuckleGeometry(0.026, 0.022, 0.006), trimMat);
    brooch.position.set(0, 0.016, broochZ);
    attachClothing('vestidos', targets.torso, brooch);

    const isLong = sil === 'dress_mermaid' || sil === 'dress_ballgown';
    const skirtH = (isLong ? 0.68 : sil === 'dress_mini_party' ? 0.29 : 0.46) * lenScale;
    const bottomR =
      sil === 'dress_ballgown'
        ? m.hipW * 2.22
        : sil === 'dress_mermaid'
          ? m.hipW * 1.48
          : sil === 'dress_aline'
            ? m.hipW * 1.64
            : m.hipW * 1.26;

    const dressSkirtGeo = createConformalSkirtGeometry({
      metrics: m,
      yTop: 0.086,
      yBottom: 0.086 - skirtH,
      waistOffset: 0.0068,
      bottomRadiusX: bottomR,
      bottomZScale: 0.78,
      pleatDepth: sil === 'dress_ballgown' ? 0.020 : 0.009,
      pleatFreq: sil === 'dress_ballgown' ? 22 : 14,
      heightSegs: 18,
      radialSegs: 44,
      flarePower: sil === 'dress_mermaid' ? 1.45 : 0.82,
      worldUvScale: 0.44,
    });
    const dressSkirt = new THREE.Mesh(dressSkirtGeo, mat);
    dressSkirt.material.side = THREE.DoubleSide;
    dressSkirt.castShadow = true;
    dressSkirt.receiveShadow = true;
    attachClothing('vestidos', targets.pelvis, dressSkirt);

    if (sil === 'dress_blazer') {
      for (const side of [-1, 1]) {
        const lapelAnchor = sampleTorsoBodyPoint(m.torsoH * 0.68, side * 0.36, m, 0.009);
        const lapel = new THREE.Mesh(createBeveledLapelGeometry(0.036, 0.16, 0.009), secMat);
        lapel.position.copy(lapelAnchor);
        lapel.rotation.set(-0.10, side * 0.34, side * 0.14);
        attachClothing('vestidos', targets.torso, lapel);
      }
      for (const { arm, side } of [
        { arm: targets.leftUpperArm, side: -1 as const },
        { arm: targets.rightUpperArm, side: 1 as const },
      ]) {
        const slGeo = createConformalLimbGarmentGeometry({
          side,
          isArm: true,
          metrics: m,
          yStart: 0.018,
          yEnd: -m.upperArmLen,
          yPivotOffset: 0,
          rows: 12,
          segR: 20,
          easeStart: 0.0046,
          easeEnd: 0.0055,
          cuffFold: true,
        });
        const sl = new THREE.Mesh(slGeo, secMat);
        sl.material.side = THREE.DoubleSide;
        attachClothing('vestidos', arm, sl);
      }
    }
  }

  // 5. Blusas & Casacos conformais ao torso orgânico com golas, capuz, zíperes, botões e mangas anatômicas
  const renderUpperGarment = (
    slotCategory: 'blusas' | 'casacos',
    item: ClothingItem,
    layerOffset: number,
    forceOpenLayer: boolean
  ) => {
    const mat = makeGarmentMat(item);
    const secMat = makeGarmentMat(item, true);
    const trimMat = makeTrimMat(item);
    const sil: Garment3DSilhouette =
      item.threeSpec?.garmentSilhouette || (slotCategory === 'casacos' ? 'blazer' : 'silk_shirt');
    const extraEase = (item.threeSpec?.volumeScale ? (item.threeSpec.volumeScale - 1) * 0.03 : 0) + layerOffset * 0.068;

    const isCropped = !forceOpenLayer && (sil === 'cropped' || sil === 'corset');
    const startY = isCropped ? m.torsoH * 0.24 : -0.04;
    const isOuterwear =
      slotCategory === 'casacos' ||
      sil === 'blazer' ||
      sil === 'trench_coat' ||
      sil === 'hoodie' ||
      sil === 'leather_jacket' ||
      sil === 'bomber_jacket' ||
      sil === 'cardigan_wool';
    const isOpenJacket =
      forceOpenLayer ||
      sil === 'leather_jacket' ||
      sil === 'blazer' ||
      sil === 'cardigan_wool';

    const crewNeckYAt = (angle: number): number => {
      const frontC = Math.max(0, Math.cos(angle));
      const centerDip = Math.exp(-Math.pow(Math.sin(angle) / 0.42, 2));
      return m.torsoH * (0.945 - 0.075 * frontC * centerDip - 0.025 * Math.max(0, -Math.cos(angle)));
    };

    const topEndYAt = (angle: number): number => {
      const absSin = Math.abs(Math.sin(angle));
      const frontC = Math.max(0, Math.cos(angle));
      const backC = Math.max(0, -Math.cos(angle));
      const centerDip = Math.exp(-Math.pow(absSin / 0.34, 2));
      if (sil === 'turtleneck') {
        return m.torsoH + 0.034;
      }
      if (sil === 'corset') {
        const narrowDip = Math.exp(-Math.pow(absSin / 0.22, 2));
        const bustPeak = Math.exp(-Math.pow((absSin - 0.45) / 0.28, 2));
        return m.torsoH * (0.60 + 0.14 * frontC * bustPeak - 0.07 * frontC * narrowDip);
      }
      if (sil === 'off_shoulder') {
        return m.torsoH * (0.76 - 0.03 * absSin * absSin);
      }
      if (sil === 'silk_shirt' || sil === 'vest_suit' || sil === 'trench_coat') {
        return m.torsoH * (0.945 - 0.17 * frontC * centerDip - 0.03 * backC);
      }
      return crewNeckYAt(angle);
    };

    const topStartYAt = (angle: number): number => {
      if (sil === 'corset' && !forceOpenLayer) {
        const frontC = Math.max(0, Math.cos(angle));
        const centerDip = Math.exp(-Math.pow(Math.sin(angle) / 0.35, 2));
        return m.torsoH * (0.24 - 0.075 * frontC * centerDip);
      }
      return startY;
    };

    if (isOpenJacket) {
      if (slotCategory === 'blusas') {
        const teeGeo = createConformalTorsoGarmentGeometry({
          metrics: m,
          yStart: -0.038,
          yEnd: m.torsoH * 0.94,
          yEndAt: crewNeckYAt,
          rows: 18,
          segR: 34,
          offsetAt: () => 0.0046,
          foldAmplitude: 0.0014,
          worldUvScale: 0.45,
        });
        const teeMat = new THREE.MeshPhysicalMaterial({
          map: getGraphicTeeTexture(item.secondaryColor || '#1A1C22'),
          roughness: 0.72,
        });
        const teeMesh = new THREE.Mesh(teeGeo, teeMat);
        teeMesh.material.side = THREE.DoubleSide;
        teeMesh.castShadow = true;
        attachClothing(slotCategory, targets.torso, teeMesh);
      }

      const openAngle = sil === 'cardigan_wool' ? 0.46 : 0.68;
      const jacketGeo = createConformalTorsoGarmentGeometry({
        metrics: m,
        yStart: startY,
        yEnd: m.torsoH * 0.95,
        yEndAt: (angle) => m.torsoH * (0.955 - 0.045 * Math.max(0, Math.cos(angle))),
        rows: 20,
        segR: 36,
        offsetAt: () => 0.0115 + extraEase,
        openFrontAngle: openAngle,
        foldAmplitude: sil === 'cardigan_wool' ? 0.0028 : 0.0022,
        worldUvScale: 0.45,
      });
      const jacketMesh = new THREE.Mesh(jacketGeo, mat);
      jacketMesh.material.side = THREE.DoubleSide;
      jacketMesh.castShadow = true;
      attachClothing(slotCategory, targets.torso, jacketMesh);

      if (sil === 'cardigan_wool') {
        // Borda canelada de tricô contínua contornando toda a abertura frontal e gola
        for (const side of [-1, 1]) {
          const placketCurve = new THREE.CatmullRomCurve3([
            sampleTorsoBodyPoint(startY + 0.01, side * openAngle * 0.5, m, 0.0145 + extraEase),
            sampleTorsoBodyPoint(m.torsoH * 0.45, side * openAngle * 0.5, m, 0.0155 + extraEase),
            sampleTorsoBodyPoint(m.torsoH * 0.92, side * openAngle * 0.55, m, 0.0155 + extraEase),
            sampleTorsoBodyPoint(m.torsoH * 0.95, side * Math.PI * 0.75, m, 0.0145 + extraEase),
          ]);
          const ribPlacket = new THREE.Mesh(new THREE.TubeGeometry(placketCurve, 18, 0.0075, 8, false), secMat);
          attachClothing(slotCategory, targets.torso, ribPlacket);

          const pocketAnchor = sampleTorsoBodyPoint(m.torsoH * 0.16, side * 0.48, m, 0.015 + extraEase);
          const patchPocket = new THREE.Mesh(createPocketFlapGeometry(0.044, 0.044, 0.009), secMat);
          patchPocket.position.copy(pocketAnchor);
          patchPocket.rotation.y = side * 0.30;
          attachClothing(slotCategory, targets.torso, patchPocket);
        }
        for (let b = 0; b < 4; b++) {
          const by = m.torsoH * (0.14 + b * 0.16);
          const bPt = sampleTorsoBodyPoint(by, openAngle * 0.5, m, 0.0185 + extraEase);
          const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.0072, 0.0072, 0.006, 12), trimMat);
          btn.rotation.x = Math.PI / 2;
          btn.position.copy(bPt);
          attachClothing(slotCategory, targets.torso, btn);
        }
      } else {
        const collarGeo = createConformalTorsoGarmentGeometry({
          metrics: m,
          yStart: m.torsoH * 0.92,
          yEnd: m.torsoH * 0.985,
          rows: 5,
          segR: 32,
          offsetAt: () => 0.0135 + extraEase * 0.65,
          openFrontAngle: 0.92,
          foldAmplitude: 0.0005,
        });
        const ribCollar = new THREE.Mesh(collarGeo, secMat);
        ribCollar.material.side = THREE.DoubleSide;
        attachClothing(slotCategory, targets.torso, ribCollar);

        for (const side of [-1, 1]) {
          const lapelAnchor = sampleTorsoBodyPoint(m.torsoH * 0.68, side * 0.36, m, 0.0135 + extraEase);
          const lapel = new THREE.Mesh(createBeveledLapelGeometry(0.038, 0.165, 0.009), secMat);
          lapel.position.copy(lapelAnchor);
          lapel.rotation.set(-0.08, side * 0.30, side * 0.14);
          attachClothing(slotCategory, targets.torso, lapel);

          const pocketAnchor = sampleTorsoBodyPoint(m.torsoH * 0.22, side * 0.56, m, 0.0135 + extraEase);
          const pocket = new THREE.Mesh(createPocketFlapGeometry(0.042, 0.038, 0.008), secMat);
          pocket.position.copy(pocketAnchor);
          pocket.rotation.y = side * 0.35;
          attachClothing(slotCategory, targets.torso, pocket);
        }

        if (sil === 'leather_jacket') {
          // Zíper diagonal metálico estilo moto + dragona nos ombros
          const diagZipCurve = new THREE.CatmullRomCurve3([
            sampleTorsoBodyPoint(m.torsoH * 0.06, 0.32, m, 0.0145 + extraEase),
            sampleTorsoBodyPoint(m.torsoH * 0.44, 0.34, m, 0.0155 + extraEase),
            sampleTorsoBodyPoint(m.torsoH * 0.78, 0.42, m, 0.0155 + extraEase),
          ]);
          attachClothing(slotCategory, targets.torso, new THREE.Mesh(new THREE.TubeGeometry(diagZipCurve, 12, 0.0034, 6, false), trimMat));
          for (const side of [-1, 1]) {
            const epPt = sampleTorsoBodyPoint(m.torsoH * 0.90, side * 1.38, m, 0.0145 + extraEase);
            const epaulet = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.008, 0.018), secMat);
            epaulet.position.copy(epPt);
            epaulet.rotation.z = side * -0.18;
            attachClothing(slotCategory, targets.torso, epaulet);
          }
        }
      }
    } else {
      const isBomber = sil === 'bomber_jacket';
      const topGeo = createConformalTorsoGarmentGeometry({
        metrics: m,
        yStart: startY,
        yEnd: m.torsoH * 0.95,
        yStartAt: topStartYAt,
        yEndAt: topEndYAt,
        rows: 20,
        segR: 36,
        offsetAt: (v) => {
          const base = (isOuterwear ? 0.011 : 0.0058) + extraEase;
          if (sil === 'turtleneck' && v > 0.85) {
            return base + 0.0018;
          }
          if (isBomber) {
            return base + Math.sin(v * Math.PI) * 0.007;
          }
          return base;
        },
        foldAmplitude: 0.0020,
        worldUvScale: 0.45,
      });
      const torsoCloth = new THREE.Mesh(topGeo, mat);
      torsoCloth.material.side = THREE.DoubleSide;
      torsoCloth.castShadow = true;
      torsoCloth.receiveShadow = true;
      attachClothing(slotCategory, targets.torso, torsoCloth);

      if (isBomber) {
        const ribHem = new THREE.Mesh(
          createConformalTorsoGarmentGeometry({
            metrics: m,
            yStart: startY,
            yEnd: startY + 0.048,
            rows: 5,
            segR: 34,
            offsetAt: () => 0.0125 + extraEase,
            foldAmplitude: 0.0005,
          }),
          secMat
        );
        const zipCurve = new THREE.CatmullRomCurve3([
          sampleTorsoBodyPoint(startY + 0.02, 0, m, 0.0135 + extraEase),
          sampleTorsoBodyPoint(m.torsoH * 0.45, 0, m, 0.0185 + extraEase),
          sampleTorsoBodyPoint(m.torsoH * 0.90, 0, m, 0.0135 + extraEase),
        ]);
        const zipMesh = new THREE.Mesh(new THREE.TubeGeometry(zipCurve, 14, 0.0036, 6, false), trimMat);
        const ribCollar = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.012, 10, 24), secMat);
        ribCollar.rotation.x = Math.PI * 0.46;
        ribCollar.position.set(0, m.torsoH * 0.955, 0.004);
        attachClothing(slotCategory, targets.torso, ribHem);
        attachClothing(slotCategory, targets.torso, zipMesh);
        attachClothing(slotCategory, targets.torso, ribCollar);
      }

      if (sil === 'trench_coat') {
        // Cinto estruturado na cintura + aba inferior longa na pélvis com fenda frontal
        const beltGeo = createConformalTorsoGarmentGeometry({
          metrics: m,
          yStart: 0.005,
          yEnd: 0.045,
          rows: 5,
          segR: 34,
          offsetAt: () => 0.0145 + extraEase,
          foldAmplitude: 0.0004,
        });
        attachClothing(slotCategory, targets.torso, new THREE.Mesh(beltGeo, trimMat));
        const bZ = sampleTorsoBodyPoint(0.025, 0, m, 0.0175 + extraEase).z;
        const bBuckle = new THREE.Mesh(createBeveledBuckleGeometry(0.032, 0.026, 0.006), trimMat);
        bBuckle.position.set(0, 0.025, bZ);
        attachClothing(slotCategory, targets.torso, bBuckle);

        const coatTailGeo = createConformalSkirtGeometry({
          metrics: m,
          yTop: 0.075,
          yBottom: -0.22,
          waistOffset: 0.0125 + extraEase,
          bottomRadiusX: m.hipW * 1.44,
          bottomZScale: 0.80,
          pleatDepth: 0.005,
          pleatFreq: 8,
          heightSegs: 14,
          radialSegs: 36,
          openFrontAngle: 0.42,
          worldUvScale: 0.45,
        });
        const coatTail = new THREE.Mesh(coatTailGeo, mat);
        coatTail.material.side = THREE.DoubleSide;
        coatTail.castShadow = true;
        attachClothing(slotCategory, targets.pelvis, coatTail);
      }

      if (sil === 'corset') {
        for (const bAngle of [-0.30, -0.11, 0.11, 0.30]) {
          const boneCurve = new THREE.CatmullRomCurve3([
            sampleTorsoBodyPoint(m.torsoH * 0.25, bAngle, m, 0.0082 + extraEase),
            sampleTorsoBodyPoint(m.torsoH * 0.46, bAngle, m, 0.0085 + extraEase),
            sampleTorsoBodyPoint(m.torsoH * 0.62, bAngle * 0.9, m, 0.0082 + extraEase),
          ]);
          attachClothing(slotCategory, targets.torso, new THREE.Mesh(new THREE.TubeGeometry(boneCurve, 10, 0.0028, 6, false), trimMat));
        }
      }

      if (item.threeSpec?.metallicTrim || sil === 'silk_shirt' || sil === 'vest_suit' || sil === 'trench_coat') {
        for (let b = 0; b < 3; b++) {
          const bY = m.torsoH * (0.24 + b * 0.19);
          const btnZ = sampleTorsoBodyPoint(bY, 0, m, 0.0095 + extraEase).z;
          const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.006, 12), trimMat);
          btn.rotation.x = Math.PI / 2;
          btn.position.set(0, bY, btnZ);
          attachClothing(slotCategory, targets.torso, btn);
        }
      }
    }

    if (sil === 'hoodie') {
      const hoodRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.060 * (1 + layerOffset * 0.35), 0.022, 12, 26),
        secMat
      );
      hoodRing.rotation.x = Math.PI * 0.44;
      hoodRing.position.set(0, m.torsoH * 0.96, -0.018);
      attachClothing(slotCategory, targets.torso, hoodRing);

      // Bolso canguru frontal + cordões metálicos do capuz
      const kPocketPt = sampleTorsoBodyPoint(m.torsoH * 0.16, 0, m, 0.013 + extraEase);
      const kangaroo = new THREE.Mesh(createPocketFlapGeometry(0.125, 0.072, 0.014), secMat);
      kangaroo.position.copy(kPocketPt);
      attachClothing(slotCategory, targets.torso, kangaroo);

      for (const side of [-1, 1]) {
        const cordCurve = new THREE.CatmullRomCurve3([
          sampleTorsoBodyPoint(m.torsoH * 0.89, side * 0.18, m, 0.0135 + extraEase),
          sampleTorsoBodyPoint(m.torsoH * 0.68, side * 0.15, m, 0.0145 + extraEase),
          sampleTorsoBodyPoint(m.torsoH * 0.56, side * 0.14, m, 0.0135 + extraEase),
        ]);
        attachClothing(slotCategory, targets.torso, new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 10, 0.0026, 6, false), trimMat));
      }
    }

    if (sil === 'trench_coat' || sil === 'vest_suit' || sil === 'silk_shirt') {
      for (const side of [-1, 1]) {
        const lapelAnchor = sampleTorsoBodyPoint(m.torsoH * 0.70, side * 0.34, m, 0.0115 + extraEase);
        const lapel = new THREE.Mesh(createBeveledLapelGeometry(0.034, 0.155, 0.008), secMat);
        lapel.position.copy(lapelAnchor);
        lapel.rotation.set(-0.10, side * 0.34, side * -0.14);
        attachClothing(slotCategory, targets.torso, lapel);
      }
    }

    const hasLongSleeves =
      slotCategory === 'casacos' ||
      sil === 'silk_shirt' ||
      sil === 'blazer' ||
      sil === 'leather_jacket' ||
      sil === 'bomber_jacket' ||
      sil === 'cardigan_wool' ||
      sil === 'hoodie' ||
      sil === 'turtleneck' ||
      sil === 'trench_coat';
    const hasShortSleeves = !hasLongSleeves && (sil === 'tshirt' || sil === 'off_shoulder');
    const sleeveEase = (isOuterwear ? 0.0092 : 0.0056) + extraEase * 0.88;

    if (hasLongSleeves || hasShortSleeves) {
      const armPairs = [
        { upper: targets.leftUpperArm, fore: targets.leftForearm, side: -1 as const },
        { upper: targets.rightUpperArm, fore: targets.rightForearm, side: 1 as const },
      ] as const;

      const isBardot = sil === 'off_shoulder' && !isOpenJacket;
      for (const { upper, fore, side } of armPairs) {
        const upStart = isBardot ? -0.028 : 0.018;
        const upEnd = isBardot
          ? -0.105
          : hasShortSleeves
            ? -m.upperArmLen * 0.56
            : -m.upperArmLen * 1.03;
        const upGeo = createConformalLimbGarmentGeometry({
          side,
          isArm: true,
          metrics: m,
          yStart: upStart,
          yEnd: upEnd,
          yPivotOffset: 0,
          rows: 14,
          segR: 22,
          easeStart: isBardot ? sleeveEase * 0.95 : sleeveEase * 0.65,
          easeEnd: sleeveEase,
          foldAmplitude: 0.0014,
          cuffFold: true,
          worldUvScale: 0.45,
        });
        const upMesh = new THREE.Mesh(upGeo, mat);
        upMesh.material.side = THREE.DoubleSide;
        upMesh.castShadow = true;
        attachClothing(slotCategory, upper, upMesh);

        if ((isOpenJacket || sil === 'bomber_jacket') && side === 1 && sil !== 'cardigan_wool') {
          const armAnchor = sampleArmBodyPoint(side, upEnd * 0.5, Math.PI * 0.5, m, sleeveEase + 0.003);
          const armPocket = new THREE.Mesh(createPocketFlapGeometry(0.036, 0.052, 0.012), secMat);
          armPocket.rotation.y = Math.PI / 2;
          armPocket.position.copy(armAnchor);
          attachClothing(slotCategory, upper, armPocket);
        }

        if (hasLongSleeves) {
          const foreGeo = createConformalLimbGarmentGeometry({
            side,
            isArm: true,
            metrics: m,
            yStart: -m.upperArmLen * 0.95,
            yEnd: -(m.upperArmLen + m.forearmLen * 0.90),
            yPivotOffset: -m.upperArmLen,
            rows: 14,
            segR: 22,
            easeStart: sleeveEase,
            easeEnd: sleeveEase * 0.85,
            foldAmplitude: 0.0014,
            cuffFold: true,
            worldUvScale: 0.45,
          });
          const foreMesh = new THREE.Mesh(foreGeo, mat);
          foreMesh.material.side = THREE.DoubleSide;
          foreMesh.castShadow = true;
          attachClothing(slotCategory, fore, foreMesh);

          const cuffGeo = createConformalLimbGarmentGeometry({
            side,
            isArm: true,
            metrics: m,
            yStart: -(m.upperArmLen + m.forearmLen * 0.80),
            yEnd: -(m.upperArmLen + m.forearmLen * 0.92),
            yPivotOffset: -m.upperArmLen,
            rows: 5,
            segR: 20,
            easeStart: sleeveEase * 1.05,
            easeEnd: sleeveEase * 1.05,
            foldAmplitude: 0.0004,
          });
          const cuff = new THREE.Mesh(cuffGeo, secMat);
          attachClothing(slotCategory, fore, cuff);
        }
      }
    }
  };

  // 5A. Blusas / Camisas / Moletom ('blusas')
  const topItem = equipped.blusas ? byId.get(equipped.blusas) : undefined;
  if (topItem && !dressItem) {
    renderUpperGarment('blusas', topItem, 0, false);
  }

  // 5B. Jaquetas & Casacos em sobreposição sobre camisetas ou vestidos ('casacos')
  const coatItem = equipped.casacos ? byId.get(equipped.casacos) : undefined;
  if (coatItem) {
    renderUpperGarment(
      'casacos',
      coatItem,
      topItem || dressItem ? 0.11 : 0.02,
      Boolean(topItem || dressItem)
    );
  }

  // 6. Acessórios (múltiplos itens simultâneos ajustados diretamente às curvas anatômicas)
  const equippedAccList = getEquippedAccessoriesList(equipped, byId);
  for (const { item: accItem } of equippedAccList) {
    const mat = makeGarmentMat(accItem);
    const trimMat = makeTrimMat(accItem);
    const secMat = makeGarmentMat(accItem, true);
    const sil: Garment3DSilhouette = accItem.threeSpec?.garmentSilhouette || 'acc_crown';

    if (sil === 'acc_crown') {
      const crown = buildOrnateCrownGroup(accItem, mat, trimMat, m.headRadius * 0.68);
      crown.position.set(0, m.headHalfH * 0.87, -0.010);
      crown.rotation.x = -0.08;
      attachClothing('acessorios', targets.head, crown);
    } else if (sil === 'acc_hat') {
      const hat = new THREE.Group();
      const beanieLineNy = (phi: number) =>
        0.42 - 0.44 * smoothstep(Math.PI * 0.42, Math.PI * 0.92, Math.abs(phi));
      const beanieDomeGeo = createConformalHairCapGeometry({
        headRadius: m.headRadius,
        headHalfH: m.headHalfH,
        gender: m.gender,
        hairlineNy: beanieLineNy,
        thicknessAt: (ny) => 0.020 + 0.010 * smoothstep(0.35, 0.95, ny),
      });
      const dome = new THREE.Mesh(beanieDomeGeo, mat);
      dome.castShadow = true;

      // Dobra canelada do gorro moldada exatamente ao contorno do crânio
      const cuffPts: THREE.Vector3[] = [];
      for (let k = 0; k < 36; k++) {
        const phi = -Math.PI + (k / 36) * Math.PI * 2;
        cuffPts.push(
          sampleHeadSurfacePoint(
            beanieLineNy(phi) + 0.05,
            phi,
            m.headRadius,
            m.headHalfH,
            m.gender,
            0.023
          )
        );
      }
      const cuffCurve = new THREE.CatmullRomCurve3(cuffPts, true);
      const cuff = new THREE.Mesh(new THREE.TubeGeometry(cuffCurve, 48, 0.0105, 8, true), secMat);
      cuff.castShadow = true;

      const badgeAnchor = sampleHeadSurfacePoint(0.46, 0.34, m.headRadius, m.headHalfH, m.gender, 0.032);
      const patch = new THREE.Mesh(createPocketFlapGeometry(0.022, 0.018, 0.005), trimMat);
      patch.position.copy(badgeAnchor);
      patch.lookAt(badgeAnchor.x * 2, badgeAnchor.y, badgeAnchor.z * 2);

      hat.add(dome, cuff, patch);
      attachClothing('acessorios', targets.head, hat);
    } else if (sil === 'acc_eyepatch') {
      const patchGrp = buildEyepatch3DGroup(mat, trimMat, m.headRadius, m.headHalfH, m.gender);
      attachClothing('acessorios', targets.head, patchGrp);
    } else if (sil === 'acc_sunglasses') {
      const glasses = new THREE.Group();
      const lensMat = new THREE.MeshPhysicalMaterial({
        color: 0x111118,
        roughness: 0.1,
        metalness: 0.5,
        clearcoat: 1,
      });
      const eyeX = m.headRadius * (isMale ? 0.44 : 0.46);
      const eyesSocketY = m.headHalfH * 0.08;
      const eyesSocketZ = m.headRadius * 0.785 + 0.004;

      for (const side of [-1, 1]) {
        const frame = new THREE.Mesh(createBeveledBuckleGeometry(0.044, 0.030, 0.006), trimMat);
        frame.position.set(side * eyeX, 0.001, 0.010);
        frame.rotation.y = side * -0.14;

        const lens = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.020, 0.005), lensMat);
        lens.position.set(side * eyeX, 0.001, 0.011);
        lens.rotation.y = side * -0.14;

        // Haste lateral curva contornando as têmporas até apoiar sobre a orelha
        const earTop = sampleHeadSurfacePoint(0.06, side * Math.PI * 0.505, m.headRadius, m.headHalfH, m.gender, 0.006);
        const earBack = sampleHeadSurfacePoint(0.02, side * Math.PI * 0.555, m.headRadius, m.headHalfH, m.gender, 0.005);
        const templeCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * (eyeX + 0.020), 0.005, 0.008),
          new THREE.Vector3(earTop.x + side * 0.002, earTop.y - eyesSocketY + 0.008, (0.008 + (earTop.z - eyesSocketZ)) * 0.5),
          new THREE.Vector3(earTop.x + side * 0.002, earTop.y - eyesSocketY + 0.004, earTop.z - eyesSocketZ),
          new THREE.Vector3(earBack.x + side * 0.001, earBack.y - eyesSocketY - 0.006, earBack.z - eyesSocketZ),
        ]);
        const templeArm = new THREE.Mesh(new THREE.TubeGeometry(templeCurve, 14, 0.0020, 6, false), trimMat);
        glasses.add(frame, lens, templeArm);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.0045, 0.005), trimMat);
      bridge.position.set(0, 0.006, 0.012);
      glasses.add(bridge);
      attachClothing('acessorios', targets.eyes, glasses);
    } else if (sil === 'acc_necklace') {
      // Corrente moldada sobre clavículas e nuca no espaço de torso (nunca afunda no peito masculino nem flutua no feminino)
      const grp = new THREE.Group();
      const chainPts: THREE.Vector3[] = [];
      const chainSegs = 28;
      for (let k = 0; k < chainSegs; k++) {
        const ang = (k / chainSegs) * Math.PI * 2;
        const frontC = Math.max(0, Math.cos(ang));
        const chestDip = Math.pow(frontC, 1.35);
        const sampleY = THREE.MathUtils.lerp(m.torsoH * 0.935, m.torsoH * 0.775, chestDip);
        chainPts.push(sampleTorsoBodyPoint(sampleY, ang, m, 0.0055));
      }
      const chainCurve = new THREE.CatmullRomCurve3(chainPts, true);
      const collar = new THREE.Mesh(new THREE.TubeGeometry(chainCurve, 44, 0.0036, 8, true), trimMat);
      collar.castShadow = true;

      const pendantAnchor = sampleTorsoBodyPoint(m.torsoH * 0.735, 0, m, 0.0085);
      const dogTag = new THREE.Mesh(createPocketFlapGeometry(0.020, 0.028, 0.005), trimMat);
      dogTag.position.copy(pendantAnchor);
      dogTag.rotation.x = -0.14;
      grp.add(collar, dogTag);
      attachClothing('acessorios', targets.torso, grp);
    } else if (sil === 'acc_bag') {
      const bag = new THREE.Group();
      const body = new THREE.Mesh(createPocketFlapGeometry(0.13, 0.11, 0.045), mat);
      const clasp = new THREE.Mesh(createBeveledBuckleGeometry(0.026, 0.018, 0.008), trimMat);
      clasp.position.set(0, 0.01, 0.028);
      const handle = new THREE.Mesh(
        new THREE.TorusGeometry(0.04, 0.007, 8, 16, Math.PI),
        trimMat
      );
      handle.position.y = 0.06;
      bag.add(body, clasp, handle);
      bag.position.set(0.02, -0.06, 0);
      bag.rotation.y = Math.PI / 2;
      attachClothing('acessorios', targets.handR, bag);
    } else if (sil === 'acc_scepter') {
      const scepter = buildLightningCrystalScepter3DGroup(accItem, mat, secMat, trimMat);
      scepter.rotation.x = 0.24;
      scepter.rotation.z = -0.10;
      attachClothing('acessorios', targets.handR, scepter);
    } else if (sil === 'acc_wings') {
      const wings = buildAngelWings3DGroup(accItem);
      const backAnchor = sampleTorsoBodyPoint(m.torsoH * 0.74, Math.PI, m, 0.006);
      wings.position.set(0, backAnchor.y, backAnchor.z);
      attachClothing('acessorios', targets.torso, wings);
    } else if (sil === 'acc_earrings') {
      const earGroup = new THREE.Group();
      for (const side of [-1, 1]) {
        const earLobe = sampleHeadSurfacePoint(-0.17, side * Math.PI * 0.505, m.headRadius, m.headHalfH, m.gender, 0.005);
        const drop = new THREE.Mesh(new THREE.OctahedronGeometry(0.012, 0), trimMat);
        drop.position.set(earLobe.x + side * 0.003, earLobe.y - 0.006, earLobe.z);
        earGroup.add(drop);
      }
      attachClothing('acessorios', targets.head, earGroup);
    } else if (sil === 'acc_dragon') {
      const dragon = buildFlyingDragon3DGroup(accItem, mat, secMat, trimMat);
      dragon.userData.isFlyingCompanion = true;
      dragon.userData.baseX = m.shoulderHalfW * 1.95 + 0.18;
      dragon.userData.baseY = m.torsoH * 0.85;
      dragon.userData.baseZ = 0.08;
      dragon.position.set(
        dragon.userData.baseX,
        dragon.userData.baseY,
        dragon.userData.baseZ,
      );
      attachClothing('acessorios', targets.torso, dragon);
    } else if (sil === 'acc_black_dragon') {
      const blackDragon = buildBlackEclipseDragon3DGroup(accItem, mat, secMat, trimMat);
      blackDragon.userData.isBlackDragonCompanion = true;
      blackDragon.userData.baseX = m.shoulderHalfW * 2.0 + 0.34;
      blackDragon.userData.baseZ = 0.14;
      blackDragon.position.set(blackDragon.userData.baseX, 0, blackDragon.userData.baseZ);
      attachClothing('acessorios', targets.root, blackDragon);
    } else if (sil === 'acc_white_tiger') {
      const tiger = buildWhiteTiger3DGroup(accItem, mat, secMat, trimMat);
      tiger.userData.isSeatedWhiteTiger = true;
      // Posiciona o tigre branco sentado sobre o topo do pedestal (y = 0.004), à esquerda de quem vê
      tiger.position.set(-0.37, 0.004, -0.10);
      tiger.rotation.y = 0.24;
      attachClothing('acessorios', targets.root, tiger);
    } else {
      const watchGrp = buildGoldWatchWristGroup(mat, secMat, trimMat, accItem, m);
      attachClothing('acessorios', targets.wristL, watchGrp);
    }
  }
}

function buildEyepatch3DGroup(
  mat: THREE.Material,
  trimMat: THREE.Material,
  headRadius: number,
  headHalfH: number,
  gender: AvatarGender
): THREE.Group {
  const grp = new THREE.Group();
  const eyePhi = -Math.asin(gender === 'masculino' ? 0.445 : 0.465);
  const eyeNy = 0.085;

  // Concha curva moldada exatamente sobre a órbita esquerda usando sampleHeadSurfacePoint
  const segR = 8;
  const segA = 28;
  const stride = segA + 1;
  const cupPos: number[] = [];
  const cupUv: number[] = [];
  const cupIdx: number[] = [];
  const p = new THREE.Vector3();

  for (let i = 0; i <= segR; i++) {
    const r = i / segR;
    for (let j = 0; j <= segA; j++) {
      const u = j / segA;
      const a = u * Math.PI * 2;
      const dPhi = Math.cos(a) * r * 0.23;
      const dNy = Math.sin(a) * r * 0.14;
      // Borda encosta perfeitamente na pele (+0.0025), centro arqueia suavemente sobre a pálpebra (+0.009)
      const dome = Math.sqrt(Math.max(0, 1 - r * r));
      const offset = 0.0026 + dome * 0.0068;
      sampleHeadSurfacePoint(eyeNy + dNy, eyePhi + dPhi, headRadius, headHalfH, gender, offset, p);
      cupPos.push(p.x, p.y, p.z);
      cupUv.push(0.5 + Math.cos(a) * r * 0.5, 0.5 + Math.sin(a) * r * 0.5);
    }
  }
  for (let i = 0; i < segR; i++) {
    for (let j = 0; j < segA; j++) {
      const v00 = i * stride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = v10 + 1;
      cupIdx.push(v00, v10, v11);
      cupIdx.push(v00, v11, v01);
    }
  }
  const cupGeo = new THREE.BufferGeometry();
  cupGeo.setAttribute('position', new THREE.Float32BufferAttribute(cupPos, 3));
  cupGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cupUv, 2));
  cupGeo.setIndex(cupIdx);
  cupGeo.computeVertexNormals();
  weldGarmentSeamNormals(cupGeo, segR + 1, stride);

  const cup = new THREE.Mesh(cupGeo, mat);
  (cup.material as THREE.Material).side = THREE.DoubleSide;
  cup.castShadow = true;

  // Borda contínua seguindo exatamente a periferia da concha sobre o rosto
  const rimPts: THREE.Vector3[] = [];
  for (let j = 0; j < 28; j++) {
    const a = (j / 28) * Math.PI * 2;
    rimPts.push(
      sampleHeadSurfacePoint(
        eyeNy + Math.sin(a) * 0.14,
        eyePhi + Math.cos(a) * 0.23,
        headRadius,
        headHalfH,
        gender,
        0.0032
      )
    );
  }
  const rimCurve = new THREE.CatmullRomCurve3(rimPts, true);
  const rim = new THREE.Mesh(new THREE.TubeGeometry(rimCurve, 36, 0.0019, 8, true), trimMat);

  // Gema rubi central encaixada na curva do tapa-olho
  const centerSurf = sampleHeadSurfacePoint(eyeNy, eyePhi, headRadius, headHalfH, gender, 0.0102);
  const jewelMat = new THREE.MeshPhysicalMaterial({
    color: 0xe11d48,
    emissive: 0x9f1239,
    emissiveIntensity: 0.45,
    roughness: 0.12,
    metalness: 0.25,
    clearcoat: 1,
    flatShading: true,
  });
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.0062, 0), jewelMat);
  gem.position.copy(centerSurf);
  gem.lookAt(centerSurf.x * 2, centerSurf.y, centerSurf.z * 2);

  // Tira oblíqua 360° 100% colada na superfície do crânio (testa -> têmpora oposta -> nuca -> lateral da orelha)
  const strapPts: THREE.Vector3[] = [];
  const strapSteps = 40;
  for (let k = 0; k < strapSteps; k++) {
    const t = k / strapSteps; // 0 = centro do olho (-0.45 rad), dá volta completa de +2PI
    const phi = eyePhi + t * Math.PI * 2;
    const normPhi = Math.atan2(Math.sin(phi), Math.cos(phi));
    // Trajetória oblíqua natural: sobe suavemente sobre a ponte nasal/sobrancelha oposta,
    // contorna acima das orelhas e fecha por trás até a têmpora esquerda
    const ny =
      eyeNy +
      0.20 * Math.sin(t * Math.PI) +
      0.06 * Math.sin((phi - eyePhi) * 0.5);
    // Nas áreas cobertas por cabelo lateral/traseiro, acompanha rente à superfície
    const isUnderSideHair = Math.abs(normPhi) > 0.72;
    const offset = isUnderSideHair ? 0.0062 : 0.0024;
    strapPts.push(sampleHeadSurfacePoint(ny, normPhi, headRadius, headHalfH, gender, offset));
  }
  const strapCurve = new THREE.CatmullRomCurve3(strapPts, true);
  const strap = new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 72, 0.0026, 8, true), mat);
  strap.castShadow = true;

  grp.add(cup, rim, gem, strap);
  return grp;
}

function buildGoldWatchWristGroup(
  mat: THREE.Material,
  secMat: THREE.Material,
  trimMat: THREE.Material,
  item?: ClothingItem,
  metrics?: AvatarRigMetrics
): THREE.Group {
  const watchGrp = new THREE.Group();
  const idLower = (item?.id || '').toLowerCase();
  const isGoldAndBlack =
    idLower.includes('ouro_preto') ||
    idLower.includes('preto') ||
    item?.swatchColor?.toLowerCase() === '#111116';

  const bandMat: THREE.Material = isGoldAndBlack
    ? new THREE.MeshPhysicalMaterial({
        color: 0x101015,
        roughness: 0.28,
        metalness: 0.48,
        clearcoat: 0.6,
      })
    : mat;

  const goldMat: THREE.Material = isGoldAndBlack
    ? new THREE.MeshStandardMaterial({
        color: 0xf5b324,
        emissive: 0x6b4404,
        emissiveIntensity: 0.16,
        metalness: 0.94,
        roughness: 0.16,
      })
    : trimMat;

  // Ajusta exatamente à circunferência elíptica do punho (rx = armR * 0.61, rz = armR * 0.49)
  const armR = metrics
    ? metrics.gender === 'masculino'
      ? 0.0365
      : metrics.gender === 'neutro'
        ? 0.0305
        : 0.0255
    : 0.050;
  const strapR = metrics ? armR * 0.635 : 0.032;
  const strapTube = metrics ? Math.max(0.0036, armR * 0.13) : 0.008;
  const zOval = metrics ? 0.82 : 1.0;

  const band = new THREE.Mesh(new THREE.TorusGeometry(strapR, strapTube, 8, 24), bandMat);
  band.rotation.x = Math.PI / 2;
  band.scale.set(1, zOval, 1);

  if (isGoldAndBlack) {
    // Elos centrais dourados ao redor da pulseira preta
    for (let k = 0; k < 6; k++) {
      const angle = (k / 6) * Math.PI * 2;
      const link = new THREE.Mesh(
        new THREE.BoxGeometry(strapTube * 0.78, strapTube * 0.78, strapTube * 1.45),
        goldMat
      );
      link.position.set(Math.cos(angle) * strapR, 0, Math.sin(angle) * strapR * zOval);
      link.rotation.y = -angle;
      watchGrp.add(link);
    }
  }

  const caseR = metrics ? Math.max(0.010, armR * 0.36) : 0.0185;
  const caseX = -(strapR + strapTube * 0.62);

  const caseOuter = new THREE.Mesh(
    new THREE.CylinderGeometry(caseR, caseR, strapTube * 1.35, 20),
    goldMat
  );
  caseOuter.rotation.z = Math.PI / 2;
  caseOuter.position.set(caseX, 0, 0);

  const faceMat = new THREE.MeshStandardMaterial({
    color: isGoldAndBlack ? 0x09090d : 0xfef3c7,
    emissive: isGoldAndBlack ? 0x1c1405 : 0xfde68a,
    emissiveIntensity: isGoldAndBlack ? 0.22 : 0.14,
    roughness: 0.18,
  });
  const dialFace = new THREE.Mesh(
    new THREE.CylinderGeometry(caseR * 0.76, caseR * 0.76, strapTube * 1.48, 18),
    faceMat
  );
  dialFace.rotation.z = Math.PI / 2;
  dialFace.position.set(caseX - 0.0005, 0, 0);

  if (isGoldAndBlack) {
    // Ponteiros e marcadores em ouro sobre mostrador preto
    const handX = caseX - strapTube * 0.78;
    const handA = new THREE.Mesh(new THREE.BoxGeometry(0.0015, caseR * 0.48, 0.0015), goldMat);
    handA.position.set(handX, caseR * 0.16, caseR * 0.10);
    handA.rotation.x = 0.55;
    const handB = new THREE.Mesh(new THREE.BoxGeometry(0.0015, caseR * 0.38, 0.0015), goldMat);
    handB.position.set(handX, caseR * 0.11, -caseR * 0.16);
    handB.rotation.x = -0.8;
    const centerPin = new THREE.Mesh(new THREE.SphereGeometry(caseR * 0.12, 8, 8), goldMat);
    centerPin.position.set(handX, 0, 0);
    watchGrp.add(handA, handB, centerPin);
  }

  const crownKnob = new THREE.Mesh(
    new THREE.CylinderGeometry(caseR * 0.17, caseR * 0.17, strapTube * 0.85, 8),
    isGoldAndBlack ? goldMat : secMat
  );
  crownKnob.position.set(caseX, 0, caseR * 1.08);
  crownKnob.rotation.x = Math.PI / 2;

  watchGrp.add(band, caseOuter, dialFace, crownKnob);
  return watchGrp;
}

/** Cria lâmina-pena lapidada em cristal facetado com degradê de base azul-escura a ponta transparente */
function createCrystalFeatherBladeGeometry(
  width: number,
  length: number,
  thickness: number,
  sweepX: number,
  baseColor: THREE.Color,
  midColor: THREE.Color,
  tipColor: THREE.Color
): THREE.BufferGeometry {
  const segL = 5;
  const rows: Array<{ y: number; xOff: number; w: number; t: number; col: THREE.Color }> = [];
  const cTmp = new THREE.Color();

  for (let i = 0; i <= segL; i++) {
    const u = i / segL;
    const widthEnv = u < 0.18 ? 0.52 + (u / 0.18) * 0.48 : Math.pow(Math.max(0, 1 - (u - 0.18) / 0.82), 0.62);
    const thickEnv = 1 - u * 0.78;
    const col = new THREE.Color();
    if (u < 0.45) {
      cTmp.lerpColors(baseColor, midColor, u / 0.45);
    } else {
      cTmp.lerpColors(midColor, tipColor, (u - 0.45) / 0.55);
    }
    col.copy(cTmp);
    rows.push({
      y: -u * length,
      xOff: sweepX * Math.pow(u, 1.35),
      w: width * 0.5 * widthEnv,
      t: thickness * 0.5 * thickEnv,
      col,
    });
  }

  const pos: number[] = [];
  const cols: number[] = [];
  const pushTri = (
    a: THREE.Vector3,
    ca: THREE.Color,
    b: THREE.Vector3,
    cb: THREE.Color,
    c: THREE.Vector3,
    cc: THREE.Color
  ) => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    cols.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
  };

  // Diamond 4-edge cross-section per ring for crisp crystalline light refraction
  const ringPts = (r: { y: number; xOff: number; w: number; t: number }) => [
    new THREE.Vector3(r.xOff, r.y, r.t),
    new THREE.Vector3(r.xOff + r.w, r.y, 0),
    new THREE.Vector3(r.xOff, r.y, -r.t),
    new THREE.Vector3(r.xOff - r.w, r.y, 0),
  ];

  for (let i = 0; i < segL - 1; i++) {
    const r0 = rows[i];
    const r1 = rows[i + 1];
    const p0 = ringPts(r0);
    const p1 = ringPts(r1);
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4;
      pushTri(p0[k], r0.col, p1[k], r1.col, p1[kn], r1.col);
      pushTri(p0[k], r0.col, p1[kn], r1.col, p0[kn], r0.col);
    }
  }

  // Sharp beveled crystal tip
  const lastRing = rows[segL - 1];
  const tipRow = rows[segL];
  const pLast = ringPts(lastRing);
  const apex = new THREE.Vector3(tipRow.xOff, tipRow.y, 0);
  for (let k = 0; k < 4; k++) {
    const kn = (k + 1) % 4;
    pushTri(pLast[k], lastRing.col, apex, tipRow.col, pLast[kn], lastRing.col);
  }

  // Root cap
  const pBase = ringPts(rows[0]);
  const rootApex = new THREE.Vector3(0, rows[0].w * 0.25, 0);
  for (let k = 0; k < 4; k++) {
    const kn = (k + 1) % 4;
    pushTri(pBase[kn], rows[0].col, rootApex, rows[0].col, pBase[k], rows[0].col);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Constrói grandes asas de cristal azul translúcido com a silhueta de image_3.png e gemas claras/prateadas */
function buildCrystalAngelWings3DGroup(): THREE.Group {
  const wingsGroup = new THREE.Group();
  wingsGroup.name = 'CrystalAngelWings';

  const { crystalGradMat, darkCrystalMat, iceGemMat, silverSettingMat } =
    createBlueCrystalMaterialSet();

  const cDeepNavy = new THREE.Color('#091A54');
  const cDarkSapphire = new THREE.Color('#16398C');
  const cRoyal = new THREE.Color('#2563EB');
  const cAzure = new THREE.Color('#38BDF8');
  const cIceTip = new THREE.Color('#E0F2FE');

  // Placa dorsal lapidada em cristal azul-escuro
  const harnessGeo = createCrystalPrismGeometry({
    width: 0.088,
    height: 0.115,
    depth: 0.044,
    sides: 6,
    tipRatio: 0.56,
    rootDrop: 0.045,
    topWidthScale: 0.76,
    baseColor: cDeepNavy,
    midColor: cDarkSapphire,
    tipColor: cRoyal,
  });
  const harness = new THREE.Mesh(harnessGeo, darkCrystalMat);
  harness.position.set(0, -0.04, -0.008);
  harness.castShadow = true;
  wingsGroup.add(harness);

  // Geometrias compartilhadas das lâminas-penas cristalinas sem escala negativa (preserva normais/culling)
  const primaryBladeGeoR = createCrystalFeatherBladeGeometry(
    0.072,
    0.43,
    0.024,
    0.032,
    cDarkSapphire,
    cAzure,
    cIceTip
  );
  const primaryBladeGeoL = createCrystalFeatherBladeGeometry(
    0.072,
    0.43,
    0.024,
    -0.032,
    cDarkSapphire,
    cAzure,
    cIceTip
  );
  const secondaryBladeGeoR = createCrystalFeatherBladeGeometry(
    0.064,
    0.29,
    0.022,
    0.02,
    cDeepNavy,
    cRoyal,
    cAzure
  );
  const secondaryBladeGeoL = createCrystalFeatherBladeGeometry(
    0.064,
    0.29,
    0.022,
    -0.02,
    cDeepNavy,
    cRoyal,
    cAzure
  );
  const covertBladeGeoR = createCrystalFeatherBladeGeometry(
    0.056,
    0.175,
    0.022,
    0.012,
    cDeepNavy,
    cDarkSapphire,
    cRoyal
  );
  const covertBladeGeoL = createCrystalFeatherBladeGeometry(
    0.056,
    0.175,
    0.022,
    -0.012,
    cDeepNavy,
    cDarkSapphire,
    cRoyal
  );

  // Engaste de gema brilhante de cristal azul-claro / branco-prateado (substitui detalhes circulares vermelhos de image_3)
  const bezelGeo = new THREE.TorusGeometry(0.02, 0.0055, 8, 16);
  const gemFacetGeo = new THREE.OctahedronGeometry(0.0185, 0);

  for (const side of [-1, 1] as const) {
    const wingPivot = new THREE.Group();
    wingPivot.userData.isAngelWing = side;
    wingPivot.position.set(side * 0.048, 0.018, -0.022);
    wingPivot.rotation.y = side * -0.28;

    // Arco estrutural curvo composto por segmentos facetados de cristal azul-escuro
    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 0.19, 0.17, -0.028),
      new THREE.Vector3(side * 0.44, 0.34, -0.055),
      new THREE.Vector3(side * 0.72, 0.47, -0.022),
    ]);

    const spineSegCount = 9;
    const _up = new THREE.Vector3(0, 1, 0);
    const _dir = new THREE.Vector3();
    for (let s = 0; s < spineSegCount; s++) {
      const p0 = archCurve.getPoint(s / spineSegCount);
      const p1 = archCurve.getPoint((s + 1) / spineSegCount);
      const segLen = p0.distanceTo(p1);
      const segW = THREE.MathUtils.lerp(0.046, 0.022, s / spineSegCount);
      const segGeo = createCrystalPrismGeometry({
        width: segW,
        height: segLen * 1.12,
        depth: segW * 0.85,
        sides: 6,
        tipRatio: 0.82,
        rootDrop: segLen * 0.08,
        topWidthScale: 0.9,
        baseColor: cDeepNavy,
        midColor: cDarkSapphire,
        tipColor: cRoyal,
      });
      const segMesh = new THREE.Mesh(segGeo, darkCrystalMat);
      segMesh.position.copy(p0);
      _dir.subVectors(p1, p0).normalize();
      segMesh.quaternion.setFromUnitVectors(_up, _dir);
      segMesh.castShadow = true;
      wingPivot.add(segMesh);
    }

    // Duas faixas prateadas-gelo perto da articulação interna (referência às faixas da base em image_3)
    for (const bandU of [0.14, 0.23]) {
      const bp = archCurve.getPoint(bandU);
      const bt = archCurve.getTangent(bandU).normalize();
      const collar = new THREE.Mesh(
        new THREE.TorusGeometry(0.024, 0.005, 8, 16),
        silverSettingMat
      );
      collar.position.copy(bp);
      collar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), bt);
      wingPivot.add(collar);
    }

    const pGeo = side === 1 ? primaryBladeGeoR : primaryBladeGeoL;
    const sGeo = side === 1 ? secondaryBladeGeoR : secondaryBladeGeoL;
    const cGeo = side === 1 ? covertBladeGeoR : covertBladeGeoL;

    // Camada 1: 11 grandes lâminas-pena cristalinas azul-claras pontiagudas (silhueta dramática de image_3 + image_1)
    for (let i = 0; i < 11; i++) {
      const t = i / 10;
      const pt = archCurve.getPoint(0.1 + t * 0.9);
      const blade = new THREE.Mesh(pGeo, crystalGradMat);
      const lenScale = 0.72 + Math.sin(t * Math.PI * 0.78) * 0.45 + t * 0.42;
      blade.scale.set(1.02, lenScale, 1.0);
      blade.position.set(
        pt.x + side * (0.025 + t * 0.03),
        pt.y,
        pt.z - 0.006 * (i % 2)
      );
      blade.rotation.z = side * (0.24 + t * (t >= 0.85 ? 1.38 : 1.15));
      blade.rotation.y = side * (-0.06 + t * 0.08);
      blade.castShadow = true;
      wingPivot.add(blade);
    }

    // Camada 2: 9 lâminas médias azul-safira translúcidas (profundidade dupla de cristal)
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const pt = archCurve.getPoint(0.08 + t * 0.78);
      const blade = new THREE.Mesh(sGeo, crystalGradMat);
      const lenScale = 0.68 + Math.sin(t * Math.PI * 0.85) * 0.34;
      blade.scale.set(0.98, lenScale, 1.04);
      blade.position.set(pt.x + side * 0.015, pt.y - 0.01, pt.z + 0.014);
      blade.rotation.z = side * (0.2 + t * 0.88);
      wingPivot.add(blade);
    }

    // Camada 3: 7 cristais curtos azul-escuros facetados junto à espinha da asa
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const pt = archCurve.getPoint(0.06 + t * 0.68);
      const blade = new THREE.Mesh(cGeo, darkCrystalMat);
      blade.scale.set(0.92, 0.82 + t * 0.22, 1.08);
      blade.position.set(pt.x, pt.y - 0.006, pt.z - 0.014);
      blade.rotation.z = side * (0.3 + t * 0.72);
      wingPivot.add(blade);
    }

    // 4 Gemas brilhantes de cristal azul-claro / branco-prateado engastadas ao longo da asa (substituindo as gemas vermelhas de image_3)
    const gemAnchors: Array<{ pos: THREE.Vector3; scale: number }> = [
      { pos: new THREE.Vector3(side * 0.08, -0.055, 0.022), scale: 1.0 },
      { pos: new THREE.Vector3(side * 0.16, 0.035, 0.022), scale: 1.05 },
      { pos: new THREE.Vector3(side * 0.39, 0.23, -0.018), scale: 1.15 },
      { pos: new THREE.Vector3(side * 0.54, 0.36, -0.022), scale: 1.05 },
    ];
    for (const ga of gemAnchors) {
      const gemNode = new THREE.Group();
      gemNode.position.copy(ga.pos);
      gemNode.scale.setScalar(ga.scale);
      const bezel = new THREE.Mesh(bezelGeo, silverSettingMat);
      const facetFront = new THREE.Mesh(gemFacetGeo, iceGemMat);
      facetFront.scale.set(1, 1, 0.72);
      gemNode.add(bezel, facetFront);
      wingPivot.add(gemNode);
    }

    wingsGroup.add(wingPivot);
  }

  return wingsGroup;
}

/** Constrói grandes asas articuladas de anjo negro ou cristal azul conforme o item equipado */
function buildAngelWings3DGroup(item: ClothingItem): THREE.Group {
  const idLower = (item.id || '').toLowerCase();
  const isBlueCrystal =
    idLower.includes('cristal') ||
    idLower.includes('azul') ||
    item.threeSpec?.finish === 'crystal';
  if (isBlueCrystal) {
    return buildCrystalAngelWings3DGroup();
  }

  const wingsGroup = new THREE.Group();
  wingsGroup.name = 'BlackAngelWings';

  const primaryFeatherMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(item.swatchColor || '#0D0D12'),
    roughness: 0.42,
    metalness: 0.22,
    sheen: 0.9,
    sheenColor: new THREE.Color('#272738'),
    side: THREE.DoubleSide,
  });

  const secondaryFeatherMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(item.secondaryColor || '#1A1822'),
    roughness: 0.36,
    metalness: 0.28,
    sheen: 1.0,
    sheenColor: new THREE.Color('#3F2E3E'),
    side: THREE.DoubleSide,
  });

  const darkBoneMat = new THREE.MeshPhysicalMaterial({
    color: 0x09090d,
    roughness: 0.24,
    metalness: 0.72,
    clearcoat: 0.8,
  });

  const eyeRedMat = new THREE.MeshStandardMaterial({
    color: 0xff2438,
    emissive: 0xdc2626,
    emissiveIntensity: 1.15,
    roughness: 0.12,
    metalness: 0.1,
  });

  const eyeAuraMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.34,
    side: THREE.DoubleSide,
  });

  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x060204 });

  // Geometria de pena esculpida
  const featherShape = new THREE.Shape();
  featherShape.moveTo(0, 0);
  featherShape.quadraticCurveTo(0.042, -0.14, 0.022, -0.34);
  featherShape.quadraticCurveTo(0, -0.42, -0.022, -0.34);
  featherShape.quadraticCurveTo(-0.042, -0.14, 0, 0);
  const featherGeo = new THREE.ExtrudeGeometry(featherShape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.0025,
    bevelSegments: 2,
  });
  featherGeo.center();

  // Placa dorsal central de encaixe
  const harness = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 1), darkBoneMat);
  harness.scale.set(1.1, 1.35, 0.45);
  wingsGroup.add(harness);

  for (const side of [-1, 1] as const) {
    const wingPivot = new THREE.Group();
    wingPivot.userData.isAngelWing = side;
    wingPivot.position.set(side * 0.052, 0.02, -0.01);
    wingPivot.rotation.y = side * -0.22;

    // Arco estrutural superior da asa (osso até a ponta)
    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 0.22, 0.21, -0.03),
      new THREE.Vector3(side * 0.48, 0.33, -0.06),
      new THREE.Vector3(side * 0.72, 0.39, -0.02),
    ]);
    const archGeo = new THREE.TubeGeometry(archCurve, 20, 0.017, 10, false);
    const archMesh = new THREE.Mesh(archGeo, darkBoneMat);
    archMesh.castShadow = true;
    wingPivot.add(archMesh);

    // Camada 1: 10 penas primárias longas (envergadura grande)
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      const pt = archCurve.getPoint(0.16 + t * 0.84);
      const feather = new THREE.Mesh(featherGeo, primaryFeatherMat);
      const lenScale = 0.78 + Math.sin(t * Math.PI * 0.82) * 0.65 + t * 0.32;
      feather.scale.set(1.05, lenScale, 0.9);
      feather.position.set(
        pt.x + side * (0.04 + t * 0.06),
        pt.y - 0.16 * lenScale,
        pt.z - 0.008 * (i % 2)
      );
      feather.rotation.z = side * (0.28 + t * 0.68);
      feather.rotation.y = side * -0.08;
      feather.castShadow = true;
      wingPivot.add(feather);
    }

    // Camada 2: 8 penas secundárias de preenchimento
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      const pt = archCurve.getPoint(0.1 + t * 0.78);
      const feather = new THREE.Mesh(featherGeo, secondaryFeatherMat);
      const lenScale = 0.56 + Math.sin(t * Math.PI * 0.85) * 0.35;
      feather.scale.set(0.92, lenScale, 1.0);
      feather.position.set(
        pt.x + side * 0.02,
        pt.y - 0.11 * lenScale,
        pt.z + 0.012
      );
      feather.rotation.z = side * (0.22 + t * 0.55);
      wingPivot.add(feather);
    }

    // Camada 3: 6 penas superiores perto do arco
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const pt = archCurve.getPoint(0.08 + t * 0.68);
      const feather = new THREE.Mesh(featherGeo, primaryFeatherMat);
      feather.scale.set(0.75, 0.42 + t * 0.14, 1.05);
      feather.position.set(pt.x, pt.y - 0.055, pt.z - 0.012);
      feather.rotation.z = side * (0.35 + t * 0.48);
      wingPivot.add(feather);
    }

    // 1 Olho Vermelho Brilhante na ponta de cada asa (visível de frente e de costas)
    const tipGroup = new THREE.Group();
    tipGroup.position.set(side * 0.73, 0.395, -0.015);

    const eyeSocket = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.009, 10, 24), darkBoneMat);
    eyeSocket.scale.set(1.22, 0.9, 1.15);
    tipGroup.add(eyeSocket);

    const eyeball = new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 14), eyeRedMat);
    eyeball.scale.set(1.16, 0.86, 0.72);
    tipGroup.add(eyeball);

    // Pupila vertical visível tanto pela frente quanto pelas costas
    const pupilSlit = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.042, 0.056), pupilMat);
    tipGroup.add(pupilSlit);

    const eyeAura = new THREE.Mesh(new THREE.RingGeometry(0.046, 0.072, 24), eyeAuraMat);
    eyeAura.userData.isGlowingWingEye = true;
    tipGroup.add(eyeAura);

    wingPivot.add(tipGroup);
    wingsGroup.add(wingPivot);
  }

  return wingsGroup;
}

/** Preenche gradiente vertical de cores por vértice em geometrias com vertexColors */
function applyVerticalVertexGradient(
  geo: THREE.BufferGeometry,
  bottomColor: THREE.Color,
  topColor: THREE.Color
): THREE.BufferGeometry {
  geo.computeBoundingBox();
  const posAttr = geo.attributes.position;
  const minY = geo.boundingBox ? geo.boundingBox.min.y : -0.5;
  const maxY = geo.boundingBox ? geo.boundingBox.max.y : 0.5;
  const span = Math.max(0.0001, maxY - minY);
  const colors = new Float32Array(posAttr.count * 3);
  const tmp = new THREE.Color();
  for (let i = 0; i < posAttr.count; i++) {
    const t = THREE.MathUtils.clamp((posAttr.getY(i) - minY) / span, 0, 1);
    tmp.lerpColors(bottomColor, topColor, t);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Constrói Cetro de Cristal Azul nas mesmas cores e materiais translúcidos da Coroa de Cristal Azul, com cristal giratório na ponta */
function buildBlueCrystalScepter3DGroup(): THREE.Group {
  const scepter = new THREE.Group();
  scepter.name = 'BlueCrystalScepter';

  const { crystalGradMat, darkCrystalMat, iceGemMat, silverSettingMat } =
    createBlueCrystalMaterialSet();

  const cDeepNavy = new THREE.Color('#07184A');
  const cSapphire = new THREE.Color('#163B9E');
  const cRoyal = new THREE.Color('#2563EB');
  const cAzure = new THREE.Color('#38BDF8');
  const cIce = new THREE.Color('#E0F2FE');

  // 1. Haste sextavada lapidada em cristal azul-safira escuro -> azul royal
  const shaftGeo = applyVerticalVertexGradient(
    new THREE.CylinderGeometry(0.012, 0.0085, 0.58, 6, 4),
    cDeepNavy,
    cSapphire
  );
  const shaft = new THREE.Mesh(shaftGeo, darkCrystalMat);
  shaft.position.y = 0.05;
  shaft.castShadow = true;
  scepter.add(shaft);

  // Ponta inferior (pomo) em cristal facetado invertido
  const pommelCrystal = new THREE.Mesh(
    createCrystalPrismGeometry({
      width: 0.026,
      height: 0.068,
      depth: 0.026,
      sides: 6,
      tipRatio: 0.35,
      rootDrop: 0.012,
      topWidthScale: 0.9,
      baseColor: cSapphire,
      midColor: cRoyal,
      tipColor: cIce,
    }),
    crystalGradMat
  );
  pommelCrystal.rotation.x = Math.PI;
  pommelCrystal.position.y = -0.235;
  pommelCrystal.castShadow = true;
  scepter.add(pommelCrystal);

  // Anéis ornamentais prateados ao longo da empunhadura e pescoço do cetro
  for (const [ry, rr] of [
    [-0.23, 0.013],
    [-0.05, 0.014],
    [0.06, 0.014],
    [0.3, 0.017],
    [0.34, 0.021],
  ] as const) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(rr, 0.0038, 8, 18),
      silverSettingMat
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = ry;
    scepter.add(ring);
  }

  // 2. Cálice/Coroa de cristais na base da ponta segurando o cristal giratório
  const calyxGroup = new THREE.Group();
  calyxGroup.position.y = 0.342;
  scepter.add(calyxGroup);

  const calyxBand = new THREE.Mesh(
    applyVerticalVertexGradient(
      new THREE.CylinderGeometry(0.036, 0.018, 0.036, 8, 1),
      cDeepNavy,
      cSapphire
    ),
    darkCrystalMat
  );
  calyxBand.position.y = 0.014;
  calyxGroup.add(calyxBand);

  const majorPointGeo = createCrystalPrismGeometry({
    width: 0.02,
    height: 0.088,
    depth: 0.016,
    sides: 6,
    tipRatio: 0.58,
    rootDrop: 0.012,
    topWidthScale: 0.85,
    baseColor: cDeepNavy,
    midColor: cRoyal,
    tipColor: cIce,
  });
  const minorPointGeo = createCrystalPrismGeometry({
    width: 0.014,
    height: 0.058,
    depth: 0.012,
    sides: 6,
    tipRatio: 0.65,
    rootDrop: 0.008,
    topWidthScale: 0.88,
    baseColor: cRoyal,
    midColor: cAzure,
    tipColor: cIce,
  });

  // 8 pontas cristalinas alternadas (estilo coroa de cristal) em torno do cálice
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const isMajor = i % 2 === 0;
    const ptMesh = new THREE.Mesh(
      isMajor ? majorPointGeo : minorPointGeo,
      isMajor ? darkCrystalMat : crystalGradMat
    );
    const radius = isMajor ? 0.033 : 0.036;
    ptMesh.position.set(Math.sin(a) * radius, 0.022, Math.cos(a) * radius);
    ptMesh.rotation.order = 'YXZ';
    ptMesh.rotation.y = a;
    ptMesh.rotation.x = isMajor ? 0.34 : 0.44;
    ptMesh.castShadow = true;
    calyxGroup.add(ptMesh);
  }

  // 4 garras delicadas em prata glacial emoldurando o cristal flutuante
  for (let c = 0; c < 4; c++) {
    const a = (c / 4) * Math.PI * 2 + Math.PI * 0.25;
    const sinA = Math.sin(a);
    const cosA = Math.cos(a);
    const arcCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sinA * 0.018, 0.015, cosA * 0.018),
      new THREE.Vector3(sinA * 0.054, 0.075, cosA * 0.054),
      new THREE.Vector3(sinA * 0.042, 0.125, cosA * 0.042),
    ]);
    const arc = new THREE.Mesh(
      new THREE.TubeGeometry(arcCurve, 10, 0.0032, 6, false),
      silverSettingMat
    );
    calyxGroup.add(arc);
  }

  // 3. Cristal principal na ponta que gira continuamente (com núcleo luminoso e fragmentos orbitais)
  const tipSpinPivot = new THREE.Group();
  tipSpinPivot.name = 'SpinningCrystalTip';
  tipSpinPivot.userData.isSpinningScepterCrystal = true;
  tipSpinPivot.userData.baseY = 0.468;
  tipSpinPivot.position.y = 0.468;
  scepter.add(tipSpinPivot);

  // Metade superior alta lapidada em degradê azul-escuro -> azul-gelo translúcido
  const upperCrystal = new THREE.Mesh(
    createCrystalPrismGeometry({
      width: 0.056,
      height: 0.098,
      depth: 0.052,
      sides: 6,
      tipRatio: 0.36,
      rootDrop: 0.004,
      topWidthScale: 0.94,
      baseColor: cRoyal,
      midColor: cAzure,
      tipColor: cIce,
    }),
    crystalGradMat
  );
  upperCrystal.castShadow = true;

  // Metade inferior chanfrada em azul-safira profundo formando um cristal bipiramidal perfeito
  const lowerCrystal = new THREE.Mesh(
    createCrystalPrismGeometry({
      width: 0.056,
      height: 0.068,
      depth: 0.052,
      sides: 6,
      tipRatio: 0.32,
      rootDrop: 0.004,
      topWidthScale: 0.94,
      baseColor: cRoyal,
      midColor: cSapphire,
      tipColor: cDeepNavy,
    }),
    crystalGradMat
  );
  lowerCrystal.rotation.x = Math.PI;
  lowerCrystal.castShadow = true;

  // Núcleo central de gema losango ultra brilhante dentro do cristal giratório
  const innerGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.024, 0), iceGemMat);
  innerGem.scale.set(0.75, 1.55, 0.75);

  // 4 pequenos cristais verticais satélites que giram juntos ao redor da ponta
  const shardGeo = createCrystalPrismGeometry({
    width: 0.014,
    height: 0.044,
    depth: 0.012,
    sides: 6,
    tipRatio: 0.52,
    rootDrop: 0.014,
    topWidthScale: 0.86,
    baseColor: cSapphire,
    midColor: cAzure,
    tipColor: cIce,
  });
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const shard = new THREE.Mesh(shardGeo, crystalGradMat);
    shard.position.set(Math.sin(a) * 0.054, -0.012, Math.cos(a) * 0.054);
    shard.rotation.order = 'YXZ';
    shard.rotation.y = a;
    shard.rotation.x = 0.16;
    tipSpinPivot.add(shard);
  }

  tipSpinPivot.add(upperCrystal, lowerCrystal, innerGem);

  // Anel orbital fino que gira em sentido contrário ao redor do cristal
  const haloPivot = new THREE.Group();
  haloPivot.userData.isSpinningScepterHalo = true;
  haloPivot.userData.baseY = 0.468;
  haloPivot.position.y = 0.468;

  const haloRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.068, 0.0024, 8, 28),
    silverSettingMat
  );
  haloRing.rotation.x = Math.PI * 0.42;
  haloPivot.add(haloRing);

  for (let d = 0; d < 4; d++) {
    const a = (d / 4) * Math.PI * 2;
    const gemNode = new THREE.Mesh(new THREE.OctahedronGeometry(0.0085, 0), iceGemMat);
    gemNode.scale.set(0.72, 1.35, 0.72);
    gemNode.position.set(
      Math.cos(a) * 0.068,
      Math.sin(a) * 0.068 * Math.cos(Math.PI * 0.42),
      Math.sin(a) * 0.068 * Math.sin(Math.PI * 0.42)
    );
    haloPivot.add(gemNode);
  }
  scepter.add(haloPivot);

  return scepter;
}

/** Constrói cetro negro com cristal vermelho na ponta que dispara raios elétricos, ou cetro de cristal azul */
function buildLightningCrystalScepter3DGroup(
  item: ClothingItem,
  mat: THREE.Material,
  secMat: THREE.Material,
  trimMat: THREE.Material
): THREE.Group {
  const scepter = new THREE.Group();
  const idLower = (item.id || '').toLowerCase();
  const isBlueCrystalScepter =
    idLower === 'legendary_cetro_cristal_azul' ||
    (idLower.includes('cristal') && idLower.includes('azul')) ||
    (item.threeSpec?.finish === 'crystal' &&
      !idLower.includes('raios') &&
      item.pattern !== 'neon' &&
      (idLower.includes('azul') ||
        idLower.includes('cristal') ||
        item.swatchColor?.toLowerCase() === '#1d4ed8' ||
        item.swatchColor?.toLowerCase() === '#2563eb'));

  if (isBlueCrystalScepter) {
    return buildBlueCrystalScepter3DGroup();
  }

  const isLightning =
    idLower.includes('raios') ||
    idLower.includes('cristal') ||
    item.pattern === 'neon';

  if (!isLightning) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.007, 0.58, 10), trimMat);
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.034, 0), mat);
    orb.position.y = 0.3;
    scepter.add(rod, orb);
    return scepter;
  }

  const obsidianMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(item.secondaryColor || '#0D0D12'),
    roughness: 0.2,
    metalness: 0.8,
    clearcoat: 0.85,
  });

  const darkAccentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(item.accentColor || '#1C1C26'),
    roughness: 0.25,
    metalness: 0.9,
  });

  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: 0xff1f3d,
    emissive: 0xdc2626,
    emissiveIntensity: 0.95,
    roughness: 0.06,
    metalness: 0.15,
    clearcoat: 1,
    transparent: true,
    opacity: 0.92,
  });

  const coreMat = new THREE.MeshBasicMaterial({ color: 0xff8095 });

  const lightningMat = new THREE.MeshBasicMaterial({
    color: 0xff3b5c,
  });

  // Haste longa preta em obsidiana com ponteira inferior
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.008, 0.58, 12), obsidianMat);
  rod.position.y = 0.06;
  rod.castShadow = true;
  scepter.add(rod);

  const bottomTip = new THREE.Mesh(new THREE.ConeGeometry(0.01, 0.055, 8), darkAccentMat);
  bottomTip.rotation.x = Math.PI;
  bottomTip.position.y = -0.255;
  scepter.add(bottomTip);

  for (const ry of [-0.08, 0.12, 0.32]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.015, 0.004, 8, 16), darkAccentMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = ry;
    scepter.add(ring);
  }

  // Garras negras segurando o cristal vermelho no topo
  for (let c = 0; c < 4; c++) {
    const ang = (c / 4) * Math.PI * 2;
    const clawCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(ang) * 0.012, 0.32, Math.sin(ang) * 0.012),
      new THREE.Vector3(Math.cos(ang) * 0.042, 0.37, Math.sin(ang) * 0.042),
      new THREE.Vector3(Math.cos(ang) * 0.026, 0.43, Math.sin(ang) * 0.026),
    ]);
    const claw = new THREE.Mesh(new THREE.TubeGeometry(clawCurve, 10, 0.0045, 6, false), obsidianMat);
    scepter.add(claw);
  }

  // Cristal vermelho facetado na ponta
  const crystalHolder = new THREE.Group();
  crystalHolder.position.y = 0.415;

  const crystalOuter = new THREE.Mesh(new THREE.OctahedronGeometry(0.04, 0), crystalMat);
  crystalOuter.scale.set(0.84, 1.65, 0.84);
  const crystalCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.02, 0), coreMat);
  crystalCore.scale.set(0.8, 1.5, 0.8);
  crystalHolder.add(crystalOuter, crystalCore);

  // Raios elétricos vermelhos saindo do cristal
  for (let b = 0; b < 6; b++) {
    const angle = (b / 6) * Math.PI * 2;
    const tilt = 0.45 + (b % 2) * 0.35;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const boltCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(dx * 0.045, 0.032 * tilt, dz * 0.045),
      new THREE.Vector3(dx * 0.072 + dz * 0.025, 0.068 * tilt, dz * 0.072 - dx * 0.025),
      new THREE.Vector3(dx * 0.12 - dz * 0.018, 0.092 * tilt, dz * 0.12 + dx * 0.018),
      new THREE.Vector3(dx * 0.165, 0.125 * tilt, dz * 0.165),
    ]);
    const bolt = new THREE.Mesh(
      new THREE.TubeGeometry(boltCurve, 12, 0.0034, 5, false),
      lightningMat
    );
    bolt.userData.isScepterLightningBolt = b;
    crystalHolder.add(bolt);
  }

  scepter.add(crystalHolder);
  return scepter;
}

function buildFlyingDragon3DGroup(
  item: ClothingItem,
  mat: THREE.Material,
  secMat: THREE.Material,
  trimMat: THREE.Material
): THREE.Group {
  const dragon = new THREE.Group();
  dragon.name = 'FlyingDragonCompanion';

  const bodyMat = mat;
  const wingMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(item.accentColor || '#F59E0B'),
    emissive: new THREE.Color(item.secondaryColor || '#F59E0B'),
    emissiveIntensity: 0.3,
    roughness: 0.25,
    metalness: 0.2,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.85,
  });

  // Torso escultural do dragãozinho
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.058, 18, 16), bodyMat);
  torso.scale.set(0.88, 0.95, 1.38);
  dragon.add(torso);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.044, 14, 12), trimMat);
  belly.scale.set(0.75, 0.78, 1.25);
  belly.position.set(0, -0.014, 0.01);
  dragon.add(belly);

  // Pescoço e cabeça fofa com focinho, chifres dourados e olhos brilhantes
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.032, 0.068, 12), bodyMat);
  neck.position.set(0, 0.058, 0.056);
  neck.rotation.x = 0.45;
  dragon.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 14), bodyMat);
  head.scale.set(0.95, 0.88, 1.15);
  head.position.set(0, 0.092, 0.088);
  dragon.add(head);

  const snout = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.024, 6, 12), bodyMat);
  snout.rotation.x = Math.PI / 2;
  snout.position.set(0, 0.084, 0.13);
  dragon.add(snout);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 10, 10), eyeMat);
    eye.position.set(side * 0.024, 0.098, 0.122);
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.009, 0.042, 8), secMat);
    horn.position.set(side * 0.02, 0.126, 0.072);
    horn.rotation.x = -0.45;
    horn.rotation.z = side * -0.32;
    dragon.add(eye, horn);
  }

  // Cauda curva com ponta de lança dourada
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.14, 10), bodyMat);
  tail.rotation.x = -Math.PI * 0.42;
  tail.position.set(0, -0.016, -0.115);
  const tailTip = new THREE.Mesh(new THREE.OctahedronGeometry(0.016, 0), trimMat);
  tailTip.position.set(0, -0.032, -0.185);
  dragon.add(tail, tailTip);

  // Cristas nas costas
  for (let c = 0; c < 3; c++) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.026, 6), trimMat);
    spike.position.set(0, 0.056 - c * 0.012, 0.015 - c * 0.036);
    spike.rotation.x = -0.3;
    dragon.add(spike);
  }

  // Asas articuladas esquerda e direita para baterem continuamente
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.quadraticCurveTo(0.09, 0.075, 0.18, 0.05);
  wingShape.quadraticCurveTo(0.14, -0.015, 0.12, -0.055);
  wingShape.quadraticCurveTo(0.065, -0.025, 0, -0.04);
  wingShape.closePath();
  const wingGeo = new THREE.ShapeGeometry(wingShape);

  for (const side of [-1, 1]) {
    const wingPivot = new THREE.Group();
    wingPivot.userData.isFlyingDragonWing = side;
    wingPivot.position.set(side * 0.034, 0.038, -0.005);

    const wingMembrane = new THREE.Mesh(wingGeo, wingMat);
    if (side === -1) {
      wingMembrane.scale.x = -1;
    }
    wingMembrane.rotation.x = -0.28;
    const wingSpar = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.003, 0.16, 8), secMat);
    wingSpar.rotation.z = side * -Math.PI * 0.36;
    wingSpar.position.set(side * 0.072, 0.028, 0.004);
    wingPivot.add(wingMembrane, wingSpar);
    dragon.add(wingPivot);
  }

  // Aura sutil mágica
  dragon.rotation.y = -0.25;
  return dragon;
}

function buildBlackEclipseDragon3DGroup(
  item: ClothingItem,
  _mat: THREE.Material,
  _secMat: THREE.Material,
  _trimMat: THREE.Material
): THREE.Group {
  const dragon = new THREE.Group();
  dragon.name = 'BlackEclipseDragonCompanion';

  const bodyRoot = new THREE.Group();
  bodyRoot.userData.isBlackDragonBodyRoot = true;
  dragon.add(bodyRoot);

  const scaleMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(item.swatchColor || '#0B0B10'),
    roughness: 0.32,
    metalness: 0.28,
    clearcoat: 0.42,
    clearcoatRoughness: 0.25,
  });
  const bellyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(item.secondaryColor || '#171722'),
    roughness: 0.5,
    metalness: 0.18,
  });
  const wingMembraneMat = new THREE.MeshPhysicalMaterial({
    color: 0x0d0d14,
    emissive: 0x160409,
    emissiveIntensity: 0.25,
    roughness: 0.42,
    metalness: 0.16,
    transparent: true,
    opacity: 0.94,
    side: THREE.DoubleSide,
  });
  const redEyeMat = new THREE.MeshStandardMaterial({
    color: 0xff1e38,
    emissive: 0xff1128,
    emissiveIntensity: 1.55,
    roughness: 0.08,
  });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x050508 });
  const redDiamondMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(item.accentColor || '#EF4444'),
    emissive: 0xdc2626,
    emissiveIntensity: 0.9,
    roughness: 0.06,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    reflectivity: 1.0,
  });
  const clawMat = new THREE.MeshStandardMaterial({
    color: 0x24242e,
    roughness: 0.25,
    metalness: 0.65,
  });

  // Torso dracônico negro musculoso (patas tocam exatamente y = 0 quando pousado)
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.088, 20, 16), scaleMat);
  torso.scale.set(0.76, 0.84, 1.52);
  torso.position.set(0, 0.205, 0);
  torso.castShadow = true;
  bodyRoot.add(torso);

  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.068, 16, 14), bellyMat);
  chest.scale.set(0.78, 0.85, 1.25);
  chest.position.set(0, 0.185, 0.032);
  bodyRoot.add(chest);

  // Cristas dorsais negras
  for (let i = 0; i < 5; i++) {
    const spine = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.034, 6), clawMat);
    spine.position.set(0, 0.275 - i * 0.008, 0.068 - i * 0.044);
    spine.rotation.x = -0.45;
    bodyRoot.add(spine);
  }

  // Pescoço e cabeça articulada para olhar suavemente para os lados
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.046, 0.105, 14), scaleMat);
  neck.position.set(0, 0.268, 0.125);
  neck.rotation.x = 0.56;
  neck.castShadow = true;
  bodyRoot.add(neck);

  const headPivot = new THREE.Group();
  headPivot.userData.isBlackDragonHead = true;
  headPivot.position.set(0, 0.322, 0.165);
  bodyRoot.add(headPivot);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.058, 18, 16), scaleMat);
  cranium.scale.set(0.92, 0.84, 1.18);
  cranium.castShadow = true;
  headPivot.add(cranium);

  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.042, 0.072), scaleMat);
  snout.position.set(0, -0.01, 0.068);
  snout.castShadow = true;
  headPivot.add(snout);

  const lowerJaw = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.018, 0.062), bellyMat);
  lowerJaw.position.set(0, -0.032, 0.062);
  headPivot.add(lowerJaw);

  for (const side of [-1, 1]) {
    // Olhos vermelhos brilhantes com pupila dracônica vertical
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0135, 12, 10), redEyeMat);
    eye.scale.set(0.85, 0.95, 1.1);
    eye.position.set(side * 0.036, 0.014, 0.046);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0058, 8, 8), pupilMat);
    pupil.scale.set(0.45, 1.25, 0.65);
    pupil.position.set(side * 0.038, 0.014, 0.056);

    // Chifres negros recurvados
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.075, 8), clawMat);
    horn.position.set(side * 0.034, 0.055, -0.025);
    horn.rotation.x = -0.82;
    horn.rotation.z = side * -0.3;

    const cheekSpike = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.028, 6), clawMat);
    cheekSpike.position.set(side * 0.048, -0.008, 0.012);
    cheekSpike.rotation.z = side * -1.1;
    cheekSpike.rotation.x = -0.35;

    headPivot.add(eye, pupil, horn, cheekSpike);
  }

  // 4 Patas dracônicas articuladas com garras (pousam perfeitamente no chão y = 0)
  const legConfigs: Array<{ x: number; z: number; corner: number }> = [
    { x: -0.054, z: 0.082, corner: 0 },
    { x: 0.054, z: 0.082, corner: 1 },
    { x: -0.058, z: -0.072, corner: 2 },
    { x: 0.058, z: -0.072, corner: 3 },
  ];

  for (const cfg of legConfigs) {
    const legPivot = new THREE.Group();
    legPivot.userData.isBlackDragonLeg = cfg.corner;
    legPivot.position.set(cfg.x, 0.165, cfg.z);

    const upperLeg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.017, 0.138, 12),
      scaleMat
    );
    upperLeg.position.y = -0.072;
    upperLeg.castShadow = true;

    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 10), scaleMat);
    paw.scale.set(1.02, 0.65, 1.32);
    paw.position.set(0, -0.15, 0.012);
    paw.castShadow = true;

    legPivot.add(upperLeg, paw);
    for (let c = -1; c <= 1; c++) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.0045, 0.022, 6), clawMat);
      claw.rotation.x = Math.PI * 0.44;
      claw.position.set(c * 0.011, -0.155, 0.042);
      legPivot.add(claw);
    }

    bodyRoot.add(legPivot);
  }

  // Cauda dracônica articulada com ponta em diamante negro/vermelho
  const tailPivot = new THREE.Group();
  tailPivot.userData.isBlackDragonTail = true;
  tailPivot.position.set(0, 0.21, -0.125);
  bodyRoot.add(tailPivot);

  for (let i = 0; i < 6; i++) {
    const radius = 0.024 - i * 0.0026;
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.85, radius, 0.048, 10),
      scaleMat
    );
    seg.rotation.x = -Math.PI * 0.42 - i * 0.04;
    seg.position.set(0, -i * 0.012, -0.022 - i * 0.038);
    tailPivot.add(seg);
  }
  const tailSpade = new THREE.Mesh(new THREE.OctahedronGeometry(0.02, 0), redDiamondMat);
  tailSpade.scale.set(0.85, 0.45, 1.5);
  tailSpade.position.set(0, -0.072, -0.25);
  tailPivot.add(tailSpade);

  // Asas dracônicas negras recortadas com diamantes vermelhos nas pontas de cada asa
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.lineTo(0.14, 0.14);
  wingShape.lineTo(0.35, 0.16);
  wingShape.quadraticCurveTo(0.28, 0.05, 0.31, -0.02);
  wingShape.quadraticCurveTo(0.21, 0.01, 0.2, -0.07);
  wingShape.quadraticCurveTo(0.12, -0.02, 0.09, -0.08);
  wingShape.quadraticCurveTo(0.04, -0.03, 0, -0.05);
  wingShape.closePath();
  const wingGeo = new THREE.ShapeGeometry(wingShape);

  for (const side of [-1, 1]) {
    const wingPivot = new THREE.Group();
    wingPivot.userData.isBlackDragonWing = side;
    wingPivot.position.set(side * 0.042, 0.255, 0.02);

    const wingMembrane = new THREE.Mesh(wingGeo, wingMembraneMat);
    if (side === -1) {
      wingMembrane.scale.x = -1;
    }
    wingMembrane.rotation.x = -0.24;
    wingMembrane.castShadow = true;

    // Armação óssea dracônica
    const innerSpar = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0045, 0.195, 8), scaleMat);
    innerSpar.position.set(side * 0.07, 0.068, 0.016);
    innerSpar.rotation.z = side * -Math.PI * 0.25;

    const outerSpar = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.003, 0.21, 8), scaleMat);
    outerSpar.position.set(side * 0.245, 0.145, 0.035);
    outerSpar.rotation.z = side * -Math.PI * 0.47;

    // Diamante vermelho brilhante incrustado na ponta principal da asa
    const tipDiamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.026, 0), redDiamondMat);
    tipDiamond.scale.set(0.88, 1.32, 0.72);
    tipDiamond.position.set(side * 0.355, 0.155, 0.038);
    tipDiamond.rotation.z = side * -0.45;
    tipDiamond.userData.isBlackDragonWingDiamond = side;

    // Diamante vermelho secundário na segunda ponta da asa
    const midDiamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.017, 0), redDiamondMat);
    midDiamond.scale.set(0.85, 1.25, 0.72);
    midDiamond.position.set(side * 0.31, -0.018, -0.004);
    midDiamond.rotation.z = side * -0.8;

    wingPivot.add(wingMembrane, innerSpar, outerSpar, tipDiamond, midDiamond);
    bodyRoot.add(wingPivot);
  }

  return dragon;
}

/** Geometria orgânica esculpida do tronco sentado do Tigre Branco com peito largo, dorso arqueado e garupa apoiada */
function createSculptedTigerBodyGeometry(): THREE.BufferGeometry {
  const rings: Array<{
    y: number;
    zCenter: number;
    rx: number;
    rz: number;
    pinch: number;
    ruff: number;
  }> = [
    { y: 0.008, zCenter: -0.09, rx: 0.045, rz: 0.048, pinch: 0, ruff: 0 },
    { y: 0.036, zCenter: -0.095, rx: 0.092, rz: 0.096, pinch: 0, ruff: 0 },
    { y: 0.095, zCenter: -0.09, rx: 0.114, rz: 0.116, pinch: 0.02, ruff: 0 },
    { y: 0.175, zCenter: -0.068, rx: 0.106, rz: 0.112, pinch: 0.04, ruff: 0 },
    { y: 0.255, zCenter: -0.034, rx: 0.094, rz: 0.102, pinch: 0.06, ruff: 0.008 },
    { y: 0.34, zCenter: 0.004, rx: 0.108, rz: 0.114, pinch: 0.04, ruff: 0.018 },
    { y: 0.415, zCenter: 0.026, rx: 0.102, rz: 0.106, pinch: 0.03, ruff: 0.016 },
    { y: 0.468, zCenter: 0.042, rx: 0.076, rz: 0.082, pinch: 0.02, ruff: 0.004 },
    { y: 0.525, zCenter: 0.056, rx: 0.062, rz: 0.066, pinch: 0, ruff: 0 },
  ];

  const radialSegs = 28;
  const stride = radialSegs + 1;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    const v = i / (rings.length - 1);
    for (let j = 0; j <= radialSegs; j++) {
      const angle = -Math.PI + (j / radialSegs) * Math.PI * 2;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);
      const frontWeight = Math.max(0, cosA);
      const backWeight = Math.max(0, -cosA);
      const waistShaping = 1 - r.pinch * Math.pow(Math.abs(sinA), 1.4);
      const chestBulge = r.ruff * Math.pow(frontWeight, 1.5);
      const spineSlope = backWeight * 0.006 * Math.sin(v * Math.PI);

      const x = sinA * r.rx * waistShaping;
      const z = r.zCenter + cosA * r.rz + chestBulge - spineSlope;
      pos.push(x, r.y, z);

      // u = 0.5 no peito frontal (+Z), u = 0/1 na coluna dorsal (-Z) para listras simétricas nas laterais
      const u = 0.5 + angle / (Math.PI * 2);
      uv.push(u, 0.08 + v * 0.84);
    }
  }

  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const v00 = i * stride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = v10 + 1;
      idx.push(v00, v01, v11);
      idx.push(v00, v11, v10);
    }
  }

  // Tampas suaves inferior e superior
  const botCenterIdx = pos.length / 3;
  pos.push(0, 0.004, -0.09);
  uv.push(0.5, 0.05);
  for (let j = 0; j < radialSegs; j++) {
    idx.push(botCenterIdx, j + 1, j);
  }
  const topRingStart = (rings.length - 1) * stride;
  const topCenterIdx = pos.length / 3;
  pos.push(0, 0.532, 0.056);
  uv.push(0.5, 0.95);
  for (let j = 0; j < radialSegs; j++) {
    idx.push(topCenterIdx, topRingStart + j, topRingStart + j + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Geometria orgânica esculpida da cabeça felina do Tigre Branco alinhada com getWhiteTigerFaceTexture */
function createSculptedTigerHeadGeometry(): THREE.BufferGeometry {
  const latSegs = 26;
  const lonSegs = 32;
  const stride = lonSegs + 1;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i <= latSegs; i++) {
    const latFrac = i / latSegs; // 0 = queixo/base, 1 = topo do crânio
    const theta = (1 - latFrac) * Math.PI; // 0 = topo, PI = base
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const latNorm = latFrac * 2 - 1; // -1..+1

    for (let j = 0; j <= lonSegs; j++) {
      const phi = -Math.PI + (j / lonSegs) * Math.PI * 2; // 0 = frente exata (+Z)
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);

      let rx = 0.086;
      let ry = 0.078;
      let rz = 0.088;

      // Alargamento felino nas bochechas/juba lateral
      const cheekBand = Math.exp(-Math.pow((latNorm + 0.14) / 0.42, 2));
      const sideFactor = Math.pow(Math.abs(sinP), 1.3);
      rx += 0.017 * cheekBand * sideFactor * Math.max(0, cosP + 0.45);

      // Leve achatamento na testa + crânio posterior alongado
      if (latNorm > 0.3) {
        ry *= 0.96;
      }

      let x = rx * sinT * sinP;
      let y = ry * cosT;
      let z = rz * sinT * cosP;

      // Ponte nasal inclinada e focinho felino projetado para frente (+Z)
      const frontMask = Math.max(0, cosP);
      const bridgeMask =
        Math.exp(-Math.pow(phi / 0.34, 2)) *
        Math.exp(-Math.pow((latNorm + 0.04) / 0.38, 2));
      const muzzleMask =
        Math.exp(-Math.pow(phi / 0.46, 2)) *
        Math.exp(-Math.pow((latNorm + 0.25) / 0.22, 2));
      const whiskerPadMask =
        Math.exp(-Math.pow((Math.abs(phi) - 0.18) / 0.18, 2)) *
        Math.exp(-Math.pow((latNorm + 0.26) / 0.16, 2));
      const chinMask =
        Math.exp(-Math.pow(phi / 0.38, 2)) *
        Math.exp(-Math.pow((latNorm + 0.56) / 0.18, 2));

      // Leve recuo nas órbitas para encaixe profundo dos olhos âmbar
      const eyeSocketMask =
        Math.exp(-Math.pow((Math.abs(phi) - 0.45) / 0.16, 2)) *
        Math.exp(-Math.pow((latNorm - 0.06) / 0.16, 2));

      z += 0.022 * bridgeMask + 0.046 * muzzleMask + 0.014 * whiskerPadMask + 0.024 * chinMask;
      z -= 0.008 * eyeSocketMask * frontMask;
      y -= 0.006 * muzzleMask + 0.012 * chinMask;
      x *= 1 + 0.08 * whiskerPadMask;

      pos.push(x, y, z);

      // Mapeia coordenadas UV exatamente sobre getWhiteTigerFaceTexture (u=0.5 frente, v~0.5 olhos, v~0.39 bigodes)
      const u = 0.5 + THREE.MathUtils.clamp(phi / (Math.PI * 1.15), -0.485, 0.485);
      const v = THREE.MathUtils.clamp(0.49 + latNorm * 0.44, 0.04, 0.96);
      uv.push(u, v);
    }
  }

  for (let i = 0; i < latSegs; i++) {
    for (let j = 0; j < lonSegs; j++) {
      const v00 = i * stride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = v10 + 1;
      idx.push(v00, v01, v11);
      idx.push(v00, v11, v10);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Cria pata dianteira muscular contínua com 4 dedos arredondados assentada em y = 0 */
function createSculptedTigerFrontLegGroup(
  side: -1 | 1,
  furMat: THREE.Material,
  darkMat: THREE.Material
): THREE.Group {
  const legGrp = new THREE.Group();
  const rings: Array<{ y: number; zOff: number; rx: number; rz: number }> = [
    { y: 0.003, zOff: 0.024, rx: 0.036, rz: 0.044 },
    { y: 0.026, zOff: 0.014, rx: 0.032, rz: 0.038 },
    { y: 0.078, zOff: 0.002, rx: 0.028, rz: 0.031 },
    { y: 0.165, zOff: 0.004, rx: 0.031, rz: 0.034 },
    { y: 0.255, zOff: 0.008, rx: 0.036, rz: 0.04 },
    { y: 0.345, zOff: -0.006, rx: 0.042, rz: 0.046 },
  ];

  const radSegs = 20;
  const stride = radSegs + 1;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    const v = i / (rings.length - 1);
    for (let j = 0; j <= radSegs; j++) {
      const a = -Math.PI + (j / radSegs) * Math.PI * 2;
      const sinA = Math.sin(a);
      const cosA = Math.cos(a);
      // Sulcos suaves entre os 4 dedos apenas na região da pata (v < 0.2)
      let toeBump = 1;
      if (i <= 1 && cosA > 0.15) {
        toeBump = 1 + 0.08 * Math.cos(sinA * Math.PI * 3.5);
      }
      pos.push(sinA * r.rx * toeBump, r.y, r.zOff + cosA * r.rz * toeBump);
      // Mantém frente/interno claros e face externa/traseira listradas
      const u = side === -1 ? 0.42 - a / (Math.PI * 2.4) : 0.58 + a / (Math.PI * 2.4);
      uv.push(THREE.MathUtils.clamp(u, 0.03, 0.97), 0.12 + v * 0.78);
    }
  }

  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < radSegs; j++) {
      const v00 = i * stride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = v10 + 1;
      idx.push(v00, v01, v11);
      idx.push(v00, v11, v10);
    }
  }

  const botCenter = pos.length / 3;
  pos.push(0, 0, 0.02);
  uv.push(0.5, 0.05);
  for (let j = 0; j < radSegs; j++) {
    idx.push(botCenter, j + 1, j);
  }
  const topStart = (rings.length - 1) * stride;
  const topCenter = pos.length / 3;
  pos.push(0, 0.355, -0.006);
  uv.push(0.5, 0.95);
  for (let j = 0; j < radSegs; j++) {
    idx.push(topCenter, topStart + j, topStart + j + 1);
  }

  const legGeo = new THREE.BufferGeometry();
  legGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  legGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  legGeo.setIndex(idx);
  legGeo.computeVertexNormals();

  const legMesh = new THREE.Mesh(legGeo, furMat);
  legMesh.castShadow = true;
  legMesh.receiveShadow = true;
  legGrp.add(legMesh);

  // 4 dedos felinos esculpidos assentados no chão + micro-unhas discretas
  for (let t = 0; t < 4; t++) {
    const frac = (t - 1.5) / 1.5; // -1..+1
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.0125, 10, 8), furMat);
    toe.scale.set(0.82, 0.72, 1.38);
    toe.position.set(frac * 0.022, 0.009, 0.054 - Math.abs(frac) * 0.008);
    toe.castShadow = true;
    legGrp.add(toe);

    const claw = new THREE.Mesh(new THREE.ConeGeometry(0.0024, 0.009, 6), darkMat);
    claw.rotation.x = Math.PI * 0.48;
    claw.position.set(frac * 0.022, 0.006, 0.068 - Math.abs(frac) * 0.008);
    legGrp.add(claw);
  }

  return legGrp;
}

/** Constrói a mascote 3D orgânica do Tigre Branco sentado ao lado do avatar (baseada em image_4.png e image_5) */
function buildWhiteTiger3DGroup(
  item: ClothingItem,
  _mat: THREE.Material,
  _secMat: THREE.Material,
  _trimMat: THREE.Material
): THREE.Group {
  const tiger = new THREE.Group();
  tiger.name = 'WhiteTigerCompanion';

  const furTex = getWhiteTigerFurTexture();
  const faceTex = getWhiteTigerFaceTexture();
  const amberEyeTex = getTigerAmberEyeTexture();

  const whiteFurMat = new THREE.MeshPhysicalMaterial({
    map: furTex,
    color: 0xffffff,
    roughness: 0.74,
    metalness: 0.02,
    sheen: 0.62,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color('#f1f5f9'),
  });

  const faceFurMat = new THREE.MeshPhysicalMaterial({
    map: faceTex,
    color: 0xffffff,
    roughness: 0.7,
    metalness: 0.02,
    sheen: 0.56,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color('#f8fafc'),
  });

  const darkFurMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(item.secondaryColor || '#191416'),
    roughness: 0.72,
    sheen: 0.35,
  });

  const pinkNoseMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#EFA3A9'),
    roughness: 0.36,
    clearcoat: 0.45,
    clearcoatRoughness: 0.28,
  });

  const innerEarMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#D8CDD2'),
    roughness: 0.78,
  });

  const amberEyeMat = new THREE.MeshPhysicalMaterial({
    map: amberEyeTex,
    color: 0xffffff,
    emissive: new THREE.Color('#D97706'),
    emissiveIntensity: 0.16,
    roughness: 0.05,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });

  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x070607 });

  const leatherCollarMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#1B1920'),
    roughness: 0.36,
    metalness: 0.24,
    clearcoat: 0.45,
  });

  const goldCollarMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#D4AF37'),
    emissive: new THREE.Color('#78550A'),
    emissiveIntensity: 0.12,
    roughness: 0.18,
    metalness: 0.92,
    clearcoat: 0.7,
  });

  const rubyCollarMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#DC2626'),
    emissive: new THREE.Color('#7F1D1D'),
    emissiveIntensity: 0.25,
    roughness: 0.14,
    metalness: 0.12,
    clearcoat: 0.95,
  });

  const bodyRoot = new THREE.Group();
  bodyRoot.userData.isSeatedTigerBody = true;
  tiger.add(bodyRoot);

  // 1. Torso e garupa sentada esculpidos organicamente
  const bodyMesh = new THREE.Mesh(createSculptedTigerBodyGeometry(), whiteFurMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyRoot.add(bodyMesh);

  // 2. Coleira luxuosa escura com detalhes dourados e rubi (como em image_4.png)
  const collarGroup = new THREE.Group();
  collarGroup.position.set(0, 0.466, 0.048);
  collarGroup.rotation.x = 0.28;

  const collarBand = new THREE.Mesh(
    new THREE.TorusGeometry(0.074, 0.0155, 14, 32),
    leatherCollarMat
  );
  collarBand.rotation.x = Math.PI / 2;
  collarBand.scale.set(0.96, 1.05, 1.0);
  collarBand.castShadow = true;
  collarGroup.add(collarBand);

  // Bordas metálicas douradas da coleira
  for (const dy of [-0.011, 0.011]) {
    const goldRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.0755, 0.0038, 10, 32),
      goldCollarMat
    );
    goldRim.rotation.x = Math.PI / 2;
    goldRim.scale.set(0.96, 1.05, 1.0);
    goldRim.position.y = dy;
    collarGroup.add(goldRim);
  }

  // Placa frontal dourada ornamental da coleira
  const frontMedallion = new THREE.Mesh(
    new THREE.CylinderGeometry(0.017, 0.017, 0.012, 16),
    goldCollarMat
  );
  frontMedallion.rotation.x = Math.PI / 2;
  frontMedallion.position.set(0, -0.002, 0.088);
  collarGroup.add(frontMedallion);

  const frontMedallionGem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.008, 0),
    rubyCollarMat
  );
  frontMedallionGem.scale.set(0.9, 1.15, 0.65);
  frontMedallionGem.position.set(0, -0.002, 0.095);
  collarGroup.add(frontMedallionGem);

  // Detalhes laterais em rubi vermelho e argolas douradas na coleira (image_4.png)
  for (const ang of [-1.05, -0.52, 0.52, 1.05]) {
    const rOut = 0.084;
    const rubyPanel = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.015, 0.01), rubyCollarMat);
    rubyPanel.position.set(Math.sin(ang) * rOut * 0.96, 0, Math.cos(ang) * rOut * 1.04);
    rubyPanel.rotation.y = ang;
    const goldStud = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 8, 8), goldCollarMat);
    goldStud.position.set(
      Math.sin(ang + 0.25) * rOut * 0.97,
      0,
      Math.cos(ang + 0.25) * rOut * 1.05
    );
    collarGroup.add(rubyPanel, goldStud);
  }
  bodyRoot.add(collarGroup);

  // 3. Cabeça felina esculpida articulada com olhos âmbar-dourados expressivos
  const headPivot = new THREE.Group();
  headPivot.userData.isTigerHead = true;
  headPivot.position.set(0, 0.562, 0.072);
  bodyRoot.add(headPivot);

  const headMesh = new THREE.Mesh(createSculptedTigerHeadGeometry(), faceFurMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headPivot.add(headMesh);

  // Nariz triangular rosado suave no topo do focinho
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.0165, 14, 12), pinkNoseMat);
  nose.scale.set(1.22, 0.78, 0.85);
  nose.position.set(0, -0.011, 0.13);
  headPivot.add(nose);

  const noseBridgePad = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 10), faceFurMat);
  noseBridgePad.scale.set(1.05, 0.8, 1.25);
  noseBridgePad.position.set(0, -0.002, 0.118);
  headPivot.add(noseBridgePad);

  for (const side of [-1, 1] as const) {
    // Orelhas arredondadas esculpidas (frente branco/acinzentado, verso com marca negra)
    const earGrp = new THREE.Group();
    earGrp.position.set(side * 0.068, 0.064, -0.01);
    earGrp.rotation.z = side * -0.34;
    earGrp.rotation.y = side * 0.22;
    earGrp.rotation.x = 0.14;

    const earOuter = new THREE.Mesh(new THREE.SphereGeometry(0.025, 14, 12), whiteFurMat);
    earOuter.scale.set(0.95, 1.15, 0.48);
    earOuter.castShadow = true;

    const earInner = new THREE.Mesh(new THREE.SphereGeometry(0.016, 12, 10), innerEarMat);
    earInner.scale.set(0.88, 1.02, 0.34);
    earInner.position.set(0, -0.002, 0.006);

    const earBackPatch = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), darkFurMat);
    earBackPatch.scale.set(0.86, 0.96, 0.38);
    earBackPatch.position.set(0, 0.002, -0.007);

    earGrp.add(earOuter, earInner, earBackPatch);
    headPivot.add(earGrp);

    // Olhos âmbar-dourados brilhantes com pupila vertical e contorno escuro
    const eyeSocket = new THREE.Group();
    eyeSocket.position.set(side * 0.036, 0.012, 0.078);
    eyeSocket.rotation.y = side * 0.24;

    const eyeRim = new THREE.Mesh(new THREE.SphereGeometry(0.0155, 14, 12), darkFurMat);
    eyeRim.scale.set(1.08, 0.9, 0.72);

    const eyeBall = new THREE.Mesh(new THREE.SphereGeometry(0.0138, 16, 14), amberEyeMat);
    eyeBall.scale.set(0.98, 0.94, 0.85);
    eyeBall.rotation.y = -Math.PI * 0.5; // Alinha o centro da textura radial para +Z local
    eyeBall.position.z = 0.0028;

    const slitPupil = new THREE.Mesh(new THREE.SphereGeometry(0.0062, 10, 10), pupilMat);
    slitPupil.scale.set(0.42, 1.28, 0.55);
    slitPupil.position.z = 0.0115;

    eyeSocket.add(eyeRim, eyeBall, slitPupil);
    headPivot.add(eyeSocket);
  }

  // 4. Patas dianteiras esculpidas assentadas no pedestal (y = 0)
  for (const side of [-1, 1] as const) {
    const frontLeg = createSculptedTigerFrontLegGroup(side, whiteFurMat, darkFurMat);
    frontLeg.position.set(side * 0.064, 0, 0.068);
    bodyRoot.add(frontLeg);

    // Coxa traseira dobrada sentada contra o flanco + pata traseira apoiada no chão
    const thighGrp = new THREE.Group();
    thighGrp.position.set(side * 0.088, 0.095, -0.072);

    const haunch = new THREE.Mesh(new THREE.SphereGeometry(0.066, 18, 14), whiteFurMat);
    haunch.scale.set(0.76, 1.18, 1.15);
    haunch.rotation.x = 0.42;
    haunch.rotation.z = side * -0.14;
    haunch.castShadow = true;
    haunch.receiveShadow = true;

    const hock = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 12), whiteFurMat);
    hock.scale.set(0.84, 1.32, 0.98);
    hock.position.set(side * 0.008, -0.048, 0.036);
    hock.rotation.x = 0.72;
    hock.castShadow = true;

    const hindPaw = new THREE.Mesh(new THREE.SphereGeometry(0.034, 14, 12), whiteFurMat);
    hindPaw.scale.set(0.98, 0.52, 1.48);
    hindPaw.position.set(side * 0.016, -0.081, 0.068);
    hindPaw.castShadow = true;

    thighGrp.add(haunch, hock, hindPaw);
    for (let t = 0; t < 4; t++) {
      const frac = (t - 1.5) / 1.5;
      const hindToe = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 8, 8), whiteFurMat);
      hindToe.scale.set(0.85, 0.7, 1.3);
      hindToe.position.set(side * 0.016 + frac * 0.019, -0.087, 0.114 - Math.abs(frac) * 0.006);
      thighGrp.add(hindToe);
    }

    bodyRoot.add(thighGrp);
  }

  // 5. Cauda orgânica curvada apoiada suavemente sobre o piso do pedestal
  const tailPivot = new THREE.Group();
  tailPivot.userData.isTigerTail = true;
  tailPivot.position.set(0, 0.056, -0.175);
  bodyRoot.add(tailPivot);

  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(-0.045, -0.025, -0.085),
    new THREE.Vector3(-0.125, -0.032, -0.105),
    new THREE.Vector3(-0.195, -0.022, -0.045),
    new THREE.Vector3(-0.22, 0.018, 0.022),
  ]);
  const tailSegs = 28;
  const tailRadSegs = 12;
  const tailGeo = new THREE.TubeGeometry(tailCurve, tailSegs, 0.021, tailRadSegs, false);
  // Afina suavemente a espessura da cauda até a ponta arredondada e ajusta UVs para faixas negras
  const tPos = tailGeo.attributes.position;
  const tUv = tailGeo.attributes.uv;
  const ringPts = tailRadSegs + 1;
  const _center = new THREE.Vector3();
  const _vert = new THREE.Vector3();
  for (let i = 0; i <= tailSegs; i++) {
    const u = i / tailSegs;
    tailCurve.getPointAt(u, _center);
    const taper = THREE.MathUtils.lerp(1.05, 0.44, Math.pow(u, 0.85));
    for (let j = 0; j < ringPts; j++) {
      const idxV = i * ringPts + j;
      _vert.fromBufferAttribute(tPos, idxV).sub(_center).multiplyScalar(taper).add(_center);
      tPos.setXYZ(idxV, _vert.x, _vert.y, _vert.z);
      // Mapeia na faixa de listras da textura do tigre
      const ringAngle = j / tailRadSegs;
      tUv.setXY(idxV, 0.08 + Math.sin(ringAngle * Math.PI) * 0.16, 0.1 + u * 0.82);
    }
  }
  tailGeo.computeVertexNormals();
  const tailMesh = new THREE.Mesh(tailGeo, whiteFurMat);
  tailMesh.castShadow = true;
  tailPivot.add(tailMesh);

  const tailTipCap = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 10, 8), darkFurMat);
  tailTipCap.position.set(-0.22, 0.018, 0.022);
  tailPivot.add(tailTipCap);

  return tiger;
}

/**
 * Anima mascotes voadores e terrestres (Dragãozinho, Dragão Negro Eclipse e Tigre Branco Lendário) sem alocações por frame.
 */
function smoothstepRange(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function animateAvatarCompanions(root: THREE.Object3D, timeSec: number): void {
  // Ciclo contínuo de 14s para o Dragão Negro Eclipse:
  // 0.0..4.6s: voa ao lado do avatar | 4.6..6.4s: pousa suavemente | 6.4..11.2s: patas no chão olhando p/ os lados | 11.2..13.0s: levanta voo | 13.0..14.0s: voo estável
  const bdCycle = timeSec % 14.0;
  let bdFlightWeight = 1.0;
  if (bdCycle >= 4.6 && bdCycle < 6.4) {
    bdFlightWeight = 1.0 - smoothstepRange(4.6, 6.4, bdCycle);
  } else if (bdCycle >= 6.4 && bdCycle < 11.2) {
    bdFlightWeight = 0.0;
  } else if (bdCycle >= 11.2 && bdCycle < 13.0) {
    bdFlightWeight = smoothstepRange(11.2, 13.0, bdCycle);
  }
  const bdGroundWeight = 1.0 - bdFlightWeight;
  const bdLookEnvelope =
    smoothstepRange(6.45, 7.05, bdCycle) * (1.0 - smoothstepRange(10.55, 11.15, bdCycle));

  root.traverse((obj) => {
    if (obj.userData?.isFlyingCompanion) {
      const bx = typeof obj.userData.baseX === 'number' ? obj.userData.baseX : 0.34;
      const by = typeof obj.userData.baseY === 'number' ? obj.userData.baseY : 0.24;
      const bz = typeof obj.userData.baseZ === 'number' ? obj.userData.baseZ : 0.08;
      obj.position.set(
        bx + Math.sin(timeSec * 1.8) * 0.028,
        by + Math.sin(timeSec * 3.2) * 0.055,
        bz + Math.cos(timeSec * 1.5) * 0.03,
      );
      obj.rotation.y = -0.25 + Math.sin(timeSec * 1.4) * 0.14;
      obj.rotation.z = Math.sin(timeSec * 2.4) * 0.08;
    } else if (obj.userData?.isFlyingDragonWing) {
      const side = obj.userData.isFlyingDragonWing as number;
      const flap = Math.sin(timeSec * 11.5) * 0.62;
      obj.rotation.z = side * flap;
      obj.rotation.y = side * Math.cos(timeSec * 11.5) * 0.18;
    } else if (obj.userData?.isBlackDragonCompanion) {
      const bx = typeof obj.userData.baseX === 'number' ? obj.userData.baseX : 0.62;
      const bz = typeof obj.userData.baseZ === 'number' ? obj.userData.baseZ : 0.14;
      const hoverY = 0.92 + Math.sin(timeSec * 2.4) * 0.045;
      obj.position.set(
        bx + Math.sin(timeSec * 1.35) * 0.045 * bdFlightWeight,
        hoverY * bdFlightWeight,
        bz + Math.cos(timeSec * 1.15) * 0.035 * bdFlightWeight,
      );
      obj.rotation.y = -0.22 + Math.sin(timeSec * 1.1) * 0.09 * bdFlightWeight;
      obj.rotation.z = Math.sin(timeSec * 2.1) * 0.055 * bdFlightWeight;
      obj.rotation.x = 0.06 * bdFlightWeight;
    } else if (obj.userData?.isBlackDragonBodyRoot) {
      obj.position.y = Math.sin(timeSec * 2.6) * 0.004 * bdGroundWeight;
    } else if (typeof obj.userData?.isBlackDragonWing === 'number') {
      const side = obj.userData.isBlackDragonWing as number;
      const flyFlapZ = side * Math.sin(timeSec * 7.8) * 0.54;
      const flySweepY = side * Math.cos(timeSec * 7.8) * 0.14;
      const restFoldZ = side * (-0.36 + Math.sin(timeSec * 2.6) * 0.03);
      const restFoldY = side * -0.42;
      obj.rotation.z = bdFlightWeight * flyFlapZ + bdGroundWeight * restFoldZ;
      obj.rotation.y = bdFlightWeight * flySweepY + bdGroundWeight * restFoldY;
    } else if (obj.userData?.isBlackDragonHead) {
      const lookYaw = Math.sin((bdCycle - 6.6) * 1.75) * 0.62 * bdLookEnvelope;
      const lookRoll = Math.sin((bdCycle - 6.6) * 1.75) * 0.1 * bdLookEnvelope;
      const airYaw = Math.sin(timeSec * 1.6) * 0.08 * bdFlightWeight;
      obj.rotation.y = airYaw + lookYaw;
      obj.rotation.z = lookRoll;
      obj.rotation.x = Math.sin(timeSec * 2.6) * 0.035 * bdGroundWeight;
    } else if (typeof obj.userData?.isBlackDragonLeg === 'number') {
      obj.rotation.x = 0.68 * bdFlightWeight;
    } else if (obj.userData?.isBlackDragonTail) {
      obj.rotation.y = Math.sin(timeSec * 2.8) * 0.24;
      obj.rotation.x = -0.06 + Math.cos(timeSec * 2.2) * 0.06;
    } else if (obj.userData?.isBlackDragonWingDiamond) {
      const shimmer = 1.0 + Math.sin(timeSec * 4.8) * 0.08;
      obj.scale.set(0.88 * shimmer, 1.32 * shimmer, 0.72 * shimmer);
    } else if (obj.userData?.isSeatedTigerBody) {
      obj.scale.y = 1 + Math.sin(timeSec * 2.1) * 0.012;
      obj.scale.x = 1 - Math.sin(timeSec * 2.1) * 0.006;
    } else if (obj.userData?.isTigerTail) {
      obj.rotation.y = Math.sin(timeSec * 1.9) * 0.14;
      obj.rotation.x = Math.cos(timeSec * 1.4) * 0.03;
    } else if (obj.userData?.isTigerHead) {
      obj.rotation.y = Math.sin(timeSec * 0.95) * 0.11;
      obj.rotation.x = Math.sin(timeSec * 2.1) * 0.03;
    } else if (typeof obj.userData?.isAngelWing === 'number') {
      const side = obj.userData.isAngelWing as number;
      const flap = Math.sin(timeSec * 2.2) * 0.085;
      obj.rotation.y = side * (-0.28 + flap);
      obj.rotation.z = side * (0.03 + Math.cos(timeSec * 2.2) * 0.035);
    } else if (obj.userData?.isGlowingWingEye) {
      const pulse = 1 + Math.sin(timeSec * 4.5) * 0.14;
      obj.scale.setScalar(pulse);
    } else if (typeof obj.userData?.isScepterLightningBolt === 'number') {
      const idx = obj.userData.isScepterLightningBolt as number;
      const wave = Math.sin(timeSec * 16 + idx * 1.9);
      obj.visible = wave > -0.35;
      const pulseScale = 0.85 + Math.abs(Math.cos(timeSec * 12 + idx)) * 0.35;
      obj.scale.setScalar(pulseScale);
      obj.rotation.y = Math.sin(timeSec * 7 + idx) * 0.22;
    } else if (obj.userData?.isSpinningScepterCrystal) {
      const baseY = typeof obj.userData.baseY === 'number' ? obj.userData.baseY : 0.468;
      obj.rotation.y = timeSec * 1.9;
      obj.position.y = baseY + Math.sin(timeSec * 2.5) * 0.011;
    } else if (obj.userData?.isSpinningScepterHalo) {
      const baseY = typeof obj.userData.baseY === 'number' ? obj.userData.baseY : 0.468;
      obj.rotation.y = -timeSec * 1.25;
      obj.rotation.z = Math.sin(timeSec * 1.4) * 0.14;
      obj.position.y = baseY + Math.sin(timeSec * 2.5) * 0.011;
    }
  });
}

/**
 * Constrói miniatura isolada 3D de alta qualidade para cards da Starplaza, Mercado & Guarda-Roupa.
 */
export function buildStandaloneItem3D(
  item: ClothingItem,
  genderHint: AvatarGender = 'feminino'
): THREE.Group {
  const grp = new THREE.Group();
  const gender: AvatarGender = item.gender === 'unissex' ? genderHint : item.gender;
  const m = getAvatarMetrics(gender);

  if (item.category === 'cabelo') {
    const bustMat = new THREE.MeshStandardMaterial({ color: 0xebd8cb, roughness: 0.65 });
    const headBase = new THREE.Mesh(
      createSculptedHeadGeometry(m.headRadius, m.headHalfH, gender),
      bustMat
    );
    grp.add(headBase);
    const hair = buildHairGroup(item, m.headRadius, m.headHalfH, gender);
    grp.add(hair);
    return grp;
  }

  const mat = makeGarmentMat(item);
  const secMat = makeGarmentMat(item, true);
  const trimMat = makeTrimMat(item);
  const sil = item.threeSpec?.garmentSilhouette || 'silk_shirt';

  if (item.category === 'sapatos') {
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f5f7, roughness: 0.42 });
    const darkDetailMat = new THREE.MeshStandardMaterial({ color: 0x1c1e26, roughness: 0.55 });
    const ankleR = (m.gender === 'masculino' ? 0.0565 : m.gender === 'neutro' ? 0.0585 : 0.0605) * 0.46;

    for (const side of [-1, 1] as const) {
      const shoe = new THREE.Group();
      const sole = new THREE.Mesh(
        createSculptedSoleGeometry(0.086, 0.172, sil === 'shoe_sneakers' ? 0.011 : 0.0085),
        sil === 'shoe_sneakers' ? whiteMat : secMat
      );
      sole.position.set(-side * 0.002, -0.035, 0.038);
      shoe.add(sole);

      if (sil === 'shoe_heels') {
        const vamp = new THREE.Mesh(
          createSculptedBootUpperGeometry({
            side,
            metrics: m,
            shaftHeight: -0.009,
            ankleEase: 0.0052,
            topEase: 0.0042,
            isBoot: false,
            yBot: -0.037,
          }),
          mat
        );
        vamp.material.side = THREE.DoubleSide;
        const strap = new THREE.Mesh(new THREE.TorusGeometry(ankleR + 0.0032, 0.0032, 8, 22), trimMat);
        strap.rotation.x = Math.PI / 2;
        strap.position.set(0, 0.007, -0.005);
        const stiletto = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0042, 0.032, 12), trimMat);
        stiletto.position.set(0, -0.025, -0.030);
        shoe.add(vamp, strap, stiletto);
      } else if (sil === 'shoe_sandals') {
        for (const zPos of [0.072, 0.044]) {
          const cross = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.0038, 8, 18, Math.PI), mat);
          cross.position.set(-side * 0.002, -0.028, zPos);
          cross.rotation.y = (zPos > 0.055 ? 0.22 : -0.22) * side;
          shoe.add(cross);
        }
        const heelCup = new THREE.Mesh(
          new THREE.CylinderGeometry(0.027, 0.029, 0.026, 16, 1, true, Math.PI * 0.5, Math.PI),
          mat
        );
        heelCup.material.side = THREE.DoubleSide;
        heelCup.position.set(0, -0.020, -0.015);
        const strap = new THREE.Mesh(new THREE.TorusGeometry(ankleR + 0.003, 0.0032, 8, 22), mat);
        strap.rotation.x = Math.PI / 2;
        strap.position.set(0, 0.006, -0.006);
        const heel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.007, 0.024, 12), secMat);
        heel.position.set(0, -0.029, -0.026);
        shoe.add(heelCup, strap, heel);
      } else if (sil === 'shoe_boots') {
        const bootMesh = new THREE.Mesh(
          createSculptedBootUpperGeometry({
            side,
            metrics: m,
            shaftHeight: 0.165,
            ankleEase: 0.0085,
            topEase: 0.0072,
            isBoot: true,
            yBot: -0.037,
          }),
          mat
        );
        bootMesh.material.side = THREE.DoubleSide;
        const collarBand = new THREE.Mesh(new THREE.TorusGeometry(ankleR + 0.014, 0.0045, 8, 22), secMat);
        collarBand.rotation.x = Math.PI / 2;
        collarBand.position.set(0, 0.158, -0.004);
        const ankleBelt = new THREE.Mesh(new THREE.TorusGeometry(ankleR + 0.0075, 0.0038, 8, 22), trimMat);
        ankleBelt.rotation.x = Math.PI / 2;
        ankleBelt.position.set(0, 0.016, 0.002);
        const heelBlock = new THREE.Mesh(createSculptedSoleGeometry(0.068, 0.066, 0.012), secMat);
        heelBlock.position.set(-side * 0.002, -0.034, -0.016);
        shoe.add(bootMesh, collarBand, ankleBelt, heelBlock);
      } else if (sil === 'shoe_oxford' || sil === 'shoe_loafers') {
        const dressUpper = new THREE.Mesh(
          createSculptedBootUpperGeometry({
            side,
            metrics: m,
            shaftHeight: sil === 'shoe_oxford' ? 0.022 : 0.014,
            ankleEase: 0.0062,
            topEase: 0.0052,
            isBoot: false,
            yBot: -0.037,
          }),
          mat
        );
        dressUpper.material.side = THREE.DoubleSide;
        const heelBlock = new THREE.Mesh(createSculptedSoleGeometry(0.064, 0.056, 0.009), secMat);
        heelBlock.position.set(-side * 0.002, -0.035, -0.016);
        shoe.add(dressUpper, heelBlock);

        if (sil === 'shoe_oxford') {
          for (let l = 0; l < 3; l++) {
            const lace = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.034, 8), darkDetailMat);
            lace.rotation.z = Math.PI / 2;
            lace.position.set(0, -0.009 + l * 0.0065, 0.062 - l * 0.010);
            shoe.add(lace);
          }
        } else {
          const pennyStrap = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.007, 0.018), secMat);
          pennyStrap.position.set(0, -0.004, 0.054);
          pennyStrap.rotation.x = -0.32;
          const horsebit = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0028, 8, 16), trimMat);
          horsebit.rotation.x = Math.PI / 2 - 0.32;
          horsebit.scale.set(1.4, 0.7, 1);
          horsebit.position.set(0, -0.001, 0.057);
          shoe.add(pennyStrap, horsebit);
        }
      } else {
        const sneakerUpper = new THREE.Mesh(
          createSculptedBootUpperGeometry({
            side,
            metrics: m,
            shaftHeight: 0.046,
            ankleEase: 0.0076,
            topEase: 0.0062,
            isBoot: false,
            yBot: -0.037,
          }),
          mat
        );
        sneakerUpper.material.side = THREE.DoubleSide;
        const anklePad = new THREE.Mesh(new THREE.TorusGeometry(ankleR + 0.0065, 0.0065, 8, 20), secMat);
        anklePad.rotation.x = Math.PI / 2;
        anklePad.position.set(0, 0.042, -0.004);
        const tongue = new THREE.Mesh(new THREE.CapsuleGeometry(0.015, 0.030, 6, 10), secMat);
        tongue.scale.set(1.25, 1.0, 0.42);
        tongue.position.set(0, 0.022, 0.042);
        tongue.rotation.x = -0.35;
        shoe.add(sneakerUpper, anklePad, tongue);
        for (let l = 0; l < 4; l++) {
          const lace = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, 0.044, 8), whiteMat);
          lace.rotation.z = Math.PI / 2;
          lace.position.set(0, -0.004 + l * 0.009, 0.078 - l * 0.011);
          shoe.add(lace);
        }
      }

      if (item.threeSpec?.metallicTrim && sil !== 'shoe_sneakers' && sil !== 'shoe_loafers') {
        const buckle = new THREE.Mesh(createBeveledBuckleGeometry(0.024, 0.015, 0.005), trimMat);
        buckle.rotation.x = -0.35;
        buckle.position.set(0, 0.008, 0.054);
        shoe.add(buckle);
      }

      shoe.position.set(side * 0.068, 0.032, -0.025);
      shoe.rotation.y = side * -0.15;
      grp.add(shoe);
    }
    return grp;
  }

  if (item.category === 'acessorios') {
    if (sil === 'acc_bag') {
      const body = new THREE.Mesh(createPocketFlapGeometry(0.26, 0.2, 0.11), mat);
      const flap = new THREE.Mesh(createPocketFlapGeometry(0.265, 0.09, 0.116), secMat);
      flap.position.y = 0.055;
      const clasp = new THREE.Mesh(createBeveledBuckleGeometry(0.042, 0.032, 0.014), trimMat);
      clasp.position.set(0, 0.01, 0.065);
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.012, 8, 18, Math.PI), trimMat);
      handle.position.y = 0.105;
      grp.add(body, flap, clasp, handle);
    } else if (sil === 'acc_crown') {
      const crown = buildOrnateCrownGroup(item, mat, trimMat, 0.13);
      crown.position.y = -0.025;
      grp.add(crown);
    } else if (sil === 'acc_scepter') {
      const scepter = buildLightningCrystalScepter3DGroup(item, mat, secMat, trimMat);
      scepter.position.y = -0.1;
      scepter.rotation.z = -0.3;
      grp.add(scepter);
    } else if (sil === 'acc_wings') {
      const wings = buildAngelWings3DGroup(item);
      wings.scale.setScalar(0.72);
      grp.add(wings);
    } else if (sil === 'acc_eyepatch') {
      const cup = new THREE.Mesh(
        new THREE.SphereGeometry(0.095, 18, 16, 0, Math.PI * 2, 0, Math.PI * 0.56),
        mat
      );
      cup.rotation.x = Math.PI / 2;
      cup.scale.set(1.1, 0.92, 0.52);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.012, 8, 26), trimMat);
      rim.scale.set(1.1, 0.92, 1);
      rim.position.z = 0.01;
      const gem = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.026, 0),
        new THREE.MeshPhysicalMaterial({
          color: 0xe11d48,
          emissive: 0x9f1239,
          emissiveIntensity: 0.45,
          roughness: 0.12,
        })
      );
      gem.position.z = 0.036;
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.008, 6, 30, Math.PI), trimMat);
      strap.rotation.z = Math.PI * 0.15;
      strap.position.set(0.02, 0.04, -0.04);
      grp.add(cup, rim, gem, strap);
    } else if (sil === 'acc_watch') {
      const watch = buildGoldWatchWristGroup(mat, secMat, trimMat, item);
      watch.scale.setScalar(3.4);
      watch.rotation.y = Math.PI * 0.42;
      watch.rotation.x = 0.25;
      grp.add(watch);
    } else if (sil === 'acc_dragon') {
      const dragon = buildFlyingDragon3DGroup(item, mat, secMat, trimMat);
      dragon.scale.setScalar(1.45);
      dragon.rotation.y = 0.35;
      grp.add(dragon);
    } else if (sil === 'acc_black_dragon') {
      const blackDragon = buildBlackEclipseDragon3DGroup(item, mat, secMat, trimMat);
      blackDragon.scale.setScalar(1.1);
      blackDragon.position.y = -0.18;
      blackDragon.rotation.y = 0.42;
      grp.add(blackDragon);
    } else if (sil === 'acc_white_tiger') {
      const tiger = buildWhiteTiger3DGroup(item, mat, secMat, trimMat);
      tiger.scale.setScalar(0.92);
      tiger.position.y = -0.26;
      tiger.rotation.y = 0.38;
      grp.add(tiger);
    } else if (sil === 'acc_hat') {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.165, 0.04, 24), trimMat);
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.155, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.56),
        mat
      );
      dome.position.y = 0.018;
      grp.add(brim, dome);
    } else {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 10, 24), trimMat);
      const jewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), mat);
      jewel.position.set(0, -0.11, 0.02);
      grp.add(ring, jewel);
    }
    return grp;
  }

  if (item.category === 'calcas') {
    const isSkirt = sil === 'skirt_mini' || sil === 'skirt_midi' || sil === 'skirt_pleated';
    const root = new THREE.Group();

    const waistBand = new THREE.Mesh(
      createConformalPelvisGarmentGeometry({
        metrics: m,
        yStart: -0.020,
        yEnd: 0.088,
        rows: 14,
        segR: 32,
        offsetAt: (v) => THREE.MathUtils.lerp(0.0064, 0.0054, v),
        foldAmplitude: 0.0012,
        worldUvScale: 0.42,
      }),
      mat
    );
    waistBand.material.side = THREE.DoubleSide;
    root.add(waistBand);

    const belt = new THREE.Mesh(
      createConformalPelvisGarmentGeometry({
        metrics: m,
        yStart: 0.072,
        yEnd: 0.094,
        rows: 5,
        segR: 32,
        offsetAt: () => 0.0094,
        foldAmplitude: 0.0002,
        worldUvScale: 0.42,
      }),
      isSkirt ? trimMat : secMat
    );
    root.add(belt);

    const waistFrontZ = samplePelvisBodyPoint(0.083, 0, m, 0.012).z;
    const buckle = new THREE.Mesh(createBeveledBuckleGeometry(0.030, 0.024, 0.006), trimMat);
    buckle.position.set(0, 0.083, waistFrontZ);
    root.add(buckle);

    if (isSkirt) {
      const skirtH = sil === 'skirt_mini' ? 0.25 : sil === 'skirt_pleated' ? 0.27 : 0.44;
      const skirtFlare = sil === 'skirt_pleated' ? 1.68 : sil === 'skirt_midi' ? 1.44 : 1.28;
      const pleatD = sil === 'skirt_pleated' ? 0.015 : 0.006;
      const skirt = new THREE.Mesh(
        createConformalSkirtGeometry({
          metrics: m,
          yTop: 0.082,
          yBottom: 0.082 - skirtH,
          waistOffset: 0.0066,
          bottomRadiusX: m.hipW * skirtFlare,
          bottomZScale: 0.78,
          pleatDepth: pleatD,
          pleatFreq: sil === 'skirt_pleated' ? 20 : 10,
          heightSegs: 14,
          radialSegs: 40,
          worldUvScale: 0.42,
        }),
        mat
      );
      skirt.material.side = THREE.DoubleSide;
      root.add(skirt);

      if (sil === 'skirt_pleated') {
        const stripe = new THREE.Mesh(
          createConformalSkirtGeometry({
            metrics: m,
            yTop: 0.082,
            yBottom: 0.082 - skirtH,
            waistOffset: 0.0080,
            bottomRadiusX: m.hipW * skirtFlare + 0.0022,
            bottomZScale: 0.78,
            pleatDepth: pleatD,
            pleatFreq: 20,
            heightSegs: 4,
            radialSegs: 40,
            vStart: 0.89,
            vEnd: 1.0,
            worldUvScale: 0.42,
          }),
          secMat
        );
        stripe.material.side = THREE.DoubleSide;
        root.add(stripe);
      }
      root.position.y = skirtH * 0.35;
    } else {
      const flyCurve = new THREE.CatmullRomCurve3([
        samplePelvisBodyPoint(0.068, 0.02, m, 0.0085),
        samplePelvisBodyPoint(0.032, 0.02, m, 0.0092),
        samplePelvisBodyPoint(-0.006, 0.01, m, 0.0085),
      ]);
      root.add(new THREE.Mesh(new THREE.TubeGeometry(flyCurve, 10, 0.0024, 6, false), secMat));

      const legEase =
        sil === 'pants_wide'
          ? 0.023
          : sil === 'pants_cargo'
            ? 0.0145
            : sil === 'pants_skinny'
              ? 0.0058
              : sil === 'shorts'
                ? 0.0080
                : 0.0105;
      const thighEnd = sil === 'shorts' ? -m.thighLen * 0.58 : -m.thighLen * 1.04;

      for (const legSide of [-1, 1] as const) {
        const legGrp = new THREE.Group();
        legGrp.position.set(legSide * m.hipX, -0.01, 0);

        const upper = new THREE.Mesh(
          createConformalLimbGarmentGeometry({
            side: legSide,
            isArm: false,
            metrics: m,
            yStart: 0.014,
            yEnd: thighEnd,
            yPivotOffset: 0,
            rows: 14,
            segR: 24,
            easeStart: 0.0048,
            easeEnd: sil === 'shorts' ? legEase * 0.95 : legEase,
            foldAmplitude: sil === 'pants_skinny' ? 0.0008 : 0.0018,
            cuffFold: true,
            worldUvScale: 0.42,
          }),
          mat
        );
        upper.material.side = THREE.DoubleSide;
        legGrp.add(upper);

        if (sil === 'pants_cargo') {
          const pocketAnchor = sampleLegBodyPoint(legSide, -m.thighLen * 0.54, legSide * Math.PI * 0.5, m, legEase + 0.004);
          const pocket = new THREE.Mesh(createPocketFlapGeometry(0.054, 0.084, 0.015), secMat);
          pocket.rotation.y = legSide * (Math.PI / 2);
          pocket.position.copy(pocketAnchor);
          legGrp.add(pocket);
        } else if (sil === 'shorts') {
          const shortCuff = new THREE.Mesh(
            createConformalLimbGarmentGeometry({
              side: legSide,
              isArm: false,
              metrics: m,
              yStart: thighEnd + 0.026,
              yEnd: thighEnd,
              yPivotOffset: 0,
              rows: 4,
              segR: 22,
              easeStart: legEase * 1.08,
              easeEnd: legEase * 1.08,
              foldAmplitude: 0.0004,
            }),
            secMat
          );
          legGrp.add(shortCuff);
        }

        if (sil !== 'shorts') {
          const lower = new THREE.Mesh(
            createConformalLimbGarmentGeometry({
              side: legSide,
              isArm: false,
              metrics: m,
              yStart: -m.thighLen * 0.96,
              yEnd: -(m.thighLen + m.calfLen * 0.95),
              yPivotOffset: 0,
              rows: 14,
              segR: 22,
              easeStart: legEase,
              easeEnd: sil === 'pants_wide' ? legEase * 1.45 : legEase * 0.85,
              foldAmplitude: sil === 'pants_skinny' ? 0.0008 : 0.0016,
              cuffFold: true,
              worldUvScale: 0.42,
            }),
            mat
          );
          lower.material.side = THREE.DoubleSide;
          legGrp.add(lower);
        }
        root.add(legGrp);
      }
      root.position.y = sil === 'shorts' ? 0.06 : 0.24;
    }

    grp.add(root);
    return grp;
  }

  // Blusas, Casacos & Vestidos com geometria anatômica conformal idêntica ao avatar
  const isDress = item.category === 'vestidos';
  const isCoat = item.category === 'casacos';
  const lenScale = item.threeSpec?.lengthScale ?? 1.0;
  const shoulderAttachX = m.shoulderHalfW * (gender === 'feminino' ? 0.945 : 0.96);
  const shoulderY = m.torsoH * 0.87;

  if (isDress) {
    const dressRoot = new THREE.Group();
    const torsoGrp = new THREE.Group();
    torsoGrp.position.y = 0.085;
    const pelvisGrp = new THREE.Group();

    const dressNecklineAt = (angle: number): number => {
      const absSin = Math.abs(Math.sin(angle));
      const frontC = Math.max(0, Math.cos(angle));
      const backC = Math.max(0, -Math.cos(angle));
      if (sil === 'dress_blazer') {
        const centerDip = Math.exp(-Math.pow(absSin / 0.34, 2));
        return m.torsoH * (0.94 - 0.19 * frontC * centerDip - 0.03 * backC);
      }
      if (sil === 'dress_slip') {
        const cowl = Math.exp(-Math.pow(absSin / 0.32, 2));
        return m.torsoH * (0.66 - 0.06 * frontC * cowl - 0.08 * backC);
      }
      const centerDip = Math.exp(-Math.pow(absSin / 0.22, 2));
      const bustPeak = Math.exp(-Math.pow((absSin - 0.45) / 0.28, 2));
      return m.torsoH * (0.60 + 0.14 * frontC * bustPeak - 0.07 * frontC * centerDip);
    };

    const bodice = new THREE.Mesh(
      createConformalTorsoGarmentGeometry({
        metrics: m,
        yStart: -0.02,
        yEnd: m.torsoH * 0.88,
        yEndAt: dressNecklineAt,
        rows: 16,
        segR: 34,
        offsetAt: () => 0.0058,
        foldAmplitude: 0.0018,
        worldUvScale: 0.45,
      }),
      mat
    );
    bodice.material.side = THREE.DoubleSide;
    torsoGrp.add(bodice);

    if (sil === 'dress_ballgown' || sil === 'dress_aline' || sil === 'dress_slip') {
      const strapR = sil === 'dress_slip' ? 0.0028 : 0.0048;
      for (const side of [-1, 1] as const) {
        const strap = new THREE.Mesh(
          new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([
              sampleTorsoBodyPoint(m.torsoH * 0.70, side * 0.46, m, 0.0065),
              sampleTorsoBodyPoint(m.torsoH * 0.82, side * 0.62, m, 0.0070),
              sampleTorsoBodyPoint(m.torsoH * 0.88, side * 1.15, m, 0.0070),
              sampleTorsoBodyPoint(m.torsoH * 0.58, side * (Math.PI - 0.50), m, 0.0065),
            ]),
            16,
            strapR,
            8,
            false
          ),
          sil === 'dress_slip' ? trimMat : secMat
        );
        torsoGrp.add(strap);
      }
    }

    const sash = new THREE.Mesh(
      createConformalTorsoGarmentGeometry({
        metrics: m,
        yStart: -0.004,
        yEnd: 0.034,
        rows: 4,
        segR: 32,
        offsetAt: () => 0.0084,
        foldAmplitude: 0.0003,
      }),
      trimMat
    );
    torsoGrp.add(sash);

    if (sil === 'dress_blazer') {
      for (const side of [-1, 1] as const) {
        const lapelAnchor = sampleTorsoBodyPoint(m.torsoH * 0.68, side * 0.36, m, 0.009);
        const lapel = new THREE.Mesh(createBeveledLapelGeometry(0.036, 0.16, 0.009), secMat);
        lapel.position.copy(lapelAnchor);
        lapel.rotation.set(-0.10, side * 0.34, side * 0.14);
        torsoGrp.add(lapel);

        const armGrp = new THREE.Group();
        armGrp.position.set(side * shoulderAttachX, shoulderY, 0);
        armGrp.rotation.z = side * 0.10;
        const sl = new THREE.Mesh(
          createConformalLimbGarmentGeometry({
            side,
            isArm: true,
            metrics: m,
            yStart: 0.018,
            yEnd: -(m.upperArmLen + m.forearmLen * 0.86),
            yPivotOffset: 0,
            rows: 14,
            segR: 18,
            easeStart: 0.0046,
            easeEnd: 0.0055,
            cuffFold: true,
          }),
          secMat
        );
        sl.material.side = THREE.DoubleSide;
        armGrp.add(sl);
        torsoGrp.add(armGrp);
      }
    }

    const isLong = sil === 'dress_mermaid' || sil === 'dress_ballgown';
    const skirtH = (isLong ? 0.68 : sil === 'dress_mini_party' ? 0.29 : 0.46) * lenScale;
    const bottomR =
      sil === 'dress_ballgown'
        ? m.hipW * 2.22
        : sil === 'dress_mermaid'
          ? m.hipW * 1.48
          : sil === 'dress_aline'
            ? m.hipW * 1.64
            : m.hipW * 1.26;
    const dressSkirt = new THREE.Mesh(
      createConformalSkirtGeometry({
        metrics: m,
        yTop: 0.086,
        yBottom: 0.086 - skirtH,
        waistOffset: 0.0068,
        bottomRadiusX: bottomR,
        bottomZScale: 0.78,
        pleatDepth: sil === 'dress_ballgown' ? 0.020 : 0.009,
        pleatFreq: sil === 'dress_ballgown' ? 22 : 14,
        heightSegs: 16,
        radialSegs: 40,
        flarePower: sil === 'dress_mermaid' ? 1.45 : 0.82,
        worldUvScale: 0.44,
      }),
      mat
    );
    dressSkirt.material.side = THREE.DoubleSide;
    pelvisGrp.add(dressSkirt);

    dressRoot.add(pelvisGrp, torsoGrp);
    dressRoot.position.y = isLong ? 0.06 : -0.02;
    grp.add(dressRoot);
    return grp;
  }

  // Blusas & Casacos
  const upperRoot = new THREE.Group();
  const torsoGrp = new THREE.Group();
  const isOuterwear =
    isCoat ||
    sil === 'blazer' ||
    sil === 'trench_coat' ||
    sil === 'hoodie' ||
    sil === 'leather_jacket' ||
    sil === 'bomber_jacket' ||
    sil === 'cardigan_wool';
  const isOpenJacket = sil === 'leather_jacket' || sil === 'blazer' || sil === 'cardigan_wool';
  const isCropped = sil === 'cropped' || sil === 'corset';
  const startY = isCropped ? m.torsoH * 0.24 : -0.04;

  const topEndYAt = (angle: number): number => {
    const absSin = Math.abs(Math.sin(angle));
    const frontC = Math.max(0, Math.cos(angle));
    const backC = Math.max(0, -Math.cos(angle));
    const centerDip = Math.exp(-Math.pow(absSin / 0.34, 2));
    if (sil === 'turtleneck') return m.torsoH + 0.034;
    if (sil === 'corset') {
      const narrowDip = Math.exp(-Math.pow(absSin / 0.22, 2));
      const bustPeak = Math.exp(-Math.pow((absSin - 0.45) / 0.28, 2));
      return m.torsoH * (0.60 + 0.14 * frontC * bustPeak - 0.07 * frontC * narrowDip);
    }
    if (sil === 'off_shoulder') return m.torsoH * (0.76 - 0.03 * absSin * absSin);
    if (sil === 'silk_shirt' || sil === 'vest_suit' || sil === 'trench_coat') {
      return m.torsoH * (0.945 - 0.17 * frontC * centerDip - 0.03 * backC);
    }
    return m.torsoH * (0.945 - 0.075 * frontC * Math.exp(-Math.pow(absSin / 0.42, 2)) - 0.025 * backC);
  };

  if (isOpenJacket) {
    const openAngle = sil === 'cardigan_wool' ? 0.46 : 0.68;
    const jacketMesh = new THREE.Mesh(
      createConformalTorsoGarmentGeometry({
        metrics: m,
        yStart: startY,
        yEnd: m.torsoH * 0.95,
        yEndAt: (angle) => m.torsoH * (0.955 - 0.045 * Math.max(0, Math.cos(angle))),
        rows: 18,
        segR: 34,
        offsetAt: () => 0.0115,
        openFrontAngle: openAngle,
        foldAmplitude: sil === 'cardigan_wool' ? 0.0028 : 0.0022,
        worldUvScale: 0.45,
      }),
      mat
    );
    jacketMesh.material.side = THREE.DoubleSide;
    torsoGrp.add(jacketMesh);

    if (sil === 'cardigan_wool') {
      for (const side of [-1, 1] as const) {
        const placketCurve = new THREE.CatmullRomCurve3([
          sampleTorsoBodyPoint(startY + 0.01, side * openAngle * 0.5, m, 0.0145),
          sampleTorsoBodyPoint(m.torsoH * 0.45, side * openAngle * 0.5, m, 0.0155),
          sampleTorsoBodyPoint(m.torsoH * 0.92, side * openAngle * 0.55, m, 0.0155),
        ]);
        torsoGrp.add(new THREE.Mesh(new THREE.TubeGeometry(placketCurve, 14, 0.0075, 8, false), secMat));
        const pocketAnchor = sampleTorsoBodyPoint(m.torsoH * 0.16, side * 0.48, m, 0.015);
        const patchPocket = new THREE.Mesh(createPocketFlapGeometry(0.044, 0.044, 0.009), secMat);
        patchPocket.position.copy(pocketAnchor);
        patchPocket.rotation.y = side * 0.30;
        torsoGrp.add(patchPocket);
      }
      for (let b = 0; b < 4; b++) {
        const by = m.torsoH * (0.14 + b * 0.16);
        const bPt = sampleTorsoBodyPoint(by, openAngle * 0.5, m, 0.0185);
        const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.0072, 0.0072, 0.006, 12), trimMat);
        btn.rotation.x = Math.PI / 2;
        btn.position.copy(bPt);
        torsoGrp.add(btn);
      }
    } else {
      for (const side of [-1, 1] as const) {
        const lapelAnchor = sampleTorsoBodyPoint(m.torsoH * 0.68, side * 0.36, m, 0.0135);
        const lapel = new THREE.Mesh(createBeveledLapelGeometry(0.038, 0.165, 0.009), secMat);
        lapel.position.copy(lapelAnchor);
        lapel.rotation.set(-0.08, side * 0.30, side * 0.14);
        torsoGrp.add(lapel);
      }
      if (sil === 'leather_jacket') {
        const diagZipCurve = new THREE.CatmullRomCurve3([
          sampleTorsoBodyPoint(m.torsoH * 0.06, 0.32, m, 0.0145),
          sampleTorsoBodyPoint(m.torsoH * 0.44, 0.34, m, 0.0155),
          sampleTorsoBodyPoint(m.torsoH * 0.78, 0.42, m, 0.0155),
        ]);
        torsoGrp.add(new THREE.Mesh(new THREE.TubeGeometry(diagZipCurve, 10, 0.0034, 6, false), trimMat));
      }
    }
  } else {
    const isBomber = sil === 'bomber_jacket';
    const torsoCloth = new THREE.Mesh(
      createConformalTorsoGarmentGeometry({
        metrics: m,
        yStart: startY,
        yEnd: m.torsoH * 0.95,
        yEndAt: topEndYAt,
        rows: 18,
        segR: 34,
        offsetAt: (v) => {
          const base = isOuterwear ? 0.011 : 0.0058;
          return isBomber ? base + Math.sin(v * Math.PI) * 0.007 : base;
        },
        foldAmplitude: 0.0020,
        worldUvScale: 0.45,
      }),
      mat
    );
    torsoCloth.material.side = THREE.DoubleSide;
    torsoGrp.add(torsoCloth);

    if (isBomber) {
      const ribHem = new THREE.Mesh(
        createConformalTorsoGarmentGeometry({
          metrics: m,
          yStart: startY,
          yEnd: startY + 0.048,
          rows: 4,
          segR: 32,
          offsetAt: () => 0.0125,
          foldAmplitude: 0.0005,
        }),
        secMat
      );
      const ribCollar = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.012, 10, 22), secMat);
      ribCollar.rotation.x = Math.PI * 0.46;
      ribCollar.position.set(0, m.torsoH * 0.955, 0.004);
      const zipCurve = new THREE.CatmullRomCurve3([
        sampleTorsoBodyPoint(startY + 0.02, 0, m, 0.0135),
        sampleTorsoBodyPoint(m.torsoH * 0.45, 0, m, 0.0185),
        sampleTorsoBodyPoint(m.torsoH * 0.90, 0, m, 0.0135),
      ]);
      torsoGrp.add(ribHem, ribCollar, new THREE.Mesh(new THREE.TubeGeometry(zipCurve, 12, 0.0036, 6, false), trimMat));
    } else if (sil === 'trench_coat') {
      const belt = new THREE.Mesh(
        createConformalTorsoGarmentGeometry({
          metrics: m,
          yStart: 0.005,
          yEnd: 0.045,
          rows: 4,
          segR: 32,
          offsetAt: () => 0.0145,
          foldAmplitude: 0.0004,
        }),
        trimMat
      );
      const bZ = sampleTorsoBodyPoint(0.025, 0, m, 0.0175).z;
      const bBuckle = new THREE.Mesh(createBeveledBuckleGeometry(0.032, 0.026, 0.006), trimMat);
      bBuckle.position.set(0, 0.025, bZ);
      torsoGrp.add(belt, bBuckle);

      const coatTail = new THREE.Mesh(
        createConformalSkirtGeometry({
          metrics: m,
          yTop: 0.075,
          yBottom: -0.22,
          waistOffset: 0.0125,
          bottomRadiusX: m.hipW * 1.44,
          bottomZScale: 0.80,
          pleatDepth: 0.005,
          pleatFreq: 8,
          heightSegs: 12,
          radialSegs: 34,
          openFrontAngle: 0.42,
          worldUvScale: 0.45,
        }),
        mat
      );
      coatTail.material.side = THREE.DoubleSide;
      coatTail.position.y = -0.085;
      upperRoot.add(coatTail);
    } else if (sil === 'hoodie') {
      const hoodRing = new THREE.Mesh(new THREE.TorusGeometry(0.060, 0.022, 10, 24), secMat);
      hoodRing.rotation.x = Math.PI * 0.44;
      hoodRing.position.set(0, m.torsoH * 0.96, -0.018);
      const kPocketPt = sampleTorsoBodyPoint(m.torsoH * 0.16, 0, m, 0.013);
      const kangaroo = new THREE.Mesh(createPocketFlapGeometry(0.125, 0.072, 0.014), secMat);
      kangaroo.position.copy(kPocketPt);
      torsoGrp.add(hoodRing, kangaroo);
    } else if (sil === 'turtleneck') {
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.050, 0.013, 8, 20), secMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, m.torsoH + 0.028, 0.002);
      torsoGrp.add(collar);
    }

    if (sil === 'trench_coat' || sil === 'vest_suit' || sil === 'silk_shirt') {
      for (const side of [-1, 1] as const) {
        const lapelAnchor = sampleTorsoBodyPoint(m.torsoH * 0.70, side * 0.34, m, 0.0115);
        const lapel = new THREE.Mesh(createBeveledLapelGeometry(0.034, 0.155, 0.008), secMat);
        lapel.position.copy(lapelAnchor);
        lapel.rotation.set(-0.10, side * 0.34, side * -0.14);
        torsoGrp.add(lapel);
      }
    }
  }

  const hasLongSleeves =
    isCoat ||
    sil === 'silk_shirt' ||
    sil === 'blazer' ||
    sil === 'leather_jacket' ||
    sil === 'bomber_jacket' ||
    sil === 'cardigan_wool' ||
    sil === 'hoodie' ||
    sil === 'turtleneck' ||
    sil === 'trench_coat';
  const hasShortSleeves = !hasLongSleeves && (sil === 'tshirt' || sil === 'off_shoulder');
  const sleeveEase = isOuterwear ? 0.0092 : 0.0056;

  if (hasLongSleeves || hasShortSleeves) {
    for (const side of [-1, 1] as const) {
      const armGrp = new THREE.Group();
      armGrp.position.set(side * shoulderAttachX, shoulderY, 0);
      armGrp.rotation.z = side * 0.11;
      const sleeveMesh = new THREE.Mesh(
        createConformalLimbGarmentGeometry({
          side,
          isArm: true,
          metrics: m,
          yStart: sil === 'off_shoulder' ? -0.055 : 0.016,
          yEnd: hasShortSleeves ? -m.upperArmLen * 0.72 : -(m.upperArmLen + m.forearmLen * 0.86),
          yPivotOffset: 0,
          rows: 14,
          segR: 18,
          easeStart: sleeveEase,
          easeEnd: sleeveEase * 1.04,
          cuffFold: true,
          worldUvScale: 0.45,
        }),
        mat
      );
      sleeveMesh.material.side = THREE.DoubleSide;
      armGrp.add(sleeveMesh);
      torsoGrp.add(armGrp);
    }
  }

  upperRoot.add(torsoGrp);
  upperRoot.position.y = sil === 'trench_coat' ? -0.04 : -0.16;
  grp.add(upperRoot);
  return grp;
}
