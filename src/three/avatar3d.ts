import * as THREE from 'three';
import type {
  AvatarFaceCustomization,
  AvatarGender,
  DanceAnimationId,
  SkinToneId,
} from '../types/game';
import { DEFAULT_FACE_CUSTOMIZATION } from '../types/game';
import { SKIN_TONES } from '../data/catalog';
import { getIrisCanvasTexture, getRadialShadowTexture } from './studioEngine';

export type Avatar3DPose =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'runway'
  | 'sit'
  | DanceAnimationId;

export interface AvatarRigMetrics {
  gender: AvatarGender;
  totalHeight: number;
  shoulderHalfW: number;
  chestW: number;
  chestDepth: number;
  waistW: number;
  hipW: number;
  hipX: number;
  torsoH: number;
  thighLen: number;
  calfLen: number;
  upperArmLen: number;
  forearmLen: number;
  /** Semi-largura horizontal da cabeça (eixo X) proporcional ao modelo 2D */
  headRadius: number;
  /** Semi-altura vertical da cabeça (eixo Y) proporcional ao modelo 2D */
  headHalfH: number;
}

export interface AvatarEyeBlinkRig {
  leftLidPivot: THREE.Group;
  rightLidPivot: THREE.Group;
  leftEyeInner: THREE.Group;
  rightEyeInner: THREE.Group;
  blinkPhaseOffset: number;
}

export interface Avatar3DRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftUpperArm: THREE.Group;
  rightUpperArm: THREE.Group;
  leftForearm: THREE.Group;
  rightForearm: THREE.Group;
  leftThigh: THREE.Group;
  rightThigh: THREE.Group;
  leftCalf: THREE.Group;
  rightCalf: THREE.Group;
  leftFoot: THREE.Group;
  rightFoot: THREE.Group;
  eyeBlink: AvatarEyeBlinkRig;
  clothingLayer: THREE.Group;
  attachedParts: THREE.Object3D[];
  sockets: {
    head: THREE.Group;
    eyes: THREE.Group;
    neck: THREE.Group;
    chest: THREE.Group;
    waist: THREE.Group;
    pelvis: THREE.Group;
    handR: THREE.Group;
    wristL: THREE.Group;
    wristR: THREE.Group;
    leftFoot: THREE.Group;
    rightFoot: THREE.Group;
  };
  metrics: AvatarRigMetrics;
  skinTone: SkinToneId;
}

/**
 * Proporções anatômicas idênticas ao avatar 2D (MeDollSvg viewBox 280x520):
 * - Cabeça oval esculpida (largura:altura ~ 0.70:1)
 * - Masculino: ombros largos em V, tórax definido, cintura média, braços paralelos
 * - Feminino: ombros delicados, cintura fina marcada, quadril curvilíneo e braços em A-frame
 * - Neutro: equilíbrio proporcional entre os dois
 */
export function getAvatarMetrics(gender: AvatarGender): AvatarRigMetrics {
  if (gender === 'masculino') {
    return {
      gender,
      totalHeight: 1.62,
      shoulderHalfW: 0.184,
      chestW: 0.164,
      chestDepth: 0.104,
      waistW: 0.122,
      hipW: 0.120,
      hipX: 0.078,
      torsoH: 0.405,
      thighLen: 0.355,
      calfLen: 0.315,
      upperArmLen: 0.192,
      forearmLen: 0.184,
      headRadius: 0.104,
      headHalfH: 0.144,
    };
  }
  if (gender === 'neutro') {
    return {
      gender,
      totalHeight: 1.60,
      shoulderHalfW: 0.158,
      chestW: 0.142,
      chestDepth: 0.098,
      waistW: 0.106,
      hipW: 0.134,
      hipX: 0.077,
      torsoH: 0.394,
      thighLen: 0.352,
      calfLen: 0.312,
      upperArmLen: 0.188,
      forearmLen: 0.180,
      headRadius: 0.098,
      headHalfH: 0.136,
    };
  }
  return {
    gender: 'feminino',
    totalHeight: 1.56,
    shoulderHalfW: 0.134,
    chestW: 0.119,
    chestDepth: 0.094,
    waistW: 0.087,
    hipW: 0.146,
    hipX: 0.076,
    torsoH: 0.382,
    thighLen: 0.348,
    calfLen: 0.308,
    upperArmLen: 0.184,
    forearmLen: 0.174,
    headRadius: 0.093,
    headHalfH: 0.130,
  };
}

const HEAD_PROFILE_NY = [-1.0, -0.94, -0.78, -0.52, -0.20, 0.12, 0.44, 0.74, 0.93, 1.0];
const HEAD_PROFILE_R_MALE = [0.0, 0.36, 0.68, 0.89, 0.98, 1.0, 0.98, 0.85, 0.56, 0.0];
const HEAD_PROFILE_R_FEM = [0.0, 0.28, 0.56, 0.80, 0.96, 1.0, 0.98, 0.85, 0.56, 0.0];

function sampleHeadProfileRadiusRatio(ny: number, gender: AvatarGender): number {
  const clamped = Math.max(-1, Math.min(1, ny));
  const table = gender === 'masculino' ? HEAD_PROFILE_R_MALE : HEAD_PROFILE_R_FEM;
  for (let i = 0; i < HEAD_PROFILE_NY.length - 1; i++) {
    const y0 = HEAD_PROFILE_NY[i];
    const y1 = HEAD_PROFILE_NY[i + 1];
    if (clamped >= y0 && clamped <= y1) {
      const t = (clamped - y0) / (y1 - y0);
      return THREE.MathUtils.lerp(table[i], table[i + 1], t);
    }
  }
  return 0;
}

/**
 * Calcula um ponto exato sobre (ou deslocado externamente da) superfície do crânio 3D.
 * phi = 0 é frente (+Z), ±PI/2 laterais (±X), ±PI nuca (-Z).
 * ny ∈ [-1, +1] vai do queixo (-1) ao topo do crânio (+1).
 */
export function sampleHeadSurfacePoint(
  ny: number,
  phi: number,
  headRadius: number,
  headHalfH: number,
  gender: AvatarGender,
  radialOffset = 0,
  target = new THREE.Vector3()
): THREE.Vector3 {
  const isMale = gender === 'masculino';
  const isNeutral = gender === 'neutro';
  const baseRatio = sampleHeadProfileRadiusRatio(ny, gender);
  const horizFactor = Math.sqrt(Math.max(0, 1 - ny * ny));
  const r = Math.max(0, baseRatio * headRadius + radialOffset * horizFactor);

  let x = r * Math.sin(phi);
  const y = ny * headHalfH + Math.max(0, ny) * radialOffset;
  let z = r * Math.cos(phi);

  if (z >= 0) {
    z *= 0.88;
    if (ny < -0.15 && ny > -0.95) {
      z += 0.005 * Math.max(0, 1 - Math.abs(x) / headRadius);
    }
  } else {
    z *= 1.02;
  }

  if (ny < -0.18 && ny > -0.78) {
    const jawFactor = isMale ? 1.06 : isNeutral ? 1.0 : 0.94;
    x *= jawFactor;
  }

  return target.set(x, y, z);
}

/**
 * Gera geometria de cabeça esculpida fiel ao contorno 2D de MeDollSvg:
 * - Masculino: fronte firme, mandíbula angular na metade inferior e queixo definido
 * - Feminino/Neutro: oval delicado com afunilamento suave até o queixo
 */
export function createSculptedHeadGeometry(
  headRadius: number,
  headHalfH: number,
  gender: AvatarGender
): THREE.BufferGeometry {
  const isMale = gender === 'masculino';
  const isNeutral = gender === 'neutro';
  const rTable = isMale ? HEAD_PROFILE_R_MALE : HEAD_PROFILE_R_FEM;

  // Perfil vertical de baixo (queixo) para cima (topo do crânio)
  const profile: THREE.Vector2[] = HEAD_PROFILE_NY.map(
    (ny, idx) => new THREE.Vector2(headRadius * rTable[idx], headHalfH * ny)
  );

  const geo = new THREE.LatheGeometry(profile, 32);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);

    const ny = y / headHalfH; // -1 (queixo) a +1 (topo)

    // Profundidade antero-posterior natural do crânio (Z ligeiramente mais longo na parte de trás, face levemente plana)
    if (z >= 0) {
      z *= 0.88;
      // Leve projeção suave do plano facial médio (maçãs do rosto e queixo)
      if (ny < -0.15 && ny > -0.95) {
        z += 0.005 * Math.max(0, 1 - Math.abs(x) / headRadius);
      }
    } else {
      z *= 1.02;
    }

    // Mandíbula masculina levemente mais angulosa nos lados inferiores; feminina oval suave
    if (ny < -0.18 && ny > -0.78) {
      const jawFactor = isMale ? 1.06 : isNeutral ? 1.0 : 0.94;
      x *= jawFactor;
    }

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Cria geometria 3D para lábios idêntica ao desenho 2D (arco do cupido feminino / lábio fechado masculino).
 */
function createLipsMesh(
  isMale: boolean,
  isNeutral: boolean,
  lipMat: THREE.Material,
  creaseMat: THREE.Material,
  headHalfH: number
): THREE.Group {
  const grp = new THREE.Group();
  const w = isMale ? 0.0245 : 0.024;

  const lipShape = new THREE.Shape();
  if (isMale) {
    // M132.5,107.5 Q140,105.5 147.5,107.5 Q144,111.5 140,111.5 Q136,111.5 132.5,107.5 Z
    lipShape.moveTo(-w, 0);
    lipShape.quadraticCurveTo(0, 0.0048, w, 0);
    lipShape.quadraticCurveTo(w * 0.52, -0.0075, 0, -0.0078);
    lipShape.quadraticCurveTo(-w * 0.52, -0.0075, -w, 0);
  } else {
    // Arco do cupido acentuado + lábio inferior cheio: M132,107 Q136,104.2 140,106.2 Q144,104.2 148,107 Q144,112.4 140,112.4 Q136,112.4 132,107 Z
    lipShape.moveTo(-w, 0);
    lipShape.quadraticCurveTo(-w * 0.5, 0.0075, 0, 0.0028);
    lipShape.quadraticCurveTo(w * 0.5, 0.0075, w, 0);
    lipShape.quadraticCurveTo(w * 0.52, -0.0098, 0, -0.0102);
    lipShape.quadraticCurveTo(-w * 0.52, -0.0098, -w, 0);
  }

  const lipGeo = new THREE.ExtrudeGeometry(lipShape, {
    depth: 0.004,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.0018,
    bevelSegments: 3,
    curveSegments: 14,
  });
  lipGeo.center();
  const lipMesh = new THREE.Mesh(lipGeo, lipMat);
  grp.add(lipMesh);

  // Linha sutil de encontro dos lábios (M133,107.5 Q140,109 147,107.5)
  const creaseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-w * 0.92, 0.0004, 0.0034),
    new THREE.Vector3(0, -0.0018, 0.0046),
    new THREE.Vector3(w * 0.92, 0.0004, 0.0034),
  ]);
  const creaseMesh = new THREE.Mesh(new THREE.TubeGeometry(creaseCurve, 12, 0.00085, 6, false), creaseMat);
  grp.add(creaseMesh);

  // Ponto de brilho suave no lábio inferior feminino/neutro
  if (!isMale) {
    const sheenMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.0036, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: isNeutral ? 0.35 : 0.5 })
    );
    sheenMesh.scale.set(2.1, 0.55, 0.45);
    sheenMesh.position.set(0, -0.0048, 0.0038);
    grp.add(sheenMesh);
  }

  // Posiciona na curvatura facial exata de y ≈ 108/520 no 2D (-0.54 * headHalfH)
  grp.position.set(0, -headHalfH * 0.52, 0);
  return grp;
}

/**
 * Constrói o avatar 3D idêntico ao modelo 2D (MeDollSvg), com olhos amendoados,
 * pálpebras com animação contínua de piscar, nariz fino, lábios com arco do cupido,
 * orelhas esculpidas, mãos de 5 dedos, pés descalços com dedos e cueca/biquíni padrão.
 */
export function createAvatar3DRig(opts: {
  avatarGender: AvatarGender;
  skinTone: SkinToneId;
  faceCustomization?: AvatarFaceCustomization;
  withShadowDisc?: boolean;
}): Avatar3DRig {
  const m = getAvatarMetrics(opts.avatarGender);
  const skinInfo = SKIN_TONES.find((s) => s.id === opts.skinTone) || SKIN_TONES[1];
  const fc = opts.faceCustomization || DEFAULT_FACE_CUSTOMIZATION;
  const isMale = opts.avatarGender === 'masculino';
  const isFemale = opts.avatarGender === 'feminino';
  const isNeutral = opts.avatarGender === 'neutro';

  const skinMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(skinInfo.base),
    roughness: 0.58,
    metalness: 0.0,
    clearcoat: 0.12,
    clearcoatRoughness: 0.38,
    sheen: 0.46,
    sheenRoughness: 0.42,
    sheenColor: new THREE.Color(skinInfo.blush),
  });

  const skinShadowMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(skinInfo.shadow),
    roughness: 0.65,
    metalness: 0.0,
  });

  const underwearMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#232732'),
    roughness: 0.72,
    metalness: 0.02,
  });

  const waistbandMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#E5E7EB'),
    roughness: 0.55,
    metalness: 0.04,
  });

  const bikiniTrimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3B4252'),
    roughness: 0.52,
    metalness: 0.06,
  });

  const root = new THREE.Group();
  root.name = 'Avatar3DRoot';

  if (opts.withShadowDisc !== false) {
    const shadowGeo = new THREE.PlaneGeometry(0.68, 0.68);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: getRadialShadowTexture(),
      transparent: true,
      depthWrite: false,
    });
    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.004;
    root.add(shadowDisc);
  }

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const footH = 0.056;
  const legHipY = m.calfLen + m.thighLen + footH;

  // =========================================================================
  // 1. PÉLVIS + CUECA PADRÃO (Masculino) / CALCINHA DE BIQUÍNI (Feminino/Neutro)
  // =========================================================================
  const pelvis = new THREE.Group();
  pelvis.position.set(0, legHipY, 0);
  bodyPivot.add(pelvis);

  if (isMale) {
    const pelvisSkinTop = new THREE.Mesh(
      new THREE.CylinderGeometry(m.waistW * 0.96, m.waistW * 0.98, 0.036, 22),
      skinMat
    );
    pelvisSkinTop.scale.set(1, 1, 0.66);
    pelvisSkinTop.position.y = 0.092;
    pelvis.add(pelvisSkinTop);

    const cuecaPts = [
      new THREE.Vector2(m.hipW * 0.78, -0.025),
      new THREE.Vector2(m.hipW * 0.97, 0.015),
      new THREE.Vector2(m.waistW * 0.99, 0.085),
    ];
    const cuecaGeo = new THREE.LatheGeometry(cuecaPts, 24);
    cuecaGeo.scale(1, 1, 0.68);
    const cuecaMesh = new THREE.Mesh(cuecaGeo, underwearMat);
    cuecaMesh.castShadow = true;
    pelvis.add(cuecaMesh);

    const cuecaWaistband = new THREE.Mesh(
      new THREE.CylinderGeometry(m.waistW * 1.01, m.waistW * 1.01, 0.024, 24),
      waistbandMat
    );
    cuecaWaistband.scale.set(1, 1, 0.69);
    cuecaWaistband.position.y = 0.078;
    pelvis.add(cuecaWaistband);
  } else {
    // Cintura alta em pele + calcinha cavada do biquíni (#232732 + #3B4252)
    const pelvisPts = [
      new THREE.Vector2(m.hipW * 0.72, -0.02),
      new THREE.Vector2(m.hipW * 0.98, 0.018),
      new THREE.Vector2(m.waistW * 1.01, 0.092),
    ];
    const pelvisGeo = new THREE.LatheGeometry(pelvisPts, 24);
    pelvisGeo.scale(1, 1, 0.67);
    const pelvisSkin = new THREE.Mesh(pelvisGeo, skinMat);
    pelvisSkin.castShadow = true;
    pelvis.add(pelvisSkin);

    const bikiniBottomPts = [
      new THREE.Vector2(m.hipW * 0.75, -0.022),
      new THREE.Vector2(m.hipW * 0.995, 0.016),
      new THREE.Vector2(m.hipW * 0.96, 0.048),
    ];
    const bikiniBottomGeo = new THREE.LatheGeometry(bikiniBottomPts, 24);
    bikiniBottomGeo.scale(1, 1, 0.69);
    const bikiniBottom = new THREE.Mesh(bikiniBottomGeo, underwearMat);
    bikiniBottom.castShadow = true;
    pelvis.add(bikiniBottom);

    const bikiniHipStrap = new THREE.Mesh(
      new THREE.CylinderGeometry(m.hipW * 0.975, m.hipW * 0.975, 0.012, 24),
      bikiniTrimMat
    );
    bikiniHipStrap.scale.set(1, 1, 0.70);
    bikiniHipStrap.position.y = 0.048;
    pelvis.add(bikiniHipStrap);
  }

  // =========================================================================
  // 2. TORSO ANATÔMICO (V-Taper Masculino / Ampulheta Feminina) + BIQUÍNI TOP
  // =========================================================================
  const torso = new THREE.Group();
  torso.position.set(0, 0.085, 0);
  pelvis.add(torso);

  const torsoPts: THREE.Vector2[] = isMale
    ? [
        new THREE.Vector2(m.waistW * 0.96, 0.0),
        new THREE.Vector2(m.waistW * 0.99, m.torsoH * 0.24),
        new THREE.Vector2(m.chestW * 0.98, m.torsoH * 0.58),
        new THREE.Vector2(m.shoulderHalfW * 0.89, m.torsoH * 0.88),
        new THREE.Vector2(0.052, m.torsoH),
      ]
    : isNeutral
      ? [
          new THREE.Vector2(m.waistW * 1.0, 0.0),
          new THREE.Vector2(m.waistW * 0.95, m.torsoH * 0.22),
          new THREE.Vector2(m.chestW * 1.0, m.torsoH * 0.60),
          new THREE.Vector2(m.shoulderHalfW * 0.86, m.torsoH * 0.88),
          new THREE.Vector2(0.042, m.torsoH),
        ]
      : [
          new THREE.Vector2(m.waistW * 1.01, 0.0),
          new THREE.Vector2(m.waistW * 0.92, m.torsoH * 0.22),
          new THREE.Vector2(m.chestW * 1.01, m.torsoH * 0.60),
          new THREE.Vector2(m.shoulderHalfW * 0.86, m.torsoH * 0.88),
          new THREE.Vector2(0.034, m.torsoH),
        ];

  const torsoGeo = new THREE.LatheGeometry(torsoPts, 26);
  torsoGeo.scale(1, 1, isMale ? 0.64 : 0.66);
  const torsoMesh = new THREE.Mesh(torsoGeo, skinMat);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torso.add(torsoMesh);

  // Clavículas suaves marcadas como no 2D (M112,146 Q128,151 138,147)
  for (const side of [-1, 1]) {
    const clavCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.015, m.torsoH * 0.91, m.chestDepth * 0.44),
      new THREE.Vector3(side * m.shoulderHalfW * 0.42, m.torsoH * 0.90, m.chestDepth * 0.36),
      new THREE.Vector3(side * m.shoulderHalfW * 0.72, m.torsoH * 0.92, m.chestDepth * 0.22),
    ]);
    const clav = new THREE.Mesh(
      new THREE.TubeGeometry(clavCurve, 10, 0.0022, 6, false),
      skinShadowMat
    );
    torso.add(clav);
  }

  if (isMale) {
    // Peitoral masculino sutil em pele natural (como linhas Q123,182 no 2D)
    const pecL = new THREE.Mesh(new THREE.SphereGeometry(0.046, 16, 12), skinMat);
    pecL.position.set(-0.050, m.torsoH * 0.65, m.chestDepth * 0.43);
    pecL.scale.set(1.16, 0.82, 0.54);
    const pecR = pecL.clone();
    pecR.position.x = 0.050;
    torso.add(pecL, pecR);
  } else {
    // Parte superior do biquíni idêntica ao 2D (bojos triangulares + faixa dorsal + alças finas até os ombros)
    if (isFemale) {
      const bustSkinL = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 14), skinMat);
      bustSkinL.position.set(-0.040, m.torsoH * 0.59, m.chestDepth * 0.42);
      bustSkinL.scale.set(1, 0.88, 0.82);
      const bustSkinR = bustSkinL.clone();
      bustSkinR.position.x = 0.040;
      torso.add(bustSkinL, bustSkinR);
    }

    const bikiniCupL = new THREE.Mesh(new THREE.SphereGeometry(0.0445, 16, 14), underwearMat);
    bikiniCupL.position.set(-0.040, m.torsoH * 0.59, m.chestDepth * 0.45);
    bikiniCupL.scale.set(0.98, 0.90, 0.84);
    const bikiniCupR = bikiniCupL.clone();
    bikiniCupR.position.x = 0.040;

    const bikiniChestBand = new THREE.Mesh(
      new THREE.CylinderGeometry(m.chestW * 0.99, m.chestW * 0.97, 0.032, 24),
      underwearMat
    );
    bikiniChestBand.scale.set(1, 1, 0.69);
    bikiniChestBand.position.set(0, m.torsoH * 0.55, 0);

    const strapLen = m.torsoH * 0.36;
    const strapL = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0055, 0.0055, strapLen, 8),
      bikiniTrimMat
    );
    strapL.position.set(-0.040, m.torsoH * 0.77, m.chestDepth * 0.32);
    strapL.rotation.x = -0.24;
    strapL.rotation.z = -0.14;
    const strapR = strapL.clone();
    strapR.position.x = 0.040;
    strapR.rotation.z = 0.14;

    torso.add(bikiniCupL, bikiniCupR, bikiniChestBand, strapL, strapR);
  }

  // Ombros em pele
  const shoulderCapR = isMale ? 0.042 : isNeutral ? 0.035 : 0.030;
  const shoulderCapL = new THREE.Mesh(new THREE.SphereGeometry(shoulderCapR, 14, 12), skinMat);
  shoulderCapL.position.set(-m.shoulderHalfW * 0.92, m.torsoH * 0.87, 0);
  const shoulderCapRMesh = shoulderCapL.clone();
  shoulderCapRMesh.position.x = m.shoulderHalfW * 0.92;
  torso.add(shoulderCapL, shoulderCapRMesh);

  // =========================================================================
  // 3. PESCOÇO & CABEÇA ESCULPIDA (PROPORÇÃO IDÊNTICA AO MODELO 2D)
  // =========================================================================
  const neck = new THREE.Group();
  neck.position.set(0, m.torsoH - 0.008, 0);
  torso.add(neck);

  const neckR = isMale ? 0.046 : isNeutral ? 0.036 : 0.029;
  const neckH = isMale ? 0.070 : 0.074;

  // Base do pescoço em colar afunilado para transição perfeita com o tronco/clavículas
  const neckBaseFlange = new THREE.Mesh(
    new THREE.CylinderGeometry(neckR * 1.02, neckR * 1.24, 0.018, 20),
    skinMat
  );
  neckBaseFlange.position.y = 0.007;
  neck.add(neckBaseFlange);

  const neckMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(neckR * 0.92, neckR * 1.06, neckH, 18),
    skinMat
  );
  neckMesh.position.y = neckH * 0.48;
  neckMesh.castShadow = true;
  neck.add(neckMesh);

  // Esfera de articulação occipital superior (evita frestas ao inclinar a cabeça)
  const neckTopCap = new THREE.Mesh(
    new THREE.SphereGeometry(neckR * 0.98, 16, 12),
    skinMat
  );
  neckTopCap.position.y = neckH * 0.94;
  neck.add(neckTopCap);

  const head = new THREE.Group();
  head.position.set(0, m.headHalfH * 0.95 + neckH * 0.62, 0.004);
  neck.add(head);

  const headGeo = createSculptedHeadGeometry(m.headRadius, m.headHalfH, opts.avatarGender);
  const skull = new THREE.Mesh(headGeo, skinMat);
  skull.castShadow = true;
  skull.receiveShadow = true;
  head.add(skull);

  // Orelhas esculpidas na altura média da cabeça (cy = 89/520 no 2D)
  const earL = new THREE.Mesh(new THREE.SphereGeometry(m.headRadius * 0.19, 14, 12), skinMat);
  earL.scale.set(0.42, 1.38, 0.68);
  earL.position.set(-m.headRadius * 0.96, -m.headHalfH * 0.06, -0.008);
  earL.rotation.y = 0.22;
  const earR = earL.clone();
  earR.position.x = m.headRadius * 0.96;
  earR.rotation.y = -0.22;
  head.add(earL, earR);

  // =========================================================================
  // 4. ROSTO 3D IDÊNTICO AO 2D (Olhos amendoados + Piscar, Nariz fino, Boca com Arco do Cupido)
  // =========================================================================
  const faceZ = m.headRadius * 0.77;
  const faceGroup = new THREE.Group();
  faceGroup.position.set(0, 0, faceZ);
  head.add(faceGroup);

  const scleraMat = new THREE.MeshPhysicalMaterial({
    color: 0xfcfdfd,
    roughness: 0.10,
    clearcoat: 0.92,
    clearcoatRoughness: 0.05,
  });
  const irisMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(fc.eyeColor),
    map: getIrisCanvasTexture(opts.avatarGender),
    roughness: 0.08,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x141210 });
  const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const softHighlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 });
  const lashMat = new THREE.MeshStandardMaterial({ color: 0x181412, roughness: 0.45 });
  const browMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(fc.eyebrowColor || '#2a1d17'),
    roughness: 0.58,
  });
  const creaseMat = new THREE.MeshStandardMaterial({ color: 0x2b231f, roughness: 0.70 });

  const blushMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(skinInfo.blush),
    transparent: true,
    opacity: isFemale ? 0.34 : isNeutral ? 0.25 : 0.16,
    depthWrite: false,
  });

  // Cor labial idêntica ao 2D ou customizada pelo jogador
  const lipColor = fc.mouthColor || (isMale ? skinInfo.shadow : isNeutral ? '#BC707B' : '#C65B6F');
  const lipMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(lipColor),
    roughness: isMale ? 0.48 : 0.20,
    clearcoat: isMale ? 0.16 : 0.76,
    clearcoatRoughness: 0.14,
  });

  // Posição & tamanho dos olhos com ajustes de espaçamento (X), altura (Y) e escala
  const eyeSpacing = m.headRadius * (isMale ? 0.45 : 0.48);
  const eyeOffsetX = (fc.eyesPosX ?? 0) * 0.00075;
  const eyeOffsetY = (fc.eyesPosY ?? 0) * 0.00075;
  const eyeScaleFactor = Math.max(0.5, Math.min(1.8, fc.eyesScale ?? 1.0));
  const adjustedEyeSpacing = Math.max(0.015, eyeSpacing + eyeOffsetX);
  const eyeY = m.headHalfH * 0.08 + eyeOffsetY;
  const eyeBaseR = m.headRadius * 0.21;

  const buildEyeWithBlink = (side: -1 | 1) => {
    const eyeAssembly = new THREE.Group();
    eyeAssembly.position.set(side * adjustedEyeSpacing, eyeY, -0.002);
    eyeAssembly.scale.set(eyeScaleFactor, eyeScaleFactor, eyeScaleFactor);
    eyeAssembly.rotation.y = side * (fc.eyeStyle === 'marcado' ? 0.22 : 0.16);

    // Grupo interno da esclera + íris + pupila + brilho (pressiona levemente no piscar)
    const eyeInner = new THREE.Group();
    eyeAssembly.add(eyeInner);

    // Esclera em formato amendoado (larga na horizontal, delicada na vertical)
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(eyeBaseR, 20, 14), scleraMat);
    if (fc.eyeStyle === 'grande') sclera.scale.set(1.35, 0.88, 0.44);
    else if (fc.eyeStyle === 'marcado') sclera.scale.set(1.26, 0.64, 0.42);
    else if (fc.eyeStyle === 'suave') sclera.scale.set(1.18, 0.78, 0.42);
    else sclera.scale.set(1.22, 0.72, 0.42);
    eyeInner.add(sclera);

    // Íris texturizada fiel ao gradiente radial 2D
    const iris = new THREE.Mesh(new THREE.SphereGeometry(eyeBaseR * 0.62, 18, 12), irisMat);
    iris.scale.set(1.0, 1.02, 0.38);
    iris.position.set(-side * 0.0005, 0, eyeBaseR * 0.30);
    eyeInner.add(iris);

    // Pupila escura (#141210)
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(eyeBaseR * 0.30, 14, 10), pupilMat);
    pupil.scale.set(1, 1, 0.36);
    pupil.position.set(-side * 0.0005, 0, eyeBaseR * 0.41);
    eyeInner.add(pupil);

    // Reflexo branco característico superior direito (cx=128.7, cy=81.6)
    const glint = new THREE.Mesh(new THREE.SphereGeometry(eyeBaseR * 0.19, 10, 8), highlightMat);
    glint.scale.set(1, 1, 0.45);
    glint.position.set(eyeBaseR * 0.24, eyeBaseR * 0.22, eyeBaseR * 0.45);

    // Segundo reflexo sutil inferior para brilho vívido de profundidade
    const glintSecondary = new THREE.Mesh(new THREE.SphereGeometry(eyeBaseR * 0.085, 8, 6), softHighlightMat);
    glintSecondary.scale.set(1, 1, 0.45);
    glintSecondary.position.set(-eyeBaseR * 0.16, -eyeBaseR * 0.14, eyeBaseR * 0.42);

    eyeInner.add(glint, glintSecondary);

    // Contorno sutil inferior da pálpebra
    const lowerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-eyeBaseR * 1.15, -0.0005, eyeBaseR * 0.16),
      new THREE.Vector3(0, -eyeBaseR * 0.56, eyeBaseR * 0.40),
      new THREE.Vector3(eyeBaseR * 1.15, -0.0005, eyeBaseR * 0.16),
    ]);
    const lowerRim = new THREE.Mesh(
      new THREE.TubeGeometry(lowerCurve, 14, 0.00075, 6, false),
      creaseMat
    );
    eyeAssembly.add(lowerRim);

    // Dobra da pálpebra superior acima do olho (M121,79.5 Q127,76.8 133,79.8)
    const creaseArc = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-eyeBaseR * 1.04, eyeBaseR * 0.62, eyeBaseR * 0.20),
      new THREE.Vector3(0, eyeBaseR * 0.94, eyeBaseR * 0.42),
      new THREE.Vector3(eyeBaseR * 1.04, eyeBaseR * 0.62, eyeBaseR * 0.20),
    ]);
    const eyeCrease = new THREE.Mesh(
      new THREE.TubeGeometry(creaseArc, 14, 0.0008, 6, false),
      skinShadowMat
    );
    eyeAssembly.add(eyeCrease);

    // Pivô da Pálpebra Superior Animada (Piscar realista em 3D)
    const upperLidPivot = new THREE.Group();
    eyeAssembly.add(upperLidPivot);

    // Concha cutânea curva da pálpebra superior (hemisfério frontal limpo)
    const upperLidCap = new THREE.Mesh(
      new THREE.SphereGeometry(eyeBaseR * 1.09, 18, 12, 0, Math.PI, 0, Math.PI * 0.50),
      skinMat
    );
    upperLidCap.scale.set(1.24, 0.78, 0.47);
    upperLidCap.rotation.x = Math.PI * 0.04;
    upperLidPivot.add(upperLidCap);

    // Delineado / Cílio superior acompanhando a borda inferior da pálpebra móvel
    const lashCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-eyeBaseR * 1.18, 0.001, eyeBaseR * 0.18),
      new THREE.Vector3(0, eyeBaseR * 0.24, eyeBaseR * 0.47),
      new THREE.Vector3(eyeBaseR * 1.18, 0.001, eyeBaseR * 0.18),
    ]);
    const upperLash = new THREE.Mesh(
      new THREE.TubeGeometry(lashCurve, 16, isMale ? 0.0016 : 0.0021, 6, false),
      lashMat
    );
    upperLidPivot.add(upperLash);

    // Cílios externos delicados femininos / neutros (M120,82.2 L117.8,79.8)
    if (!isMale) {
      for (let w = 0; w < 2; w++) {
        const lashFlick = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.00075, 0.0055, 3, 5),
          lashMat
        );
        lashFlick.position.set(
          side * (eyeBaseR * (1.14 - w * 0.22)),
          eyeBaseR * (0.16 + w * 0.18),
          eyeBaseR * 0.24
        );
        lashFlick.rotation.z = side * -(0.65 + w * 0.2);
        upperLidPivot.add(lashFlick);
      }
    }

    // Posição aberta padrão da pálpebra superior
    upperLidPivot.rotation.x = -0.62;
    faceGroup.add(eyeAssembly);

    // Sobrancelha estilizada acompanhando o estilo escolhido e transformações
    const browOffsetX = (fc.eyebrowsPosX ?? 0) * 0.00075;
    const browOffsetY = (fc.eyebrowsPosY ?? 0) * 0.00075;
    const browScaleFactor = Math.max(0.5, Math.min(1.8, fc.eyebrowsScale ?? 1.0));

    const browRadius =
      (fc.eyebrowStyle === 'fina'
        ? 0.0014
        : fc.eyebrowStyle === 'grossa'
          ? 0.0035
          : fc.eyebrowStyle === 'reta'
            ? 0.0020
            : isMale
              ? 0.0032
              : 0.0020) * browScaleFactor;

    const browBaseY = m.headHalfH * (isMale ? 0.31 : 0.34);
    const browY = browBaseY + browOffsetY;
    const browX = adjustedEyeSpacing + browOffsetX;
    const browHalfWidth = 0.018 * browScaleFactor;

    const browPoints =
      fc.eyebrowStyle === 'reta'
        ? [
            new THREE.Vector3(side * (browX - browHalfWidth), browY, -0.002),
            new THREE.Vector3(side * browX, browY, 0.004),
            new THREE.Vector3(side * (browX + browHalfWidth), browY, -0.004),
          ]
        : [
            new THREE.Vector3(side * (browX - browHalfWidth), browY - 0.003 * browScaleFactor, -0.002),
            new THREE.Vector3(side * browX, browY + (isMale ? 0.004 : 0.006) * browScaleFactor, 0.004),
            new THREE.Vector3(side * (browX + browHalfWidth), browY - 0.003 * browScaleFactor, -0.006),
          ];
    const browArc = new THREE.CatmullRomCurve3(browPoints);
    const brow = new THREE.Mesh(new THREE.TubeGeometry(browArc, 14, browRadius, 6, false), browMat);
    faceGroup.add(brow);

    // Blush suave nas maçãs do rosto (cy=95 -> -0.21 * headHalfH)
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 10), blushMat);
    cheek.scale.set(1.25, 0.68, 0.28);
    cheek.position.set(side * (m.headRadius * 0.56), -m.headHalfH * 0.20, -0.008);
    cheek.rotation.y = side * 0.28;
    faceGroup.add(cheek);

    return { upperLidPivot, eyeInner };
  };

  const leftEyeRig = buildEyeWithBlink(-1);
  const rightEyeRig = buildEyeWithBlink(1);

  // Nariz delicado idêntico ao 2D com estilo personalizado e ajustes posicionais/escala
  const noseOffsetX = (fc.nosePosX ?? 0) * 0.0006;
  const noseOffsetY = (fc.nosePosY ?? 0) * 0.00075;
  const noseScaleFactor = Math.max(0.5, Math.min(1.8, fc.noseScale ?? 1.0));

  const noseGroup = new THREE.Group();
  noseGroup.position.set(noseOffsetX, -m.headHalfH * 0.08 + noseOffsetY, 0.011);
  noseGroup.scale.set(noseScaleFactor, noseScaleFactor, noseScaleFactor);

  const noseBridgeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, m.headHalfH * 0.12, 0.001),
    new THREE.Vector3(0, 0, 0.0065),
    new THREE.Vector3(0, -m.headHalfH * 0.13, 0.0105),
  ]);
  const noseBridge = new THREE.Mesh(
    new THREE.TubeGeometry(noseBridgeCurve, 10, 0.0032, 8, false),
    skinMat
  );
  if (fc.noseStyle === 'delicado') {
    noseBridge.scale.set(0.68, 0.95, 0.95);
  } else if (fc.noseStyle === 'reto') {
    noseBridge.scale.set(0.85, 1.05, 1.15);
  } else if (fc.noseStyle === 'arredondado') {
    noseBridge.scale.set(0.98, 1.0, 1.20);
  } else {
    noseBridge.scale.set(0.75, 1, 1.05);
  }

  const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.0052, 12, 10), skinMat);
  if (fc.noseStyle === 'delicado') {
    noseTip.scale.set(0.95, 0.70, 0.90);
  } else if (fc.noseStyle === 'arredondado') {
    noseTip.scale.set(1.35, 0.92, 1.15);
  } else {
    noseTip.scale.set(1.16, 0.80, 1.02);
  }
  noseTip.position.set(0, -m.headHalfH * 0.145, 0.010);

  // Sombra delicada sob a ponta do nariz (M137.5,96.2 Q140,97.4 142.8,96)
  const noseShadowCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.0048, -m.headHalfH * 0.165, 0.0065),
    new THREE.Vector3(0, -m.headHalfH * 0.178, 0.0092),
    new THREE.Vector3(0.0048, -m.headHalfH * 0.165, 0.0065),
  ]);
  const noseUnderShadow = new THREE.Mesh(
    new THREE.TubeGeometry(noseShadowCurve, 8, 0.00085, 6, false),
    skinShadowMat
  );
  noseGroup.add(noseBridge, noseTip, noseUnderShadow);
  faceGroup.add(noseGroup);

  // Lábios esculpidos com estilo personalizado e ajustes posicionais/escala
  const mouthOffsetX = (fc.mouthPosX ?? 0) * 0.0006;
  const mouthOffsetY = (fc.mouthPosY ?? 0) * 0.00075;
  const mouthScaleFactor = Math.max(0.5, Math.min(1.8, fc.mouthScale ?? 1.0));

  const lipsGroup = createLipsMesh(isMale, isNeutral, lipMat, creaseMat, m.headHalfH);
  if (fc.mouthStyle === 'cheia') lipsGroup.scale.set(1, 1.22, 1);
  else if (fc.mouthStyle === 'delicada') lipsGroup.scale.set(0.90, 0.78, 0.90);
  else if (fc.mouthStyle === 'natural') lipsGroup.scale.set(0.98, 0.92, 0.95);
  else lipsGroup.scale.set(1, 1, 1);

  lipsGroup.scale.multiplyScalar(mouthScaleFactor);
  lipsGroup.position.x += mouthOffsetX;
  lipsGroup.position.y += mouthOffsetY;
  lipsGroup.position.z = isMale ? -0.001 : -0.0055;
  faceGroup.add(lipsGroup);

  // =========================================================================
  // 5. BRAÇOS E MÃOS ARTICULADAS COM 5 DEDOS (Pose paralela Masc / A-frame Fem)
  // =========================================================================
  const armR = isMale ? 0.036 : isNeutral ? 0.030 : 0.025;
  const buildArm = (side: -1 | 1) => {
    const upper = new THREE.Group();
    upper.position.set(side * (m.shoulderHalfW + 0.004), m.torsoH * 0.87, 0);
    torso.add(upper);

    // Esfera anatômica do deltoide / encaixe do ombro (elimina corte seco e frestas na rotação)
    const shoulderDeltoid = new THREE.Mesh(
      new THREE.SphereGeometry(armR * 1.04, 16, 14),
      skinMat
    );
    shoulderDeltoid.scale.set(1.0, 1.08, 0.98);
    shoulderDeltoid.castShadow = true;
    upper.add(shoulderDeltoid);

    // Perfil cônico natural do braço (deltoide -> cotovelo)
    const upperGeo = new THREE.CylinderGeometry(armR, armR * 0.82, m.upperArmLen, 16);
    const upperMesh = new THREE.Mesh(upperGeo, skinMat);
    upperMesh.position.y = -m.upperArmLen * 0.5;
    upperMesh.castShadow = true;
    upper.add(upperMesh);

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(armR * 0.83, 14, 12), skinMat);
    elbow.position.y = -m.upperArmLen;
    upper.add(elbow);

    const forearm = new THREE.Group();
    forearm.position.set(0, -m.upperArmLen, 0);
    upper.add(forearm);

    // Calota de transição concêntrica do cotovelo no topo do antebraço (zero frestas ao flexionar)
    const elbowCap = new THREE.Mesh(new THREE.SphereGeometry(armR * 0.83, 14, 12), skinMat);
    elbowCap.castShadow = true;
    forearm.add(elbowCap);

    const foreMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(armR * 0.82, armR * 0.62, m.forearmLen, 16),
      skinMat
    );
    foreMesh.position.y = -m.forearmLen * 0.5;
    foreMesh.castShadow = true;
    forearm.add(foreMesh);

    // Articulação esférica de punho conectando o antebraço suavemente à mão
    const wristBall = new THREE.Mesh(new THREE.SphereGeometry(armR * 0.63, 12, 10), skinMat);
    wristBall.position.set(0, -m.forearmLen, 0.001);
    forearm.add(wristBall);

    // Mão estilizada com palma + polegar + 4 dedos alongados (igual aos 5 dedos do 2D)
    const handGroup = new THREE.Group();
    handGroup.position.set(0, -m.forearmLen - 0.007, 0.002);

    const palm = new THREE.Mesh(new THREE.SphereGeometry(armR * 0.72, 12, 10), skinMat);
    palm.scale.set(0.86, 1.15, 0.52);
    handGroup.add(palm);

    const thumb = new THREE.Mesh(
      new THREE.CapsuleGeometry(armR * 0.18, 0.020, 4, 6),
      skinMat
    );
    thumb.position.set(-side * armR * 0.62, 0.002, 0.010);
    thumb.rotation.z = side * 0.52;
    handGroup.add(thumb);

    const fingerOffsets = [-1.35, -0.45, 0.45, 1.35];
    const fingerLengths = [0.024, 0.028, 0.026, 0.021];
    fingerOffsets.forEach((f, idx) => {
      const finger = new THREE.Mesh(
        new THREE.CapsuleGeometry(armR * 0.13, fingerLengths[idx], 4, 6),
        skinMat
      );
      finger.position.set(f * armR * 0.24, -armR * 0.94 - fingerLengths[idx] * 0.3, 0.002);
      finger.rotation.x = 0.14;
      finger.rotation.z = f * -0.05;
      handGroup.add(finger);
    });

    forearm.add(handGroup);
    return { upper, forearm };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // =========================================================================
  // 6. PERNAS ESCULPIDAS (Coxa + Panturrilha anatômica + Pés descalços com 5 dedos)
  // =========================================================================
  const thighTopR = isMale ? 0.060 : isNeutral ? 0.061 : 0.062;
  const buildLeg = (side: -1 | 1) => {
    const thigh = new THREE.Group();
    thigh.position.set(side * m.hipX, -0.01, 0);
    pelvis.add(thigh);

    // Esfera anatômica do quadril / cabeça do fêmur (mantém volume preenchido sem recorte)
    const hipJoint = new THREE.Mesh(
      new THREE.SphereGeometry(thighTopR * 0.98, 18, 14),
      skinMat
    );
    hipJoint.scale.set(1.0, 1.03, 0.95);
    hipJoint.castShadow = true;
    thigh.add(hipJoint);

    // Coxa esculpida com LatheGeometry acompanhando a silhueta curvilínea 2D
    const thighPts = [
      new THREE.Vector2(thighTopR * 0.70, -m.thighLen),
      new THREE.Vector2(thighTopR * 0.80, -m.thighLen * 0.68),
      new THREE.Vector2(thighTopR * 0.96, -m.thighLen * 0.28),
      new THREE.Vector2(thighTopR * 1.0, 0),
    ];
    const thighGeo = new THREE.LatheGeometry(thighPts, 20);
    const thighMesh = new THREE.Mesh(thighGeo, skinMat);
    thighMesh.castShadow = true;
    thigh.add(thighMesh);

    const knee = new THREE.Mesh(new THREE.SphereGeometry(thighTopR * 0.70, 14, 12), skinMat);
    knee.position.y = -m.thighLen;
    thigh.add(knee);

    const calf = new THREE.Group();
    calf.position.set(0, -m.thighLen, 0);
    thigh.add(calf);

    // Calota de transição do joelho no topo da panturrilha (zero fresta em poses flexionadas)
    const kneeCap = new THREE.Mesh(
      new THREE.SphereGeometry(thighTopR * 0.70, 16, 12),
      skinMat
    );
    kneeCap.castShadow = true;
    calf.add(kneeCap);

    // Panturrilha com curva muscular natural até o tornozelo fino
    const calfPts = [
      new THREE.Vector2(thighTopR * 0.44, -m.calfLen),
      new THREE.Vector2(thighTopR * 0.56, -m.calfLen * 0.66),
      new THREE.Vector2(thighTopR * 0.74, -m.calfLen * 0.30),
      new THREE.Vector2(thighTopR * 0.69, 0),
    ];
    const calfGeo = new THREE.LatheGeometry(calfPts, 20);
    const calfMesh = new THREE.Mesh(calfGeo, skinMat);
    calfMesh.castShadow = true;
    calf.add(calfMesh);

    const foot = new THREE.Group();
    foot.position.set(0, -m.calfLen, 0);
    calf.add(foot);

    // Esfera anatômica do tornozelo ligando a canela suavemente ao pé
    const ankleBall = new THREE.Mesh(
      new THREE.SphereGeometry(thighTopR * 0.48, 14, 12),
      skinMat
    );
    ankleBall.scale.set(0.94, 1.0, 0.94);
    foot.add(ankleBall);

    // Pé descalço anatômico encostado perfeitamente no chão (Y = -footH + 0.01)
    const heelAnkle = new THREE.Mesh(
      new THREE.CylinderGeometry(thighTopR * 0.44, thighTopR * 0.50, 0.042, 16),
      skinMat
    );
    heelAnkle.position.set(0, -0.020, -0.004);

    const footBridge = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.026, 0.088, 6, 12),
      skinMat
    );
    footBridge.rotation.x = Math.PI * 0.45;
    footBridge.scale.set(1.18, 1.0, 0.68);
    footBridge.position.set(0, -0.032, 0.042);
    footBridge.castShadow = true;

    foot.add(heelAnkle, footBridge);

    // 5 dedos do pé descalço alinhados para frente
    for (let t = 0; t < 5; t++) {
      const isInner = t === 0;
      const offsetNorm = (t - 2) * 0.011 * -side;
      const toeR = isInner ? 0.0075 : 0.0058 - t * 0.0005;
      const toe = new THREE.Mesh(new THREE.SphereGeometry(toeR, 8, 8), skinMat);
      toe.scale.set(0.95, 0.75, 1.35);
      toe.position.set(offsetNorm, -0.040, 0.098 - t * 0.0025);
      foot.add(toe);
    }

    return { thigh, calf, foot };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // =========================================================================
  // 7. SOQUETES DE ANEXAÇÃO PARA ROUPAS E ACESSÓRIOS
  // =========================================================================
  const eyesSocket = new THREE.Group();
  eyesSocket.position.set(0, eyeY, faceZ + 0.012);
  head.add(eyesSocket);

  const neckSocket = new THREE.Group();
  neckSocket.position.set(0, 0.022, 0);
  neck.add(neckSocket);

  const chestSocket = new THREE.Group();
  chestSocket.position.set(0, m.torsoH * 0.64, 0);
  torso.add(chestSocket);

  const waistSocket = new THREE.Group();
  waistSocket.position.set(0, 0.015, 0);
  torso.add(waistSocket);

  const handRSocket = new THREE.Group();
  handRSocket.position.set(0, -m.forearmLen - 0.025, 0.02);
  rightArm.forearm.add(handRSocket);

  const wristLSocket = new THREE.Group();
  wristLSocket.position.set(0, -m.forearmLen + 0.022, 0);
  leftArm.forearm.add(wristLSocket);

  const wristRSocket = new THREE.Group();
  wristRSocket.position.set(0, -m.forearmLen + 0.022, 0);
  rightArm.forearm.add(wristRSocket);

  const clothingLayer = new THREE.Group();
  clothingLayer.name = 'ClothingLayer';
  root.add(clothingLayer);

  const rig: Avatar3DRig = {
    root,
    bodyPivot,
    pelvis,
    torso,
    neck,
    head,
    leftUpperArm: leftArm.upper,
    rightUpperArm: rightArm.upper,
    leftForearm: leftArm.forearm,
    rightForearm: rightArm.forearm,
    leftThigh: leftLeg.thigh,
    rightThigh: rightLeg.thigh,
    leftCalf: leftLeg.calf,
    rightCalf: rightLeg.calf,
    leftFoot: leftLeg.foot,
    rightFoot: rightLeg.foot,
    eyeBlink: {
      leftLidPivot: leftEyeRig.upperLidPivot,
      rightLidPivot: rightEyeRig.upperLidPivot,
      leftEyeInner: leftEyeRig.eyeInner,
      rightEyeInner: rightEyeRig.eyeInner,
      blinkPhaseOffset: Math.random() * 4.6,
    },
    clothingLayer,
    attachedParts: [],
    sockets: {
      head,
      eyes: eyesSocket,
      neck: neckSocket,
      chest: chestSocket,
      waist: waistSocket,
      pelvis,
      handR: handRSocket,
      wristL: wristLSocket,
      wristR: wristRSocket,
      leftFoot: leftLeg.foot,
      rightFoot: rightLeg.foot,
    },
    metrics: m,
    skinTone: opts.skinTone,
  };

  updateAvatarPose(rig, 'idle', 0);
  return rig;
}

/**
 * Calcula o fator de fechamento das pálpebras [0 = aberto, 1 = fechado] em ciclo natural de 4.6s
 * (fiel ao `.avatar-eye-blink` 2D, com piscada dupla ocasional para realismo orgânico).
 */
function computeEyeBlinkFactor(timeSec: number, phaseOffset: number): number {
  const cyclePeriod = 4.6;
  const total = timeSec + phaseOffset;
  const cycleIndex = Math.floor(total / cyclePeriod);
  const localT = (total % cyclePeriod) / cyclePeriod; // [0..1)

  // Piscada principal suave entre 90% e 96% do ciclo (~270ms)
  let blink = 0;
  if (localT >= 0.90 && localT <= 0.96) {
    const u = (localT - 0.90) / 0.06;
    blink = Math.sin(u * Math.PI);
  } else if (cycleIndex % 3 === 1 && localT >= 0.81 && localT <= 0.865) {
    // Piscada dupla natural a cada 3 ciclos
    const u = (localT - 0.81) / 0.055;
    blink = Math.sin(u * Math.PI) * 0.95;
  }

  // Curva rápida de fechamento e abertura suave
  return Math.pow(blink, 0.82);
}

interface JointPoseState {
  initialized: boolean;
  lastTimeSec: number;
  bodyY: number;
  pelvisX: number;
  pelvisY: number;
  pelvisZ: number;
  torsoX: number;
  torsoY: number;
  torsoZ: number;
  headX: number;
  headY: number;
  headZ: number;
  lThighX: number;
  lThighZ: number;
  rThighX: number;
  rThighZ: number;
  lCalfX: number;
  rCalfX: number;
  lArmX: number;
  lArmY: number;
  lArmZ: number;
  rArmX: number;
  rArmY: number;
  rArmZ: number;
  lForeX: number;
  lForeZ: number;
  rForeX: number;
  rForeZ: number;
}

const rigAnimStates = new WeakMap<Avatar3DRig, JointPoseState>();

// Objeto scratch pré-alocado para metas de articulação (zero alocações por frame)
const _tgt: JointPoseState = {
  initialized: true,
  lastTimeSec: 0,
  bodyY: 0,
  pelvisX: 0,
  pelvisY: 0,
  pelvisZ: 0,
  torsoX: 0,
  torsoY: 0,
  torsoZ: 0,
  headX: 0,
  headY: 0,
  headZ: 0,
  lThighX: 0,
  lThighZ: 0,
  rThighX: 0,
  rThighZ: 0,
  lCalfX: 0,
  rCalfX: 0,
  lArmX: 0,
  lArmY: 0,
  lArmZ: 0,
  rArmX: 0,
  rArmY: 0,
  rArmZ: 0,
  lForeX: -0.08,
  lForeZ: 0,
  rForeX: -0.08,
  rForeZ: 0,
};

function resetScratchTargets(restArmZ: number, isMale: boolean): void {
  _tgt.bodyY = 0;
  _tgt.pelvisX = 0;
  _tgt.pelvisY = 0;
  _tgt.pelvisZ = 0;
  _tgt.torsoX = 0;
  _tgt.torsoY = 0;
  _tgt.torsoZ = 0;
  _tgt.headX = 0;
  _tgt.headY = 0;
  _tgt.headZ = 0;
  _tgt.lThighX = 0;
  _tgt.lThighZ = isMale ? -0.025 : -0.015;
  _tgt.rThighX = 0;
  _tgt.rThighZ = isMale ? 0.025 : 0.015;
  _tgt.lCalfX = 0;
  _tgt.rCalfX = 0;
  _tgt.lArmX = 0;
  _tgt.lArmY = 0;
  _tgt.lArmZ = -restArmZ;
  _tgt.rArmX = 0;
  _tgt.rArmY = 0;
  _tgt.rArmZ = restArmZ;
  _tgt.lForeX = -0.08;
  _tgt.lForeZ = 0;
  _tgt.rForeX = -0.08;
  _tgt.rForeZ = 0;
}

function getOrCreateRigAnimState(rig: Avatar3DRig): JointPoseState {
  let st = rigAnimStates.get(rig);
  if (!st) {
    st = { ..._tgt, initialized: false, lastTimeSec: 0 };
    rigAnimStates.set(rig, st);
  }
  return st;
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Calcula pose dinâmica quando o avatar está parado ('idle') alternando entre 6 atitudes
 * naturais (contrapposto mão na cintura, olhar curioso, checar relógio, alongamento,
 * braços cruzados confiantes e balanço sutil) com transição suave e fase individual.
 */
function applyDynamicIdleTargets(
  timeSec: number,
  phaseSeed: number,
  restArmZ: number,
  isMale: boolean,
  breathe: number,
): void {
  const localTime = timeSec + phaseSeed * 2.3;
  const poseDuration = 4.6;
  const totalPoses = 6;
  const cyclePos = localTime / poseDuration;
  const poseIdx = Math.floor(cyclePos) % totalPoses;
  const u = cyclePos - Math.floor(cyclePos); // [0..1)

  // Envelope suave de entrada e saída dentro da janela de 4.6s (0..0.18 fade-in, 0.82..1 fade-out)
  const blend = smoothstep01(0, 0.2, u) * (1 - smoothstep01(0.8, 1, u));

  // Base orgânica contínua de respiração
  _tgt.torsoX = breathe * 0.45;
  _tgt.lArmZ = -restArmZ - breathe * 0.5;
  _tgt.rArmZ = restArmZ + breathe * 0.5;
  _tgt.headY = Math.sin(localTime * 0.65) * 0.05;

  if (poseIdx === 0) {
    // 1. Relaxado atento com leve contrapposto e olhar suave
    _tgt.pelvisZ = 0.03 * blend;
    _tgt.torsoZ = -0.024 * blend;
    _tgt.headY += Math.sin(u * Math.PI * 2) * 0.14 * blend;
    _tgt.headZ = 0.03 * Math.sin(u * Math.PI) * blend;
    _tgt.rThighX = -0.08 * blend;
    _tgt.rCalfX = 0.12 * blend;
  } else if (poseIdx === 1) {
    // 2. Mão na cintura estilosa + peso apoiado em uma perna
    _tgt.pelvisZ = -0.055 * blend;
    _tgt.torsoZ = 0.04 * blend;
    _tgt.torsoY = -0.08 * blend;
    _tgt.headY = 0.12 * blend;
    _tgt.headZ = -0.045 * blend;
    _tgt.lThighX = -0.11 * blend;
    _tgt.lCalfX = 0.16 * blend;
    _tgt.lArmZ = THREE.MathUtils.lerp(-restArmZ, -0.58, blend);
    _tgt.lArmX = 0.06 * blend;
    _tgt.lForeZ = 0.92 * blend;
    _tgt.lForeX = -0.52 * blend;
    _tgt.rArmZ = restArmZ + 0.08 * blend;
  } else if (poseIdx === 2) {
    // 3. Olhando ao redor com curiosidade
    const glance = Math.sin(u * Math.PI * 2 - 0.5);
    _tgt.torsoY = glance * 0.16 * blend;
    _tgt.headY = glance * 0.34 * blend;
    _tgt.headX = -0.06 * Math.sin(u * Math.PI) * blend;
    _tgt.lArmX = -0.09 * Math.sin(u * Math.PI) * blend;
    _tgt.rArmX = 0.07 * Math.sin(u * Math.PI) * blend;
    _tgt.rForeX = -0.22 * blend;
  } else if (poseIdx === 3) {
    // 4. Olhar rápido no pulso / relógio ou pensar no queixo
    _tgt.torsoY = 0.07 * blend;
    _tgt.headX = 0.18 * blend;
    _tgt.headY = -0.14 * blend;
    _tgt.lArmX = -0.62 * blend;
    _tgt.lArmZ = THREE.MathUtils.lerp(-restArmZ, 0.18, blend);
    _tgt.lForeX = -1.18 * blend;
    _tgt.lForeZ = 0.42 * blend;
    _tgt.rArmZ = restArmZ + 0.05 * blend;
    _tgt.rThighZ = (isMale ? 0.04 : 0.03) * blend;
  } else if (poseIdx === 4) {
    // 5. Braços levemente cruzados / postura confiante de passarela
    _tgt.pelvisZ = 0.04 * blend;
    _tgt.torsoX = -0.03 * blend;
    _tgt.headY = -0.09 * Math.sin(u * Math.PI) * blend;
    _tgt.headZ = 0.035 * blend;
    _tgt.lArmX = -0.42 * blend;
    _tgt.rArmX = -0.46 * blend;
    _tgt.lArmZ = THREE.MathUtils.lerp(-restArmZ, 0.18, blend);
    _tgt.rArmZ = THREE.MathUtils.lerp(restArmZ, -0.18, blend);
    _tgt.lForeX = -0.82 * blend;
    _tgt.rForeX = -0.88 * blend;
    _tgt.lForeZ = 0.65 * blend;
    _tgt.rForeZ = -0.65 * blend;
    _tgt.rThighX = -0.09 * blend;
    _tgt.rCalfX = 0.14 * blend;
  } else {
    // 6. Alongamento sutil dos ombros + batida leve de pé
    const stretch = Math.sin(u * Math.PI);
    const footTap = Math.max(0, Math.sin(u * Math.PI * 6));
    _tgt.bodyY = stretch * 0.018 * blend;
    _tgt.torsoX = -0.07 * stretch * blend;
    _tgt.headX = -0.08 * stretch * blend;
    _tgt.lArmZ = THREE.MathUtils.lerp(-restArmZ, -0.42, stretch * blend);
    _tgt.rArmZ = THREE.MathUtils.lerp(restArmZ, 0.42, stretch * blend);
    _tgt.lArmX = 0.16 * stretch * blend;
    _tgt.rArmX = 0.16 * stretch * blend;
    _tgt.rThighX = -0.08 * footTap * blend;
    _tgt.rCalfX = 0.14 * footTap * blend;
  }
}

/**
 * Coreografias procedurais 3D completas para as 12 animações de dança da Starplaza.
 */
function applyDanceTargets(danceId: DanceAnimationId, timeSec: number, restArmZ: number): void {
  if (danceId === 'anim_aceno_amigavel') {
    const wave = Math.sin(timeSec * 8.4);
    const sway = Math.sin(timeSec * 2.8);
    _tgt.bodyY = Math.abs(Math.sin(timeSec * 2.8)) * 0.025;
    _tgt.pelvisZ = sway * 0.05;
    _tgt.torsoZ = -sway * 0.04;
    _tgt.headZ = 0.11 + sway * 0.05;
    _tgt.headY = sway * 0.12;
    // Braço direito erguido acenando com energia
    _tgt.rArmZ = 2.38 + wave * 0.24;
    _tgt.rArmX = -0.25;
    _tgt.rForeX = -0.35;
    _tgt.rForeZ = wave * 0.48;
    // Mão esquerda na cintura
    _tgt.lArmZ = -0.52;
    _tgt.lForeZ = 0.85;
    _tgt.lForeX = -0.45;
    _tgt.rThighX = -0.08;
    _tgt.rCalfX = 0.14;
  } else if (danceId === 'anim_groove_urbano') {
    const beat = timeSec * 7.2;
    const bounce = Math.abs(Math.sin(beat));
    const sway = Math.sin(beat * 0.5);
    _tgt.bodyY = -0.06 + bounce * 0.07;
    _tgt.pelvisZ = sway * 0.09;
    _tgt.torsoY = sway * 0.22;
    _tgt.torsoX = 0.08 + bounce * 0.07;
    _tgt.headX = 0.12 * Math.sin(beat) + 0.05;
    _tgt.lThighX = -0.24 - bounce * 0.12;
    _tgt.rThighX = -0.24 - bounce * 0.12;
    _tgt.lCalfX = 0.36 + bounce * 0.16;
    _tgt.rCalfX = 0.36 + bounce * 0.16;
    _tgt.lArmX = -0.55 + Math.sin(beat) * 0.28;
    _tgt.rArmX = -0.55 - Math.sin(beat) * 0.28;
    _tgt.lArmZ = -restArmZ - 0.28;
    _tgt.rArmZ = restArmZ + 0.28;
    _tgt.lForeX = -1.05 + Math.cos(beat) * 0.24;
    _tgt.rForeX = -1.05 - Math.cos(beat) * 0.24;
  } else if (danceId === 'anim_samba_latino') {
    const p = timeSec * 8.4;
    const hip8 = Math.sin(p);
    const step = Math.sin(p * 0.5);
    _tgt.bodyY = Math.abs(Math.sin(p)) * 0.045;
    _tgt.pelvisZ = hip8 * 0.16;
    _tgt.pelvisY = Math.cos(p) * 0.22;
    _tgt.torsoZ = -hip8 * 0.08;
    _tgt.torsoY = -Math.cos(p) * 0.16;
    _tgt.headY = Math.cos(p * 0.5) * 0.14;
    _tgt.lThighX = Math.max(0, step) * -0.42;
    _tgt.rThighX = Math.max(0, -step) * -0.42;
    _tgt.lCalfX = Math.max(0, step) * 0.65;
    _tgt.rCalfX = Math.max(0, -step) * 0.65;
    _tgt.lArmZ = -0.82 - Math.sin(p) * 0.28;
    _tgt.rArmZ = 0.82 + Math.sin(p) * 0.28;
    _tgt.lArmX = -0.42;
    _tgt.rArmX = -0.42;
    _tgt.lForeX = -0.95;
    _tgt.rForeX = -0.95;
    _tgt.lForeZ = 0.32;
    _tgt.rForeZ = -0.32;
  } else if (danceId === 'anim_pop_kpop') {
    const p = timeSec * 8.2;
    const bar = Math.floor((timeSec * 1.1) % 4);
    const snap = Math.sin(p);
    _tgt.bodyY = Math.abs(Math.cos(p)) * 0.055;
    _tgt.pelvisZ = snap * 0.11;
    _tgt.torsoY = Math.sin(p * 0.5) * 0.2;
    _tgt.headZ = snap * 0.11;
    _tgt.lThighX = snap > 0 ? -0.25 : 0.06;
    _tgt.rThighX = snap < 0 ? -0.25 : 0.06;
    _tgt.lCalfX = snap > 0 ? 0.42 : 0.05;
    _tgt.rCalfX = snap < 0 ? 0.42 : 0.05;
    if (bar === 0 || bar === 2) {
      // Pose sincronizada em V / Idol
      _tgt.lArmZ = -2.1 + snap * 0.22;
      _tgt.rArmZ = 2.1 - snap * 0.22;
      _tgt.lArmX = -0.22;
      _tgt.rArmX = -0.22;
      _tgt.lForeX = -0.45;
      _tgt.rForeX = -0.45;
    } else {
      // Mãos cruzadas e apontar rítmico
      _tgt.lArmX = -0.85;
      _tgt.rArmX = -0.85;
      _tgt.lArmZ = 0.25;
      _tgt.rArmZ = -0.25;
      _tgt.lForeX = -1.0 + snap * 0.35;
      _tgt.rForeX = -1.0 - snap * 0.35;
    }
  } else if (danceId === 'anim_disco_fever') {
    const p = timeSec * 6.8;
    const dir = Math.sin(p * 0.5) >= 0 ? 1 : -1;
    const thrust = Math.abs(Math.sin(p));
    _tgt.bodyY = thrust * 0.065;
    _tgt.pelvisZ = dir * 0.13 * thrust;
    _tgt.torsoZ = -dir * 0.12;
    _tgt.torsoY = dir * 0.24;
    _tgt.headY = -dir * 0.18;
    if (dir > 0) {
      _tgt.rArmZ = 2.45 + thrust * 0.22;
      _tgt.rArmX = -0.35;
      _tgt.rForeX = -0.15;
      _tgt.lArmZ = -0.52;
      _tgt.lForeZ = 0.85;
      _tgt.lForeX = -0.45;
    } else {
      _tgt.lArmZ = -2.45 - thrust * 0.22;
      _tgt.lArmX = -0.35;
      _tgt.lForeX = -0.15;
      _tgt.rArmZ = 0.52;
      _tgt.rForeZ = -0.85;
      _tgt.rForeX = -0.45;
    }
    _tgt.lThighX = dir > 0 ? -0.26 * thrust : 0.08;
    _tgt.rThighX = dir < 0 ? -0.26 * thrust : 0.08;
    _tgt.lCalfX = dir > 0 ? 0.34 * thrust : 0;
    _tgt.rCalfX = dir < 0 ? 0.34 * thrust : 0;
  } else if (danceId === 'anim_moonwalk_retro') {
    const p = timeSec * 5.8;
    const glide = Math.sin(p);
    _tgt.bodyY = Math.abs(Math.cos(p)) * 0.03;
    _tgt.torsoX = 0.12;
    _tgt.torsoY = Math.sin(p * 0.5) * 0.14;
    _tgt.headX = -0.08;
    _tgt.headY = Math.sin(p * 0.5) * 0.22;
    // Passo deslizante alternado
    _tgt.lThighX = glide * 0.42;
    _tgt.rThighX = -glide * 0.42;
    _tgt.lCalfX = Math.max(0, -glide * 0.65);
    _tgt.rCalfX = Math.max(0, glide * 0.65);
    // Um braço segurando chapéu imaginário, outro balançando
    _tgt.rArmX = -1.05;
    _tgt.rArmZ = 0.35;
    _tgt.rForeX = -1.25;
    _tgt.lArmX = -glide * 0.52;
    _tgt.lArmZ = -restArmZ - 0.15;
    _tgt.lForeX = -0.38;
  } else if (danceId === 'anim_breakdance_power') {
    const cycle = (timeSec * 0.65) % 2;
    if (cycle < 1.25) {
      // Top-rock rápido
      const p = timeSec * 10.2;
      const step = Math.sin(p);
      _tgt.bodyY = -0.04 + Math.abs(Math.cos(p)) * 0.06;
      _tgt.torsoY = step * 0.28;
      _tgt.pelvisY = -step * 0.18;
      _tgt.lThighX = step > 0 ? -0.58 : 0.12;
      _tgt.rThighX = step < 0 ? -0.58 : 0.12;
      _tgt.lCalfX = step > 0 ? 0.72 : 0.14;
      _tgt.rCalfX = step < 0 ? 0.72 : 0.14;
      _tgt.lArmZ = -1.25 + step * 0.4;
      _tgt.rArmZ = 1.25 + step * 0.4;
      _tgt.lForeX = -0.6;
      _tgt.rForeX = -0.6;
    } else {
      // Freeze baixo poderoso!
      _tgt.bodyY = -0.32;
      _tgt.torsoX = 0.25;
      _tgt.torsoZ = 0.24;
      _tgt.torsoY = 0.42;
      _tgt.headY = -0.35;
      _tgt.lThighX = -0.95;
      _tgt.lCalfX = 1.15;
      _tgt.rThighX = -0.25;
      _tgt.rThighZ = 0.48;
      _tgt.rCalfX = 0.18;
      _tgt.lArmZ = -1.65;
      _tgt.lArmX = -0.35;
      _tgt.rArmZ = 1.55;
      _tgt.rArmX = -0.75;
      _tgt.rForeX = -1.1;
    }
  } else if (danceId === 'anim_passarela_diamante') {
    const spin = (timeSec * 1.45) % (Math.PI * 2);
    const poseBeat = Math.sin(timeSec * 3.0);
    _tgt.pelvisY = spin;
    _tgt.pelvisZ = 0.07 * Math.sin(timeSec * 2.0);
    _tgt.torsoZ = -0.05 * Math.sin(timeSec * 2.0);
    _tgt.bodyY = Math.abs(Math.sin(timeSec * 3.0)) * 0.028;
    _tgt.lArmZ = -0.56;
    _tgt.lForeZ = 0.92;
    _tgt.lForeX = -0.45;
    _tgt.rArmZ = 0.45 + poseBeat * 0.35;
    _tgt.rArmX = -0.35;
    _tgt.rForeX = -0.65;
    _tgt.rThighX = -0.18 * Math.max(0, poseBeat);
    _tgt.rCalfX = 0.28 * Math.max(0, poseBeat);
  } else if (danceId === 'anim_vogue_imperial') {
    const bar = Math.floor((timeSec * 1.6) % 4);
    _tgt.pelvisZ = bar % 2 === 0 ? 0.09 : -0.09;
    _tgt.torsoZ = bar % 2 === 0 ? -0.08 : 0.08;
    _tgt.torsoY = bar === 1 ? 0.28 : bar === 3 ? -0.28 : 0;
    _tgt.headY = -_tgt.torsoY * 0.8;
    _tgt.headZ = bar % 2 === 0 ? -0.09 : 0.09;
    if (bar === 0) {
      // Moldura ao redor do rosto
      _tgt.lArmZ = -1.95;
      _tgt.rArmZ = 1.95;
      _tgt.lArmX = -0.55;
      _tgt.rArmX = -0.55;
      _tgt.lForeZ = -1.25;
      _tgt.rForeZ = 1.25;
      _tgt.lForeX = -0.95;
      _tgt.rForeX = -0.95;
    } else if (bar === 1) {
      _tgt.lArmZ = -2.45;
      _tgt.rArmZ = 0.85;
      _tgt.rArmX = -0.85;
      _tgt.rForeX = -1.1;
    } else if (bar === 2) {
      _tgt.lArmZ = -0.55;
      _tgt.lForeZ = 0.9;
      _tgt.rArmZ = 2.25;
      _tgt.rArmX = -0.42;
      _tgt.rForeZ = 0.8;
    } else {
      _tgt.lArmZ = -1.45;
      _tgt.rArmZ = 1.45;
      _tgt.lForeX = -1.1;
      _tgt.rForeX = -1.1;
    }
    _tgt.lThighX = bar === 2 ? -0.32 : -0.06;
    _tgt.rThighX = bar === 1 ? -0.32 : -0.06;
    _tgt.lCalfX = bar === 2 ? 0.45 : 0.08;
    _tgt.rCalfX = bar === 1 ? 0.45 : 0.08;
  } else if (danceId === 'anim_bale_real') {
    const p = timeSec * 2.2;
    _tgt.pelvisY = timeSec * 1.9;
    _tgt.bodyY = 0.06 + Math.sin(p) * 0.03;
    _tgt.torsoX = -0.05;
    _tgt.headZ = 0.06;
    // Port de bras gracioso acima da cabeça abrindo para os lados
    const port = 0.5 + 0.5 * Math.sin(p);
    _tgt.lArmZ = THREE.MathUtils.lerp(-1.35, -2.55, port);
    _tgt.rArmZ = THREE.MathUtils.lerp(1.35, 2.55, port);
    _tgt.lArmX = -0.35;
    _tgt.rArmX = -0.35;
    _tgt.lForeZ = THREE.MathUtils.lerp(0.25, -0.55, port);
    _tgt.rForeZ = THREE.MathUtils.lerp(-0.25, 0.55, port);
    _tgt.lForeX = -0.45;
    _tgt.rForeX = -0.45;
    // Attitude delicada na perna direita
    _tgt.rThighX = 0.25;
    _tgt.rThighZ = 0.18;
    _tgt.rCalfX = 0.72 + Math.sin(p) * 0.18;
  } else if (danceId === 'anim_ascensao_celestial') {
    const floatWave = Math.sin(timeSec * 2.2);
    _tgt.bodyY = 0.26 + floatWave * 0.08;
    _tgt.pelvisY = Math.sin(timeSec * 0.75) * 0.32;
    _tgt.torsoX = -0.14 + floatWave * 0.04;
    _tgt.headX = -0.22;
    _tgt.lArmZ = -1.62 - floatWave * 0.18;
    _tgt.rArmZ = 1.62 + floatWave * 0.18;
    _tgt.lArmX = -0.18;
    _tgt.rArmX = -0.18;
    _tgt.lForeX = -0.25;
    _tgt.rForeX = -0.25;
    _tgt.lThighX = 0.12 + floatWave * 0.06;
    _tgt.rThighX = -0.18;
    _tgt.rCalfX = 0.45;
    _tgt.lCalfX = 0.14;
  } else {
    // anim_ritual_sombrio (Eclipse Nocturne)
    const p = timeSec * 2.6;
    const hover = Math.sin(p);
    _tgt.bodyY = 0.22 + hover * 0.075;
    _tgt.pelvisY = Math.sin(timeSec * 0.9) * 0.26;
    _tgt.torsoX = -0.1 + hover * 0.06;
    _tgt.torsoY = Math.cos(p * 0.5) * 0.18;
    _tgt.headX = -0.12;
    _tgt.headY = -_tgt.torsoY * 0.5;
    // Mão direita ergue o cetro lendário com poder, mão esquerda em gesto arcano
    _tgt.rArmX = -1.05 - hover * 0.15;
    _tgt.rArmZ = 0.52;
    _tgt.rForeX = -0.58;
    _tgt.lArmZ = -1.35 - Math.cos(p) * 0.22;
    _tgt.lArmX = -0.45;
    _tgt.lForeX = -0.62;
    _tgt.lThighX = -0.12;
    _tgt.lCalfX = 0.28;
    _tgt.rThighX = 0.12;
    _tgt.rCalfX = 0.18;
  }
}

/**
 * Atualiza articulações do esqueleto 3D + poses dinâmicas paradas + corrida/pulo + 12 danças
 * com interpolação amortecida (zero alocações por frame).
 */
export function updateAvatarPose(rig: Avatar3DRig, pose: Avatar3DPose, timeSec: number): void {
  const breathe = Math.sin(timeSec * 2.1) * 0.011;
  const isMale = rig.metrics.gender === 'masculino';
  const isNeutral = rig.metrics.gender === 'neutro';

  // Ângulo A-frame característico do modelo feminino 2D vs braços mais paralelos no masculino
  const restArmZ = isMale ? 0.095 : isNeutral ? 0.165 : 0.245;

  resetScratchTargets(restArmZ, isMale);

  if (pose === 'walk') {
    const phase = timeSec * 6.8;
    const swing = Math.sin(phase) * 0.46;
    _tgt.bodyY = Math.abs(Math.cos(phase)) * 0.032;
    _tgt.lThighX = swing;
    _tgt.rThighX = -swing;
    _tgt.lCalfX = Math.max(0, -swing * 0.76);
    _tgt.rCalfX = Math.max(0, swing * 0.76);
    _tgt.lArmX = -swing * 0.62;
    _tgt.rArmX = swing * 0.62;
    _tgt.lForeX = -0.18 - Math.max(0, swing) * 0.24;
    _tgt.rForeX = -0.18 - Math.max(0, -swing) * 0.24;
    _tgt.torsoY = Math.sin(phase) * 0.075;
    _tgt.pelvisZ = Math.cos(phase) * 0.025;
  } else if (pose === 'run') {
    const phase = timeSec * 11.4;
    const swing = Math.sin(phase) * 0.82;
    _tgt.bodyY = Math.abs(Math.cos(phase)) * 0.065;
    _tgt.torsoX = 0.22;
    _tgt.headX = -0.14;
    _tgt.torsoY = Math.sin(phase) * 0.14;
    _tgt.pelvisZ = Math.cos(phase) * 0.04;
    _tgt.lThighX = swing - 0.1;
    _tgt.rThighX = -swing - 0.1;
    _tgt.lCalfX = Math.max(0.12, -swing * 1.1 + 0.35);
    _tgt.rCalfX = Math.max(0.12, swing * 1.1 + 0.35);
    _tgt.lArmX = -swing * 0.92;
    _tgt.rArmX = swing * 0.92;
    _tgt.lArmZ = -restArmZ - 0.12;
    _tgt.rArmZ = restArmZ + 0.12;
    _tgt.lForeX = -1.22;
    _tgt.rForeX = -1.22;
  } else if (pose === 'jump') {
    _tgt.torsoX = -0.07;
    _tgt.headX = -0.05;
    _tgt.lThighX = -0.52;
    _tgt.rThighX = -0.34;
    _tgt.lCalfX = 0.96;
    _tgt.rCalfX = 0.72;
    _tgt.lArmZ = -1.28;
    _tgt.rArmZ = 1.28;
    _tgt.lArmX = -0.45;
    _tgt.rArmX = -0.45;
    _tgt.lForeX = -0.55;
    _tgt.rForeX = -0.55;
  } else if (pose === 'sit') {
    _tgt.bodyY = -0.3;
    _tgt.lThighX = -Math.PI * 0.46;
    _tgt.rThighX = -Math.PI * 0.46;
    _tgt.lCalfX = Math.PI * 0.44;
    _tgt.rCalfX = Math.PI * 0.44;
    _tgt.lArmX = -0.34;
    _tgt.rArmX = -0.34;
    _tgt.lForeX = -0.42;
    _tgt.rForeX = -0.42;
    _tgt.torsoX = 0.05 + breathe * 0.5;
    _tgt.headY = Math.sin(timeSec * 0.8 + rig.eyeBlink.blinkPhaseOffset) * 0.1;
  } else if (pose === 'runway') {
    _tgt.pelvisZ = 0.05;
    _tgt.torsoZ = -0.035;
    _tgt.lThighZ = 0.04;
    _tgt.rThighX = -0.15;
    _tgt.rCalfX = 0.22;
    _tgt.lArmZ = -(restArmZ + 0.08);
    _tgt.lForeZ = 0.42;
    _tgt.rArmZ = restArmZ + 0.06 + breathe;
    _tgt.headY = Math.sin(timeSec * 0.9) * 0.08;
  } else if (pose === 'idle') {
    applyDynamicIdleTargets(
      timeSec,
      rig.eyeBlink.blinkPhaseOffset,
      restArmZ,
      isMale,
      breathe,
    );
  } else {
    applyDanceTargets(pose, timeSec, restArmZ);
  }

  const st = getOrCreateRigAnimState(rig);
  const rawDt = timeSec - st.lastTimeSec;
  const shouldSnap = !st.initialized || rawDt <= 0 || rawDt > 0.25;
  const dt = shouldSnap ? 0.016 : Math.min(rawDt, 0.08);
  st.lastTimeSec = timeSec;

  if (shouldSnap) {
    st.initialized = true;
    st.bodyY = _tgt.bodyY;
    st.pelvisX = _tgt.pelvisX;
    st.pelvisY = _tgt.pelvisY;
    st.pelvisZ = _tgt.pelvisZ;
    st.torsoX = _tgt.torsoX;
    st.torsoY = _tgt.torsoY;
    st.torsoZ = _tgt.torsoZ;
    st.headX = _tgt.headX;
    st.headY = _tgt.headY;
    st.headZ = _tgt.headZ;
    st.lThighX = _tgt.lThighX;
    st.lThighZ = _tgt.lThighZ;
    st.rThighX = _tgt.rThighX;
    st.rThighZ = _tgt.rThighZ;
    st.lCalfX = _tgt.lCalfX;
    st.rCalfX = _tgt.rCalfX;
    st.lArmX = _tgt.lArmX;
    st.lArmY = _tgt.lArmY;
    st.lArmZ = _tgt.lArmZ;
    st.rArmX = _tgt.rArmX;
    st.rArmY = _tgt.rArmY;
    st.rArmZ = _tgt.rArmZ;
    st.lForeX = _tgt.lForeX;
    st.lForeZ = _tgt.lForeZ;
    st.rForeX = _tgt.rForeX;
    st.rForeZ = _tgt.rForeZ;
  } else {
    const lambda = pose === 'jump' || pose === 'run' ? 16 : 10.5;
    st.bodyY = THREE.MathUtils.damp(st.bodyY, _tgt.bodyY, lambda, dt);
    st.pelvisX = THREE.MathUtils.damp(st.pelvisX, _tgt.pelvisX, lambda, dt);
    st.pelvisY = THREE.MathUtils.damp(st.pelvisY, _tgt.pelvisY, lambda, dt);
    st.pelvisZ = THREE.MathUtils.damp(st.pelvisZ, _tgt.pelvisZ, lambda, dt);
    st.torsoX = THREE.MathUtils.damp(st.torsoX, _tgt.torsoX, lambda, dt);
    st.torsoY = THREE.MathUtils.damp(st.torsoY, _tgt.torsoY, lambda, dt);
    st.torsoZ = THREE.MathUtils.damp(st.torsoZ, _tgt.torsoZ, lambda, dt);
    st.headX = THREE.MathUtils.damp(st.headX, _tgt.headX, lambda, dt);
    st.headY = THREE.MathUtils.damp(st.headY, _tgt.headY, lambda, dt);
    st.headZ = THREE.MathUtils.damp(st.headZ, _tgt.headZ, lambda, dt);
    st.lThighX = THREE.MathUtils.damp(st.lThighX, _tgt.lThighX, lambda, dt);
    st.lThighZ = THREE.MathUtils.damp(st.lThighZ, _tgt.lThighZ, lambda, dt);
    st.rThighX = THREE.MathUtils.damp(st.rThighX, _tgt.rThighX, lambda, dt);
    st.rThighZ = THREE.MathUtils.damp(st.rThighZ, _tgt.rThighZ, lambda, dt);
    st.lCalfX = THREE.MathUtils.damp(st.lCalfX, _tgt.lCalfX, lambda, dt);
    st.rCalfX = THREE.MathUtils.damp(st.rCalfX, _tgt.rCalfX, lambda, dt);
    st.lArmX = THREE.MathUtils.damp(st.lArmX, _tgt.lArmX, lambda, dt);
    st.lArmY = THREE.MathUtils.damp(st.lArmY, _tgt.lArmY, lambda, dt);
    st.lArmZ = THREE.MathUtils.damp(st.lArmZ, _tgt.lArmZ, lambda, dt);
    st.rArmX = THREE.MathUtils.damp(st.rArmX, _tgt.rArmX, lambda, dt);
    st.rArmY = THREE.MathUtils.damp(st.rArmY, _tgt.rArmY, lambda, dt);
    st.rArmZ = THREE.MathUtils.damp(st.rArmZ, _tgt.rArmZ, lambda, dt);
    st.lForeX = THREE.MathUtils.damp(st.lForeX, _tgt.lForeX, lambda, dt);
    st.lForeZ = THREE.MathUtils.damp(st.lForeZ, _tgt.lForeZ, lambda, dt);
    st.rForeX = THREE.MathUtils.damp(st.rForeX, _tgt.rForeX, lambda, dt);
    st.rForeZ = THREE.MathUtils.damp(st.rForeZ, _tgt.rForeZ, lambda, dt);
  }

  rig.bodyPivot.position.set(0, st.bodyY, 0);
  rig.pelvis.rotation.set(st.pelvisX, st.pelvisY, st.pelvisZ);
  rig.torso.rotation.set(st.torsoX, st.torsoY, st.torsoZ);
  rig.head.rotation.set(st.headX, st.headY, st.headZ);
  rig.leftThigh.rotation.set(st.lThighX, 0, st.lThighZ);
  rig.rightThigh.rotation.set(st.rThighX, 0, st.rThighZ);
  rig.leftCalf.rotation.set(st.lCalfX, 0, 0);
  rig.rightCalf.rotation.set(st.rCalfX, 0, 0);
  rig.leftUpperArm.rotation.set(st.lArmX, st.lArmY, st.lArmZ);
  rig.rightUpperArm.rotation.set(st.rArmX, st.rArmY, st.rArmZ);
  rig.leftForearm.rotation.set(st.lForeX, 0, st.lForeZ);
  rig.rightForearm.rotation.set(st.rForeX, 0, st.rForeZ);

  // Animação contínua de piscar os olhos (pálpebras + compressão ocular natural)
  const blink = computeEyeBlinkFactor(timeSec, rig.eyeBlink.blinkPhaseOffset);
  const lidRotX = THREE.MathUtils.lerp(-0.62, 0.36, blink);
  const eyeScaleY = THREE.MathUtils.lerp(1.0, 0.24, blink);

  rig.eyeBlink.leftLidPivot.rotation.x = lidRotX;
  rig.eyeBlink.rightLidPivot.rotation.x = lidRotX;
  rig.eyeBlink.leftEyeInner.scale.y = eyeScaleY;
  rig.eyeBlink.rightEyeInner.scale.y = eyeScaleY;
}
