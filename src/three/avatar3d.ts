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
      hipW: 0.132,
      hipX: 0.075,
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
      hipW: 0.136,
      hipX: 0.075,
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
    hipX: 0.075,
    torsoH: 0.382,
    thighLen: 0.348,
    calfLen: 0.308,
    upperArmLen: 0.184,
    forearmLen: 0.174,
    headRadius: 0.093,
    headHalfH: 0.130,
  };
}

// ---------------------------------------------------------------------------
// Funções utilitárias de suavização orgânica & costura perfeita de normais
// ---------------------------------------------------------------------------

function smooth01(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function gaussian2D(dx: number, dy: number, sx: number, sy: number): number {
  const a = dx / Math.max(1e-5, sx);
  const b = dy / Math.max(1e-5, sy);
  return Math.exp(-(a * a + b * b));
}

function catmullRomValue(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/** Garante que as bordas fechadas em theta = 0 / 2PI tenham exatamente a mesma normal */
function weldSeamNormals(geo: THREE.BufferGeometry, rows: number, stride: number): void {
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

// ---------------------------------------------------------------------------
// 1. Cabeça Orgânica de Alta Resolução & Amostrador Unificado de Superfície
// ---------------------------------------------------------------------------

const HEAD_PROFILE_NY = [-1.0, -0.94, -0.78, -0.52, -0.20, 0.12, 0.44, 0.74, 0.93, 1.0];
const HEAD_PROFILE_R_MALE = [0.0, 0.36, 0.67, 0.88, 0.975, 1.0, 0.975, 0.85, 0.56, 0.0];
const HEAD_PROFILE_R_FEM = [0.0, 0.29, 0.57, 0.80, 0.955, 1.0, 0.975, 0.85, 0.56, 0.0];

function sampleHeadProfileRadiusRatio(ny: number, gender: AvatarGender): number {
  const clamped = Math.max(-1, Math.min(1, ny));
  const table = gender === 'masculino' ? HEAD_PROFILE_R_MALE : HEAD_PROFILE_R_FEM;
  const last = HEAD_PROFILE_NY.length - 1;
  for (let i = 0; i < last; i++) {
    const y0 = HEAD_PROFILE_NY[i];
    const y1 = HEAD_PROFILE_NY[i + 1];
    if (clamped >= y0 && clamped <= y1) {
      const t = (clamped - y0) / (y1 - y0);
      const r0 = table[Math.max(0, i - 1)];
      const r1 = table[i];
      const r2 = table[i + 1];
      const r3 = table[Math.min(last, i + 2)];
      return Math.max(0, catmullRomValue(r0, r1, r2, r3, t));
    }
  }
  return 0;
}

/**
 * Calcula um ponto exato sobre (ou deslocado externamente da) superfície orgânica do crânio 3D.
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

  // Modulação facial anatômica suave (órbitas oculares, maçãs do rosto, ponte nasal, arco supraciliar e queixo)
  let facialDepthDelta = 0;
  const absPhi = Math.abs(phi);
  if (absPhi < 1.35) {
    // Recesso orbital suave para profundidade real dos olhos e pálpebras
    const eyePhi = 0.45;
    const eyeSocket =
      gaussian2D(absPhi - eyePhi, ny - 0.085, 0.23, 0.145) * (isMale ? 0.0056 : 0.0050);
    // Suave arco da sobrancelha
    const browRidge =
      gaussian2D(absPhi - eyePhi * 0.85, ny - 0.27, 0.34, 0.11) * (isMale ? 0.0030 : 0.0016);
    // Maçã do rosto arredondada logo abaixo da órbita
    const cheekbone =
      gaussian2D(absPhi - 0.54, ny + 0.14, 0.28, 0.18) * (isMale ? 0.0032 : 0.0042);
    // Suave volume do filtro / área da boca para que os lábios abracem a face
    const muzzle = gaussian2D(absPhi, ny + 0.48, 0.38, 0.24) * 0.0038;
    // Queixo delicadamente projetado e arredondado
    const chin = gaussian2D(absPhi, ny + 0.84, 0.32, 0.14) * (isMale ? 0.0042 : 0.0028);

    facialDepthDelta = browRidge + cheekbone + muzzle + chin - eyeSocket;
  }

  const r = Math.max(0, baseRatio * headRadius + radialOffset * horizFactor);
  let x = r * Math.sin(phi);
  const y = ny * headHalfH + Math.max(0, ny) * radialOffset;
  let z = r * Math.cos(phi);

  if (z >= 0) {
    z *= 0.89;
    const frontFaceMask = Math.max(0, Math.cos(Math.min(Math.PI * 0.5, absPhi * 1.05)));
    if (ny < -0.15 && ny > -0.95) {
      z += 0.0045 * frontFaceMask;
    }
    z += facialDepthDelta * (0.4 + 0.6 * frontFaceMask);
  } else {
    z *= 1.03;
  }

  if (ny < -0.18 && ny > -0.82) {
    const jawStrength = smooth01(-0.82, -0.52, ny) * (1 - smooth01(-0.34, -0.18, ny));
    const jawMul = isMale ? 1.045 : isNeutral ? 1.0 : 0.95;
    x *= THREE.MathUtils.lerp(1.0, jawMul, jawStrength);
  }

  return target.set(x, y, z);
}

/**
 * Gera cabeça orgânica indexada de alta resolução com contorno perfeitamente suave,
 * sem quinas de baixa resolução nem costura normal traseira.
 */
export function createSculptedHeadGeometry(
  headRadius: number,
  headHalfH: number,
  gender: AvatarGender
): THREE.BufferGeometry {
  const segV = 42;
  const segPhi = 56;
  const stride = segPhi + 1;
  const rows = segV + 1;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();

  for (let i = 0; i < rows; i++) {
    const v = i / segV;
    // Distribuição cosseno concentra resolução extra perto do queixo e coroa
    const ny = -Math.cos(v * Math.PI);
    for (let j = 0; j <= segPhi; j++) {
      const u = j / segPhi;
      const phi = -Math.PI + u * Math.PI * 2;
      sampleHeadSurfacePoint(ny, phi, headRadius, headHalfH, gender, 0, p);
      positions.push(p.x, p.y, p.z);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < segPhi; j++) {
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
  weldSeamNormals(geo, rows, stride);
  return geo;
}

// ---------------------------------------------------------------------------
// 2. Amostradores Orgânicos de Corpo & Membros (Compartilhados com Clothing3D)
// ---------------------------------------------------------------------------

/**
 * Amostra a superfície do tronco/pescoço contínuo no espaço local de `torso` (Y=0 na cintura inferior -> Y=torsoH+0.095 no submental).
 * theta = 0 aponta para frente (+Z), theta = +PI/2 direita (+X), ±PI costas (-Z).
 */
export function sampleTorsoBodyPoint(
  yTorso: number,
  theta: number,
  m: AvatarRigMetrics,
  radialOffset = 0,
  target = new THREE.Vector3()
): THREE.Vector3 {
  const isMale = m.gender === 'masculino';
  const isNeutral = m.gender === 'neutro';
  const isFemale = m.gender === 'feminino';

  const neckR = isMale ? 0.044 : isNeutral ? 0.036 : 0.030;
  const neckH = isMale ? 0.072 : 0.076;
  const neckStartY = m.torsoH - 0.008;
  const maxHeadOverlapY = neckStartY + neckH + 0.024;

  const y = Math.max(-0.085, Math.min(maxHeadOverlapY, yTorso));
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);

  // Curva S natural da coluna vertebral (lombar suave, escápulas atrás, pescoço alinhado aos côndilos occipitais)
  const nyTorso = y / m.torsoH;
  const spineZ =
    0.0052 * Math.sin(Math.max(-0.2, Math.min(1.05, nyTorso)) * Math.PI * 1.45) +
    0.0022 * smooth01(neckStartY - 0.02, neckStartY + neckH, y);

  let rx = 0.05;
  let rz = 0.04;

  if (y < 0) {
    // Continuidade suave com a pélvis superior (y ∈ [-0.085..0])
    const t = smooth01(-0.085, 0, y);
    const rPelvisMidX = m.hipW * 0.99;
    const rWaistBaseX = m.waistW * (isMale ? 0.97 : 1.0);
    rx = THREE.MathUtils.lerp(rPelvisMidX, rWaistBaseX, t);
    rz = rx * (isMale ? 0.68 : 0.70);
  } else if (y <= m.torsoH * 0.87) {
    // Cintura -> Caixa Torácica -> Ombros (interpolação Catmull-Rom anatômica)
    const u = y / (m.torsoH * 0.87);
    const knots = isMale
      ? [m.waistW * 0.97, m.waistW * 0.985, m.chestW * 0.98, m.shoulderHalfW * 0.90]
      : isNeutral
        ? [m.waistW * 1.0, m.waistW * 0.94, m.chestW * 0.99, m.shoulderHalfW * 0.87]
        : [m.waistW * 1.01, m.waistW * 0.90, m.chestW * 1.0, m.shoulderHalfW * 0.86];

    if (u <= 0.333) {
      rx = catmullRomValue(knots[0], knots[0], knots[1], knots[2], u * 3);
    } else if (u <= 0.666) {
      rx = catmullRomValue(knots[0], knots[1], knots[2], knots[3], (u - 0.333) * 3);
    } else {
      rx = catmullRomValue(knots[1], knots[2], knots[3], knots[3], (u - 0.666) * 3);
    }
    const baseZRatio = isMale ? 0.66 : isNeutral ? 0.67 : 0.69;
    rz = rx * THREE.MathUtils.lerp(baseZRatio, isMale ? 0.62 : 0.64, smooth01(0.45, 1.0, u));
  } else if (y <= neckStartY + 0.018) {
    // Trapézio & transição contínua para a base do pescoço (zero degrau de ombro)
    const t = smooth01(m.torsoH * 0.87, neckStartY + 0.018, y);
    const shX = m.shoulderHalfW * (isMale ? 0.90 : 0.86);
    const shZ = shX * (isMale ? 0.62 : 0.64);
    const neckBaseX = neckR * 1.22;
    const neckBaseZ = neckR * 1.08;
    rx = THREE.MathUtils.lerp(shX, neckBaseX, Math.pow(t, 0.72));
    rz = THREE.MathUtils.lerp(shZ, neckBaseZ, Math.pow(t, 0.78));
  } else {
    // Coluna cervical afilando suavemente e abrindo levemente sob a base mandibular/occipital para inserção contínua
    const t = smooth01(neckStartY + 0.018, maxHeadOverlapY, y);
    const profile =
      t < 0.62
        ? THREE.MathUtils.lerp(1.22, 0.96, smooth01(0, 0.62, t))
        : THREE.MathUtils.lerp(0.96, 1.08, smooth01(0.62, 1.0, t));
    rx = neckR * profile;
    rz = neckR * profile * 0.95;
  }

  // Escultura anatômica sobre o raio frontal/dorsal (peitoral/busto, dorso, clavícula)
  let contourBoost = 0;
  if (y > 0 && y < m.torsoH * 0.96) {
    if (cosT > 0) {
      // Peitoral masculino ou contorno de busto feminino/neutro
      const absAngle = Math.abs(theta);
      if (isMale) {
        const pecLobe = gaussian2D(absAngle - 0.56, nyTorso - 0.67, 0.44, 0.16);
        const sternumGroove = gaussian2D(absAngle, nyTorso - 0.66, 0.14, 0.14) * 0.003;
        contourBoost += pecLobe * 0.011 - sternumGroove;
      } else {
        const bustAmp = isFemale ? 0.018 : 0.007;
        const bustLobe = gaussian2D(absAngle - 0.52, nyTorso - 0.59, 0.36, 0.13);
        contourBoost += bustLobe * bustAmp;
      }
      // Clavícula sutil
      const clavRidge = gaussian2D(absAngle - 0.55, nyTorso - 0.89, 0.52, 0.048);
      contourBoost += clavRidge * 0.0032;
    } else {
      // Sulco lombar suave e arredondamento escapular nas costas
      const backAngle = Math.abs(Math.abs(theta) - Math.PI);
      const spineFurrow = gaussian2D(backAngle, nyTorso - 0.48, 0.18, 0.36) * 0.0042;
      const scapulae = gaussian2D(backAngle - 0.52, nyTorso - 0.72, 0.34, 0.16) * 0.0045;
      contourBoost += scapulae - spineFurrow;
    }
  }

  // Volume glúteo e abdominal suave se y < 0.02
  if (y < 0.02 && cosT < 0) {
    const backAngle = Math.abs(Math.abs(theta) - Math.PI);
    const glute = gaussian2D(backAngle - 0.44, (y + 0.075) / 0.095, 0.42, 0.55);
    contourBoost += glute * (isFemale ? 0.016 : isNeutral ? 0.011 : 0.008);
  }

  const finalRx = Math.max(0.01, rx + radialOffset);
  const finalRz = Math.max(0.01, rz + radialOffset + contourBoost);

  // Leve achatamento fisiológico do tronco (super-elipse sutil para caixa torácica natural)
  const sqRatio = y > neckStartY + 0.01 ? 1.0 : 0.96;
  const x = sinT * finalRx * (1 + (1 - sqRatio) * cosT * cosT);
  const z = cosT * finalRz + spineZ;

  return target.set(x, y, z);
}

/**
 * Amostra a pélvis/quadril contínuo no espaço local de `pelvis` (y ∈ [-0.028 .. +0.105]).
 */
export function samplePelvisBodyPoint(
  yPelvis: number,
  theta: number,
  m: AvatarRigMetrics,
  radialOffset = 0,
  target = new THREE.Vector3()
): THREE.Vector3 {
  const yTorso = yPelvis - 0.085;
  sampleTorsoBodyPoint(yTorso, theta, m, radialOffset, target);
  target.y = yPelvis;
  // Encaixe pélvico arredondado em sela anatômica (sem ponta cônica entre as pernas)
  if (yPelvis < 0.010) {
    const t = smooth01(-0.032, 0.010, yPelvis);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const pinchX = THREE.MathUtils.lerp(0.84, 1.0, t);
    const pinchZ = THREE.MathUtils.lerp(0.76, 1.0, t);
    const saddleIndent = (1 - Math.abs(sinT)) * (1 - t) * 0.012;
    target.x *= pinchX;
    target.z = target.z * pinchZ - Math.sign(cosT || 1) * saddleIndent * 0.35;
  }
  return target;
}

/**
 * Amostra a secção anatômica do braço contínuo no espaço local de `upperArm` (y ∈ [0.025 .. -(upperArmLen + forearmLen)]).
 */
export function sampleArmBodyPoint(
  side: -1 | 1,
  yFromShoulder: number,
  theta: number,
  m: AvatarRigMetrics,
  radialOffset = 0,
  target = new THREE.Vector3()
): THREE.Vector3 {
  const isMale = m.gender === 'masculino';
  const isNeutral = m.gender === 'neutro';
  const armR = isMale ? 0.0365 : isNeutral ? 0.0305 : 0.0255;

  const totalArmLen = m.upperArmLen + m.forearmLen;
  const u = Math.max(0, Math.min(1, -yFromShoulder / totalArmLen));
  const uElbow = m.upperArmLen / totalArmLen;

  let rx = armR;
  let rz = armR;

  if (yFromShoulder > 0) {
    // Calota anatômica do deltoide deslizando suavemente para dentro do trapézio/ombro
    const domeT = Math.min(1, yFromShoulder / (armR * 1.02));
    const domeR = Math.sqrt(Math.max(0.04, 1 - domeT * domeT)) * 1.05;
    rx = armR * domeR;
    rz = armR * domeR * 0.96;
  } else if (u <= uElbow) {
    // Braço superior: deltoide cheio -> bíceps/tríceps -> cotovelo anatômico
    const t = u / uElbow;
    const deltoid = 1.06 * Math.exp(-Math.pow(t / 0.24, 2)) * 0.12;
    const bicep = Math.sin(t * Math.PI) * (isMale ? 0.06 : 0.025);
    const taper = THREE.MathUtils.lerp(1.04, 0.82, Math.pow(t, 1.05));
    const factor = taper + deltoid + bicep;
    rx = armR * factor * 0.96;
    rz = armR * factor * 1.02;
  } else {
    // Antebraço: volume do braquiorradial -> punho oval alinhado perfeitamente à base da palma
    const t = (u - uElbow) / Math.max(1e-4, 1 - uElbow);
    const muscle = Math.sin(Math.pow(t, 0.65) * Math.PI) * (isMale ? 0.09 : 0.05);
    const taper = THREE.MathUtils.lerp(0.82, 0.61, Math.pow(t, 0.92));
    rx = armR * (taper + muscle);
    rz = armR * (taper * 0.80 + muscle * 0.86);
  }

  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);

  // Encaixe medial da calota deltoide sobre o trapézio para eliminar ressaltos quando o braço gira
  const medialTuck = yFromShoulder > -0.008
    ? -side * smooth01(-0.008, armR * 0.96, yFromShoulder) * armR * 0.62
    : 0;

  return target.set(
    sinT * Math.max(0.006, rx + radialOffset) + medialTuck,
    yFromShoulder,
    cosT * Math.max(0.006, rz + radialOffset)
  );
}

/**
 * Amostra a secção anatômica da perna contínua no espaço local de `thigh` (y ∈ [0.032 .. -(thighLen + calfLen)]).
 */
export function sampleLegBodyPoint(
  side: -1 | 1,
  yFromHip: number,
  theta: number,
  m: AvatarRigMetrics,
  radialOffset = 0,
  target = new THREE.Vector3()
): THREE.Vector3 {
  const isMale = m.gender === 'masculino';
  const isNeutral = m.gender === 'neutro';
  const thighTopR = isMale ? 0.0565 : isNeutral ? 0.0585 : 0.0605;
  const totalLegLen = m.thighLen + m.calfLen;
  const u = Math.max(0, Math.min(1, -yFromHip / totalLegLen));
  const uKnee = m.thighLen / totalLegLen;

  let rx = thighTopR;
  let rz = thighTopR;
  let xCenterOffset = 0;
  let zCenterOffset = 0;

  if (yFromHip > 0) {
    // Encaixe orgânico do quadril fechando suavemente dentro da pélvis
    const t = smooth01(0, 0.036, yFromHip);
    const scale = Math.sqrt(Math.max(0.08, 1 - t * t * 0.78));
    rx = thighTopR * scale;
    rz = thighTopR * scale * 0.96;
    xCenterOffset = -side * 0.011 * t;
  } else if (u <= uKnee) {
    const t = u / uKnee;
    // Coxa anatômica: volume superior cheio + quadríceps à frente + afunilamento suave no joelho
    const base = catmullRomValue(
      thighTopR * 1.0,
      thighTopR * 0.98,
      thighTopR * 0.81,
      thighTopR * 0.70,
      t
    );
    const quadBoost = Math.sin(t * Math.PI) * 0.0035 * Math.max(0, Math.cos(theta));
    rx = base * 0.98;
    rz = base * 1.02 + quadBoost;
    zCenterOffset = Math.sin(t * Math.PI) * 0.003;
  } else {
    const t = (u - uKnee) / Math.max(1e-4, 1 - uKnee);
    // Joelho -> Panturrilha muscular atrás -> Tornozelo esbelto
    const base = catmullRomValue(
      thighTopR * 0.70,
      thighTopR * 0.75,
      thighTopR * 0.57,
      thighTopR * 0.44,
      t
    );
    // Saliência anatômica da panturrilha atrás (-Z) em t ≈ 0.33
    const calfBelly = gaussian2D(t - 0.33, 0, 0.22, 1) * (isMale ? 0.009 : 0.0075);
    const backBias = Math.max(0, -Math.cos(theta)) * calfBelly;
    rx = base * 0.94;
    rz = base * 1.02 + backBias;
    zCenterOffset = -calfBelly * 0.42;
  }

  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);

  return target.set(
    sinT * Math.max(0.008, rx + radialOffset) + xCenterOffset,
    yFromHip,
    cosT * Math.max(0.008, rz + radialOffset) + zCenterOffset
  );
}

// ---------------------------------------------------------------------------
// 3. Orelhas, Nariz, Lábios Curvos, Mãos com 5 Dedos & Pés Anatômicos Esculpidos
// ---------------------------------------------------------------------------

/** Orelha anatômica esculpida com hélice e concha suave integrada à lateral do crânio */
function createSculptedEarGeometry(headRadius: number, side: -1 | 1): THREE.BufferGeometry {
  const segU = 20; // ao longo da hélice C
  const segV = 12; // contorno do lóbulo à concha
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const stride = segV + 1;

  const h = headRadius * 0.34;
  const w = headRadius * 0.14;
  const depth = headRadius * 0.085;

  for (let i = 0; i <= segU; i++) {
    const u = i / segU;
    // Arco da base do lóbulo (u=0) -> topo da hélice (u=0.65) -> raiz anterior (u=1)
    const ang = THREE.MathUtils.lerp(-Math.PI * 0.62, Math.PI * 0.72, u);
    const helixY = Math.sin(ang) * h * (u < 0.35 ? 0.92 : 1.0);
    const helixZ = -Math.cos(ang) * w * (0.85 + 0.22 * Math.sin(u * Math.PI));

    for (let j = 0; j <= segV; j++) {
      const v = j / segV;
      // v=0: borda interna encaixada na cabeça; v=0.5: hélice externa; v=1.0: volta pela concha interna
      const profileAng = v * Math.PI * 2;
      const tubeR = depth * 0.46 * (0.65 + 0.35 * Math.sin(u * Math.PI));
      const lateralOut = side * (0.45 + 0.55 * Math.sin(profileAng * 0.5)) * depth * 0.85;
      const radialIn = Math.cos(profileAng) * tubeR * 0.65;

      const x = lateralOut - side * 0.004;
      const y = helixY + Math.sin(ang) * radialIn;
      const z = helixZ - Math.cos(ang) * radialIn;

      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < segV; j++) {
      const v00 = i * stride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = v10 + 1;
      if (side === 1) {
        indices.push(v00, v01, v11);
        indices.push(v00, v11, v10);
      } else {
        indices.push(v00, v11, v01);
        indices.push(v00, v10, v11);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  weldSeamNormals(geo, segU + 1, stride);
  return geo;
}

/** Nariz esculpido contínuo (dorso suave, ponta arredondada e asas nasais integradas à pele) */
function createSculptedNoseMesh(
  style: AvatarFaceCustomization['noseStyle'],
  skinMat: THREE.Material,
  skinShadowMat: THREE.Material,
  headHalfH: number
): THREE.Group {
  const grp = new THREE.Group();
  const rows = 16;
  const cols = 16;
  const stride = cols + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const lengthY = headHalfH * 0.27;
  const bridgeW = style === 'delicado' ? 0.0044 : style === 'arredondado' ? 0.0062 : 0.0052;
  const tipW = style === 'delicado' ? 0.0072 : style === 'arredondado' ? 0.0102 : 0.0084;
  const tipProj = style === 'reto' ? 0.0142 : style === 'arredondado' ? 0.0148 : 0.0128;

  for (let i = 0; i <= rows; i++) {
    const v = i / rows; // 0 = raiz entre olhos, 0.76 = ponta, 1 = base/columela afundando no filtro
    const y = THREE.MathUtils.lerp(lengthY * 0.56, -lengthY * 0.46, v);

    let proj = 0;
    if (v <= 0.76) {
      const t = v / 0.76;
      proj = THREE.MathUtils.lerp(0.0035, tipProj, Math.pow(t, style === 'reto' ? 0.86 : 1.05));
    } else {
      const t = (v - 0.76) / 0.24;
      proj = THREE.MathUtils.lerp(tipProj, 0.001, smooth01(0, 1, t));
    }

    const wingFlare = gaussian2D(v - 0.78, 0, 0.14, 1) * tipW;
    const widthX =
      THREE.MathUtils.lerp(bridgeW, tipW * 0.76, smooth01(0, 0.76, v)) *
        (1 - 0.55 * smooth01(0.84, 1.0, v)) +
      wingFlare * 0.42;

    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      // u ∈ [0..1] varre da bochecha esquerda (-PI/2) pela crista frontal (0) até bochecha direita (+PI/2)
      const angle = (u - 0.5) * Math.PI;
      const x = Math.sin(angle) * widthX;
      // Bordas laterais (|angle| -> PI/2) mergulham suavemente na pele facial (-0.0035) para eliminar emendas
      const edgeTuck = Math.pow(Math.abs(Math.sin(angle)), 1.55) * 0.0036;
      const z = Math.cos(angle) * proj - edgeTuck;

      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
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

  const noseMesh = new THREE.Mesh(geo, skinMat);
  noseMesh.castShadow = true;
  grp.add(noseMesh);

  // Sombreamento anatômico sutil das narinas sob a ponta do nariz
  for (const side of [-1, 1]) {
    const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.0021, 8, 6), skinShadowMat);
    nostril.scale.set(1.25, 0.55, 0.85);
    nostril.position.set(side * tipW * 0.46, -lengthY * 0.34, tipProj * 0.38);
    grp.add(nostril);
  }

  return grp;
}

/**
 * Lábios 3D curvos e integrados à anatomia facial inferior (com arco do cupido e comissuras suaves).
 */
function createLipsMesh(
  isMale: boolean,
  isNeutral: boolean,
  lipMat: THREE.Material,
  creaseMat: THREE.Material,
  headHalfH: number,
  headRadius: number
): THREE.Group {
  const grp = new THREE.Group();
  const halfW = isMale ? 0.0235 : 0.0225;
  const cols = 28;
  const rows = 14;
  const stride = rows + 1;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let j = 0; j <= cols; j++) {
    const u = j / cols;
    const xNorm = u * 2 - 1; // -1..+1
    const absX = Math.abs(xNorm);
    const x = xNorm * halfW;

    // A curvatura envolve o rosto acompanhando a face em direção aos cantos (-Z)
    const cornerBackZ = -(x * x) / (headRadius * 1.35);
    // Cantos da boca afilam suavemente até zerar dentro da pele
    const taper = Math.pow(Math.max(0, 1 - absX * absX), 0.72);

    // Arco do cupido superior & linha média
    const cupidsDip = isMale ? 0.0004 : 0.0017;
    const upperPeak = isMale ? 0.0044 : 0.0062;
    const upperEdgeY =
      (upperPeak * (1 - 0.12 * Math.exp(-Math.pow(xNorm * 3.8, 2))) -
        cupidsDip * Math.exp(-Math.pow(xNorm * 6.5, 2))) *
      taper;

    const lowerDepth = isMale ? 0.0062 : 0.0084;
    const lowerEdgeY = -lowerDepth * Math.pow(taper, 0.85);

    const creaseY = -0.0011 * Math.cos(xNorm * Math.PI * 0.5) * taper;
    const bulgeZ = (isMale ? 0.0045 : 0.0056) * taper;

    for (let i = 0; i <= rows; i++) {
      const v = i / rows; // 0 = borda superior -> 0.45 = linha de encontro -> 1 = borda inferior
      let y: number;
      let zOffset: number;

      if (v <= 0.45) {
        const s = v / 0.45;
        y = THREE.MathUtils.lerp(upperEdgeY, creaseY, s);
        // Perfil arredondado do lábio superior entrando suavemente no sulco da boca
        zOffset = Math.sin(s * Math.PI * 0.92) * bulgeZ * 0.88 - (s > 0.82 ? 0.0012 * taper : 0);
      } else {
        const s = (v - 0.45) / 0.55;
        y = THREE.MathUtils.lerp(creaseY, lowerEdgeY, s);
        // Lábio inferior cheio no centro afundando na base
        zOffset = Math.sin(s * Math.PI * 0.94) * bulgeZ * 1.05 - (s < 0.14 ? 0.0012 * taper : 0);
      }

      // Bordas extremas (v=0 e v=1) mergulham levemente no rosto para transição contínua
      const rimSink = v === 0 || v === rows ? -0.0014 : 0;
      positions.push(x, y, cornerBackZ + zOffset + rimSink);
      uvs.push(u, v);
    }
  }

  for (let j = 0; j < cols; j++) {
    for (let i = 0; i < rows; i++) {
      const v00 = j * stride + i;
      const v01 = v00 + 1;
      const v10 = (j + 1) * stride + i;
      const v11 = v10 + 1;
      indices.push(v00, v01, v11);
      indices.push(v00, v11, v10);
    }
  }

  const lipGeo = new THREE.BufferGeometry();
  lipGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  lipGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  lipGeo.setIndex(indices);
  lipGeo.computeVertexNormals();

  const lipMesh = new THREE.Mesh(lipGeo, lipMat);
  grp.add(lipMesh);

  // Sulco discreto entre lábios seguindo a curvatura facial
  const creasePts: THREE.Vector3[] = [];
  for (let k = -4; k <= 4; k++) {
    const xn = k / 4;
    const cx = xn * halfW * 0.88;
    const cz = -(cx * cx) / (headRadius * 1.35) + 0.0022 * Math.max(0.2, 1 - xn * xn);
    const cy = -0.0011 * (1 - xn * xn);
    creasePts.push(new THREE.Vector3(cx, cy, cz));
  }
  const creaseCurve = new THREE.CatmullRomCurve3(creasePts);
  const creaseMesh = new THREE.Mesh(
    new THREE.TubeGeometry(creaseCurve, 14, 0.00065, 6, false),
    creaseMat
  );
  grp.add(creaseMesh);

  if (!isMale) {
    const sheenMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.0034, 10, 8),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: isNeutral ? 0.28 : 0.42,
      })
    );
    sheenMesh.scale.set(2.0, 0.48, 0.35);
    sheenMesh.position.set(0, -0.0042, 0.0048);
    grp.add(sheenMesh);
  }

  grp.position.set(0, -headHalfH * 0.51, 0);
  return grp;
}

/** Cria uma tira cutânea curva para pálpebras inferiores/superiores abraçando a curvatura do globo ocular */
function createEyelidBandGeometry(
  eyeR: number,
  xScale: number,
  yScale: number,
  zScale: number,
  isUpper: boolean,
  thickness = 0.0026
): THREE.BufferGeometry {
  const segU = 22;
  const segV = 6;
  const stride = segV + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segU; i++) {
    const u = i / segU;
    const phi = THREE.MathUtils.lerp(-Math.PI * 0.48, Math.PI * 0.48, u);
    // Altura e profundidade abraçando o olho amendoado
    const endTaper = Math.sin(u * Math.PI);
    const thetaMin = isUpper ? 0.04 : -0.32 * endTaper - 0.05;
    const thetaMax = isUpper ? 0.42 * endTaper + 0.06 : -0.02;

    for (let j = 0; j <= segV; j++) {
      const v = j / segV;
      const theta = THREE.MathUtils.lerp(thetaMin, thetaMax, v);
      const rBoost = 1.07 + Math.sin(v * Math.PI) * (thickness / Math.max(0.01, eyeR));
      const x = Math.sin(phi) * Math.cos(theta) * eyeR * xScale * rBoost;
      const y = Math.sin(theta) * eyeR * yScale * rBoost;
      const z = Math.cos(phi) * Math.cos(theta) * eyeR * zScale * rBoost;
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < segV; j++) {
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

/** Constrói palma anatômica trapezoidal arredondada + 5 dedos articulados suaves com falanges */
function buildSculptedHandGeometry(
  side: -1 | 1,
  armR: number,
  boneIndex: number
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const handGripCurl = side === 1 ? 0.44 : 0.20; // Mão direita acolhe o cetro com naturalidade

  // 1. Palma anatômica lofted (sobreposta suavemente ao punho em y=+0.005 até a ponte dos metacarpos)
  const palmSegY = 11;
  const palmSegR = 20;
  const palmStride = palmSegR + 1;
  const palmLen = armR * 1.85;
  const pPos: number[] = [];
  const pUv: number[] = [];
  const pIdx: number[] = [];

  for (let i = 0; i <= palmSegY; i++) {
    const v = i / palmSegY; // 0 = junção interna do punho (y=+0.005), 1 = ponte dos nós dos dedos (y=-palmLen)
    const y = THREE.MathUtils.lerp(0.005, -palmLen, v);
    // Largura alinhada ao punho (0.61) crescendo suavemente até os nós dos dedos (0.88)
    const wProfile =
      v < 0.78
        ? THREE.MathUtils.lerp(0.61, 0.88, smooth01(0, 0.78, v))
        : THREE.MathUtils.lerp(0.88, 0.74, smooth01(0.78, 1.0, v));
    const rx = armR * wProfile;
    const rz = armR * THREE.MathUtils.lerp(0.49, 0.40, v);
    const zCurve = Math.sin(v * Math.PI) * 0.0022;

    for (let j = 0; j <= palmSegR; j++) {
      const u = j / palmSegR;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Eminência tenar (músculo da base do polegar no lado medial/palmar)
      const isThumbSide = sinT * -side > 0.15 && cosT > -0.2;
      const thenar = isThumbSide ? gaussian2D(v - 0.36, 0, 0.25, 1) * armR * 0.22 : 0;

      // Palma levemente côncava na frente (+Z) e dorso suavemente convexo atrás (-Z)
      const palmCup = cosT > 0 ? -0.0014 * Math.sin(v * Math.PI) * (1 - sinT * sinT) : 0;

      const x = sinT * (rx + thenar * 0.75) - side * armR * 0.04 * v;
      const z = cosT * (rz + thenar * 0.55) + zCurve + palmCup;
      pPos.push(x, y, z);
      pUv.push(u, v);
    }
  }
  for (let i = 0; i < palmSegY; i++) {
    for (let j = 0; j < palmSegR; j++) {
      const v00 = i * palmStride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * palmStride + j;
      const v11 = v10 + 1;
      pIdx.push(v00, v10, v11);
      pIdx.push(v00, v11, v01);
    }
  }
  const palmGeo = new THREE.BufferGeometry();
  palmGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
  palmGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pUv, 2));
  palmGeo.setIndex(pIdx);
  palmGeo.computeVertexNormals();
  weldSeamNormals(palmGeo, palmSegY + 1, palmStride);
  parts.push(palmGeo);

  // Função interna para loftar um dedo orgânico com 3 falanges, nós sutis e ponta arredondada
  const makeFingerGeo = (
    curvePts: THREE.Vector3[],
    baseR: number,
    tipR: number
  ): THREE.BufferGeometry => {
    const curve = new THREE.CatmullRomCurve3(curvePts);
    const segL = 14;
    const segC = 10;
    const fStride = segC + 1;
    const fPos: number[] = [];
    const fUv: number[] = [];
    const fIdx: number[] = [];
    const tangent = new THREE.Vector3();
    const binormal = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const refVec = new THREE.Vector3(0, 0, 1);

    for (let i = 0; i <= segL; i++) {
      const t = i / segL;
      const pt = curve.getPointAt(t);
      curve.getTangentAt(t, tangent).normalize();

      binormal.crossVectors(refVec, tangent);
      if (binormal.lengthSq() < 1e-5) binormal.set(1, 0, 0).cross(tangent);
      binormal.normalize();
      normal.crossVectors(tangent, binormal).normalize();

      // Volume suave das juntas + afunilamento orgânico até a ponta fechada
      const knuckle1 = gaussian2D(t - 0.34, 0, 0.08, 1) * baseR * 0.09;
      const knuckle2 = gaussian2D(t - 0.68, 0, 0.07, 1) * baseR * 0.07;
      const capTaper = t > 0.86 ? Math.sqrt(Math.max(0.02, 1 - Math.pow((t - 0.86) / 0.14, 2))) : 1;
      const r = (THREE.MathUtils.lerp(baseR, tipR, Math.pow(t, 0.85)) + knuckle1 + knuckle2) * capTaper;

      for (let j = 0; j <= segC; j++) {
        const u = j / segC;
        const ang = u * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        fPos.push(
          pt.x + binormal.x * ca * r + normal.x * sa * r * 0.92,
          pt.y + binormal.y * ca * r + normal.y * sa * r * 0.92,
          pt.z + binormal.z * ca * r + normal.z * sa * r * 0.92
        );
        fUv.push(u, t);
      }
    }

    for (let i = 0; i < segL; i++) {
      for (let j = 0; j < segC; j++) {
        const v00 = i * fStride + j;
        const v01 = v00 + 1;
        const v10 = (i + 1) * fStride + j;
        const v11 = v10 + 1;
        fIdx.push(v00, v01, v11);
        fIdx.push(v00, v11, v10);
      }
    }
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
    fGeo.setAttribute('uv', new THREE.Float32BufferAttribute(fUv, 2));
    fGeo.setIndex(fIdx);
    fGeo.computeVertexNormals();
    weldSeamNormals(fGeo, segL + 1, fStride);
    return fGeo;
  };

  // Polegar oposto naturalmente para dentro (+Z na palma)
  const thumbCurl = side === 1 ? 0.36 : 0.18;
  const thumbPts = [
    new THREE.Vector3(-side * armR * 0.44, -palmLen * 0.28, armR * 0.24),
    new THREE.Vector3(-side * armR * 0.72, -palmLen * 0.56, armR * 0.44 + thumbCurl * 0.012),
    new THREE.Vector3(
      -side * (armR * 0.78 - thumbCurl * 0.018),
      -palmLen * 0.84,
      armR * 0.56 + thumbCurl * 0.028
    ),
    new THREE.Vector3(
      -side * (armR * 0.68 - thumbCurl * 0.026),
      -palmLen * 1.06,
      armR * 0.52 + thumbCurl * 0.036
    ),
  ];
  parts.push(makeFingerGeo(thumbPts, armR * 0.22, armR * 0.145));

  // 4 Dedos (Indicador, Médio, Anelar, Mínimo) com 3 falanges e curvatura orgânica progressiva
  const fingerSpecs = [
    { xNorm: -0.58, len: 0.033, rBase: 0.175, extraCurl: 0.0 },
    { xNorm: -0.19, len: 0.038, rBase: 0.180, extraCurl: 0.05 },
    { xNorm: 0.19, len: 0.035, rBase: 0.168, extraCurl: 0.10 },
    { xNorm: 0.56, len: 0.027, rBase: 0.148, extraCurl: 0.16 },
  ];

  for (const spec of fingerSpecs) {
    const startX = spec.xNorm * armR * 0.92 * -side;
    const startY = -palmLen * 0.90;
    const curl = handGripCurl + spec.extraCurl;
    const splayX = spec.xNorm * 0.003 * -side;

    const p0 = new THREE.Vector3(startX, startY, armR * 0.04);
    const p1 = new THREE.Vector3(
      startX + splayX * 0.4,
      startY - spec.len * 0.38 * Math.cos(curl * 0.35),
      armR * 0.04 + spec.len * 0.38 * Math.sin(curl * 0.35)
    );
    const p2 = new THREE.Vector3(
      startX + splayX * 0.8,
      p1.y - spec.len * 0.34 * Math.cos(curl * 0.85),
      p1.z + spec.len * 0.34 * Math.sin(curl * 0.85)
    );
    const p3 = new THREE.Vector3(
      startX + splayX,
      p2.y - spec.len * 0.28 * Math.cos(curl * 1.32),
      p2.z + spec.len * 0.28 * Math.sin(curl * 1.32)
    );
    parts.push(makeFingerGeo([p0, p1, p2, p3], armR * spec.rBase, armR * spec.rBase * 0.64));
  }

  // Merge dos fragmentos da mão com atribuição uniforme de skinIndex/skinWeight no osso da mão
  return mergeGeometriesWithUniformWeight(parts, boneIndex);
}

/** Constrói pé descalço anatômico contínuo (tornozelo -> calcanhar -> arco -> peito do pé -> 5 dedos integrados) */
function buildSculptedFootGeometry(
  side: -1 | 1,
  thighTopR: number,
  footH: number,
  calfBoneIdx: number,
  footBoneIdx: number
): { geometry: THREE.BufferGeometry; skinIndices: number[]; skinWeights: number[] } {
  const segLen = 18;
  const segC = 20;
  const stride = segC + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];

  // Caminho longitudinal suave: (y=0.015 no tornozelo) -> desce pro calcanhar/sola -> avança até a base dos dedos
  const ankleR = thighTopR * 0.43;

  // Parte 1: Sola/Calcanhar/Peito do pé contínuo (de Z=-0.036 no calcanhar até Z=+0.088 base dos dedos)
  for (let i = 0; i <= segLen; i++) {
    const t = i / segLen; // 0 = calcanhar posterior, 1 = metatarso/base dos dedos
    const z = THREE.MathUtils.lerp(-0.034, 0.086, t);

    // Largura anatômica do pé: calcanhar estreito -> arco médio -> antepé largo
    const rx =
      t < 0.25
        ? THREE.MathUtils.lerp(0.014, ankleR * 1.05, smooth01(0, 0.25, t))
        : t < 0.72
          ? THREE.MathUtils.lerp(ankleR * 1.05, 0.033, smooth01(0.25, 0.72, t))
          : THREE.MathUtils.lerp(0.033, 0.030, smooth01(0.72, 1.0, t));

    // Altura dorsal e contato firme no topo do pedestal (worldY = +0.0045 quando footH = 0.056 e footWorldY = 0.046)
    const soleY = -footH + 0.0145 + gaussian2D(t - 0.42, 0, 0.16, 1) * 0.0038; // arco plantar sutil
    const topY =
      t < 0.34
        ? THREE.MathUtils.lerp(-footH + 0.036, 0.004, smooth01(0, 0.34, t))
        : THREE.MathUtils.lerp(0.004, -footH + 0.0285, smooth01(0.34, 1.0, t));

    const midY = (soleY + topY) * 0.5;
    const halfH = Math.max(0.0055, (topY - soleY) * 0.5);

    for (let j = 0; j <= segC; j++) {
      const u = j / segC;
      const ang = u * Math.PI * 2;
      const sinA = Math.sin(ang);
      const cosA = Math.cos(ang);

      const x = sinA * rx - side * 0.002 * smooth01(0.3, 0.9, t);
      // Sola mais plana embaixo (cosA < 0) e dorso suavemente abaulado em cima (cosA > 0)
      const yOffset = cosA < 0 ? cosA * halfH * 0.86 : cosA * halfH;
      const y = midY + yOffset;

      positions.push(x, y, z);
      uvs.push(u, t);

      // Peso suave no tornozelo (parte alta traseira recebe leve peso da panturrilha)
      const wCalf = t < 0.38 && cosA > 0 ? 0.35 * (1 - t / 0.38) * cosA : 0;
      skinIndices.push(footBoneIdx, calfBoneIdx, 0, 0);
      skinWeights.push(1 - wCalf, wCalf, 0, 0);
    }
  }

  for (let i = 0; i < segLen; i++) {
    for (let j = 0; j < segC; j++) {
      const v00 = i * stride + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * stride + j;
      const v11 = v10 + 1;
      indices.push(v00, v01, v11);
      indices.push(v00, v11, v10);
    }
  }

  const mainGeo = new THREE.BufferGeometry();
  mainGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  mainGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  mainGeo.setIndex(indices);
  mainGeo.computeVertexNormals();
  weldSeamNormals(mainGeo, segLen + 1, stride);

  // Parte 2: 5 dedos esculpidos emergindo do antepé (sem esferas soltas!)
  const toeGeos: THREE.BufferGeometry[] = [mainGeo];
  const toeSkinIndices = [...skinIndices];
  const toeSkinWeights = [...skinWeights];

  for (let t = 0; t < 5; t++) {
    const isBigToe = t === 0;
    const xBase = (t - 2) * 0.0115 * -side;
    const rToe = isBigToe ? 0.0074 : 0.0054 - t * 0.0005;
    const lenToe = isBigToe ? 0.025 : 0.022 - t * 0.0022;
    const zStart = 0.081 - t * 0.0030;

    const toeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(xBase, -footH + 0.0205, zStart),
      new THREE.Vector3(xBase, -footH + 0.0195, zStart + lenToe * 0.55),
      new THREE.Vector3(xBase - side * 0.001, -footH + 0.0185, zStart + lenToe),
    ]);

    const tSegL = 7;
    const tSegC = 8;
    const tStride = tSegC + 1;
    const tPos: number[] = [];
    const tUv: number[] = [];
    const tIdx: number[] = [];
    const tan = new THREE.Vector3();
    const bi = new THREE.Vector3();
    const nrm = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i <= tSegL; i++) {
      const k = i / tSegL;
      const pt = toeCurve.getPointAt(k);
      toeCurve.getTangentAt(k, tan).normalize();
      bi.crossVectors(up, tan).normalize();
      nrm.crossVectors(tan, bi).normalize();
      const cap = k > 0.72 ? Math.sqrt(Math.max(0.03, 1 - Math.pow((k - 0.72) / 0.28, 2))) : 1;
      const r = rToe * (0.95 + 0.1 * Math.sin(k * Math.PI)) * cap;

      for (let j = 0; j <= tSegC; j++) {
        const u = j / tSegC;
        const a = u * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        tPos.push(
          pt.x + bi.x * ca * r + nrm.x * sa * r * 0.74,
          pt.y + bi.y * ca * r + nrm.y * sa * r * 0.74,
          pt.z + bi.z * ca * r + nrm.z * sa * r * 0.74
        );
        tUv.push(u, k);
        toeSkinIndices.push(footBoneIdx, 0, 0, 0);
        toeSkinWeights.push(1, 0, 0, 0);
      }
    }
    for (let i = 0; i < tSegL; i++) {
      for (let j = 0; j < tSegC; j++) {
        const v00 = i * tStride + j;
        const v01 = v00 + 1;
        const v10 = (i + 1) * tStride + j;
        const v11 = v10 + 1;
        tIdx.push(v00, v01, v11);
        tIdx.push(v00, v11, v10);
      }
    }
    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
    tGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tUv, 2));
    tGeo.setIndex(tIdx);
    tGeo.computeVertexNormals();
    weldSeamNormals(tGeo, tSegL + 1, tStride);
    toeGeos.push(tGeo);
  }

  return {
    geometry: mergeBufferGeometries(toeGeos),
    skinIndices: toeSkinIndices,
    skinWeights: toeSkinWeights,
  };
}

function mergeGeometriesWithUniformWeight(
  geos: THREE.BufferGeometry[],
  boneIndex: number
): THREE.BufferGeometry {
  const merged = mergeBufferGeometries(geos);
  const vCount = merged.attributes.position.count;
  const si = new Uint16Array(vCount * 4);
  const sw = new Float32Array(vCount * 4);
  for (let i = 0; i < vCount; i++) {
    si[i * 4] = boneIndex;
    sw[i * 4] = 1;
  }
  merged.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  merged.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return merged;
}

function mergeBufferGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const nrm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const idx = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of geos) {
    const pAttr = g.attributes.position;
    const nAttr = g.attributes.normal;
    const uvAttr = g.attributes.uv;
    const count = pAttr.count;

    pos.set(pAttr.array as Float32Array, vOffset * 3);
    if (nAttr) {
      nrm.set(nAttr.array as Float32Array, vOffset * 3);
    }
    if (uvAttr) {
      uv.set(uvAttr.array as Float32Array, vOffset * 2);
    }

    if (g.index) {
      const gIdx = g.index.array;
      for (let k = 0; k < gIdx.length; k++) {
        idx[iOffset + k] = gIdx[k] + vOffset;
      }
      iOffset += gIdx.length;
    } else {
      for (let k = 0; k < count; k++) {
        idx[iOffset + k] = vOffset + k;
      }
      iOffset += count;
    }

    vOffset += count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/** Constrói roupa íntima anatômica perfeitamente aderente à superfície da pélvis / busto */
function createConformalUnderwearPart(opts: {
  yMin: number;
  yMax: number;
  rows: number;
  segR: number;
  offset: number;
  sampleFn: (y: number, theta: number, offset: number, target: THREE.Vector3) => THREE.Vector3;
  boneWeightsFn: (y: number) => [number, number, number, number];
  boneIndices: [number, number, number, number];
}): { geometry: THREE.BufferGeometry; skinIndices: number[]; skinWeights: number[] } {
  const { yMin, yMax, rows, segR, offset, sampleFn, boneWeightsFn, boneIndices } = opts;
  const stride = segR + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const tmp = new THREE.Vector3();

  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const y = THREE.MathUtils.lerp(yMin, yMax, v);
    const edgeInset = i === 0 || i === rows ? -0.0012 : 0;
    const bw = boneWeightsFn(y);

    for (let j = 0; j <= segR; j++) {
      const u = j / segR;
      const theta = u * Math.PI * 2;
      sampleFn(y, theta, offset + edgeInset, tmp);
      positions.push(tmp.x, tmp.y, tmp.z);
      uvs.push(u, v);
      skinIndices.push(boneIndices[0], boneIndices[1], boneIndices[2], boneIndices[3]);
      skinWeights.push(bw[0], bw[1], bw[2], bw[3]);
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
  weldSeamNormals(geo, rows + 1, stride);
  return { geometry: geo, skinIndices, skinWeights };
}

// ---------------------------------------------------------------------------
// 4. Construtor Principal do Rig Orgânico Unificado (THREE.SkinnedMesh)
// ---------------------------------------------------------------------------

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
    roughness: 0.56,
    metalness: 0.0,
    clearcoat: 0.14,
    clearcoatRoughness: 0.36,
    sheen: 0.44,
    sheenRoughness: 0.44,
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
  const neckH = isMale ? 0.072 : 0.076;

  // =========================================================================
  // 1. HIERARQUIA DE ARTICULAÇÕES & OSSOS (Preserva 100% os nós/soquetes do Rig)
  // =========================================================================
  const pelvis = new THREE.Group();
  pelvis.position.set(0, legHipY, 0);
  bodyPivot.add(pelvis);

  const torso = new THREE.Group();
  torso.position.set(0, 0.085, 0);
  pelvis.add(torso);

  const neck = new THREE.Group();
  neck.position.set(0, m.torsoH - 0.008, 0);
  torso.add(neck);

  const head = new THREE.Group();
  head.position.set(0, m.headHalfH * 0.95 + neckH * 0.62, 0.004);
  neck.add(head);

  const shoulderY = m.torsoH * 0.87;
  const shoulderAttachX = m.shoulderHalfW * (isFemale ? 0.945 : 0.96);

  const leftUpperArm = new THREE.Group();
  leftUpperArm.position.set(-shoulderAttachX, shoulderY, 0);
  torso.add(leftUpperArm);

  const leftForearm = new THREE.Group();
  leftForearm.position.set(0, -m.upperArmLen, 0);
  leftUpperArm.add(leftForearm);

  const leftHandGroup = new THREE.Group();
  leftHandGroup.position.set(0, -m.forearmLen, 0);
  leftForearm.add(leftHandGroup);

  const rightUpperArm = new THREE.Group();
  rightUpperArm.position.set(shoulderAttachX, shoulderY, 0);
  torso.add(rightUpperArm);

  const rightForearm = new THREE.Group();
  rightForearm.position.set(0, -m.upperArmLen, 0);
  rightUpperArm.add(rightForearm);

  const rightHandGroup = new THREE.Group();
  rightHandGroup.position.set(0, -m.forearmLen, 0);
  rightForearm.add(rightHandGroup);

  const leftThigh = new THREE.Group();
  leftThigh.position.set(-m.hipX, -0.01, 0);
  pelvis.add(leftThigh);

  const leftCalf = new THREE.Group();
  leftCalf.position.set(0, -m.thighLen, 0);
  leftThigh.add(leftCalf);

  const leftFoot = new THREE.Group();
  leftFoot.position.set(0, -m.calfLen, 0);
  leftCalf.add(leftFoot);

  const rightThigh = new THREE.Group();
  rightThigh.position.set(m.hipX, -0.01, 0);
  pelvis.add(rightThigh);

  const rightCalf = new THREE.Group();
  rightCalf.position.set(0, -m.thighLen, 0);
  rightThigh.add(rightCalf);

  const rightFoot = new THREE.Group();
  rightFoot.position.set(0, -m.calfLen, 0);
  rightCalf.add(rightFoot);

  // Cria os 16 THREE.Bone nos mesmos pivôs para deformação orgânica contínua
  const bones: THREE.Bone[] = [];
  const makeBoneOn = (parent: THREE.Object3D, name: string): number => {
    const b = new THREE.Bone();
    b.name = name;
    parent.add(b);
    bones.push(b);
    return bones.length - 1;
  };

  const B_PELVIS = makeBoneOn(pelvis, 'Bone_Pelvis');
  const B_TORSO = makeBoneOn(torso, 'Bone_Torso');
  const B_NECK = makeBoneOn(neck, 'Bone_Neck');
  const B_HEAD = makeBoneOn(head, 'Bone_Head');
  const B_L_UPPER_ARM = makeBoneOn(leftUpperArm, 'Bone_L_UpperArm');
  const B_L_FOREARM = makeBoneOn(leftForearm, 'Bone_L_Forearm');
  const B_L_HAND = makeBoneOn(leftHandGroup, 'Bone_L_Hand');
  const B_R_UPPER_ARM = makeBoneOn(rightUpperArm, 'Bone_R_UpperArm');
  const B_R_FOREARM = makeBoneOn(rightForearm, 'Bone_R_Forearm');
  const B_R_HAND = makeBoneOn(rightHandGroup, 'Bone_R_Hand');
  const B_L_THIGH = makeBoneOn(leftThigh, 'Bone_L_Thigh');
  const B_L_CALF = makeBoneOn(leftCalf, 'Bone_L_Calf');
  const B_L_FOOT = makeBoneOn(leftFoot, 'Bone_L_Foot');
  const B_R_THIGH = makeBoneOn(rightThigh, 'Bone_R_Thigh');
  const B_R_CALF = makeBoneOn(rightCalf, 'Bone_R_Calf');
  const B_R_FOOT = makeBoneOn(rightFoot, 'Bone_R_Foot');

  // Posição mundial no espaço de bodyPivot durante bind-pose (identidade)
  root.updateMatrixWorld(true);
  const torsoWorldY = legHipY + 0.085;
  const neckWorldY = torsoWorldY + m.torsoH - 0.008;
  const headCenterWorldY = neckWorldY + m.headHalfH * 0.95 + neckH * 0.62;

  // =========================================================================
  // 2. MALHA ORGÂNICA CONTÍNUA ÚNICA (PÉLVIS + TORSO + PESCOÇO + BRAÇOS/MÃOS + PERNAS/PÉS)
  // =========================================================================
  const skinParts: THREE.BufferGeometry[] = [];
  const allSkinIndices: number[] = [];
  const allSkinWeights: number[] = [];

  const pushSkinPart = (geo: THREE.BufferGeometry, si: number[], sw: number[]) => {
    skinParts.push(geo);
    for (let k = 0; k < si.length; k++) {
      allSkinIndices.push(si[k]);
      allSkinWeights.push(sw[k]);
    }
  };

  // --- 2A. Pélvis -> Cintura -> Torso -> Trapézio -> Pescoço contínuos ---
  {
    const rows = 44;
    const segR = 36;
    const stride = segR + 1;
    const yMin = -0.030; // base pélvica
    const yMax = m.torsoH + neckH + 0.016; // inserção submental dentro da cabeça
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const si: number[] = [];
    const sw: number[] = [];
    const p = new THREE.Vector3();

    for (let i = 0; i <= rows; i++) {
      const v = i / rows;
      const yPelvis = THREE.MathUtils.lerp(yMin, yMax + 0.085, v);
      const yTorso = yPelvis - 0.085;
      const worldY = legHipY + yPelvis;

      // Blending orgânico suave entre pelvis -> torso -> neck -> head
      let idx0 = B_PELVIS;
      let idx1 = B_TORSO;
      let w0 = 1;
      let w1 = 0;

      if (yTorso < -0.025) {
        idx0 = B_PELVIS;
        idx1 = B_TORSO;
        w0 = 1.0;
        w1 = 0.0;
      } else if (yTorso < 0.065) {
        idx0 = B_PELVIS;
        idx1 = B_TORSO;
        w1 = smooth01(-0.025, 0.065, yTorso);
        w0 = 1 - w1;
      } else if (yTorso < m.torsoH - 0.03) {
        idx0 = B_TORSO;
        idx1 = B_NECK;
        w0 = 1.0;
        w1 = 0.0;
      } else if (yTorso < m.torsoH + 0.025) {
        idx0 = B_TORSO;
        idx1 = B_NECK;
        w1 = smooth01(m.torsoH - 0.03, m.torsoH + 0.025, yTorso);
        w0 = 1 - w1;
      } else {
        idx0 = B_NECK;
        idx1 = B_HEAD;
        w1 = smooth01(m.torsoH + 0.02, neckH + m.torsoH + 0.012, yTorso) * 0.88;
        w0 = 1 - w1;
      }

      for (let j = 0; j <= segR; j++) {
        const u = j / segR;
        const theta = u * Math.PI * 2;
        if (yTorso < 0) {
          samplePelvisBodyPoint(yPelvis, theta, m, 0, p);
        } else {
          sampleTorsoBodyPoint(yTorso, theta, m, 0, p);
        }

        // Fecha suavemente o topo/fundo dentro dos volumes adjacentes para evitar borda aberta
        if (i === 0) {
          p.x *= 0.25;
          p.z *= 0.25;
        } else if (i === rows) {
          p.x *= 0.65;
          p.z *= 0.65;
        }

        positions.push(p.x, worldY, p.z);
        uvs.push(u, v);
        si.push(idx0, idx1, 0, 0);
        sw.push(w0, w1, 0, 0);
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

    const bodyGeo = new THREE.BufferGeometry();
    bodyGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    bodyGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    bodyGeo.setIndex(indices);
    bodyGeo.computeVertexNormals();
    weldSeamNormals(bodyGeo, rows + 1, stride);
    pushSkinPart(bodyGeo, si, sw);
  }

  // --- 2B. Braços Contínuos + Mãos Anatômicas (Ombro -> Cotovelo -> Punho -> Palma + 5 Dedos) ---
  const armR = isMale ? 0.0365 : isNeutral ? 0.0305 : 0.0255;
  const shoulderWorldY = torsoWorldY + shoulderY;
  for (const side of [-1, 1] as const) {
    const bUp = side === -1 ? B_L_UPPER_ARM : B_R_UPPER_ARM;
    const bFore = side === -1 ? B_L_FOREARM : B_R_FOREARM;
    const bHand = side === -1 ? B_L_HAND : B_R_HAND;
    const shoulderX = side * shoulderAttachX;

    const rows = 34;
    const segR = 22;
    const stride = segR + 1;
    const yTop = armR * 1.05;
    const yBot = -(m.upperArmLen + m.forearmLen);
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const si: number[] = [];
    const sw: number[] = [];
    const p = new THREE.Vector3();

    for (let i = 0; i <= rows; i++) {
      const v = i / rows;
      const yLocal = THREE.MathUtils.lerp(yTop, yBot, v);
      const worldY = shoulderWorldY + yLocal;

      // Blending anatômico contínuo: torso <-> ombro <-> cotovelo <-> antebraço <-> punho/mão
      let idx0 = bUp;
      let idx1 = bFore;
      let w0 = 1;
      let w1 = 0;

      if (yLocal > -0.024) {
        idx0 = B_TORSO;
        idx1 = bUp;
        w1 = smooth01(-0.024, armR * 0.92, -yLocal + armR * 0.92);
        // Garante transição suave sem rasgar axila
        w1 = THREE.MathUtils.lerp(0.28, 1.0, smooth01(armR * 0.95, -0.024, yLocal));
        w0 = 1 - w1;
      } else if (yLocal > -m.upperArmLen + 0.034) {
        idx0 = bUp;
        idx1 = bFore;
        w0 = 1.0;
        w1 = 0.0;
      } else if (yLocal > -m.upperArmLen - 0.034) {
        idx0 = bUp;
        idx1 = bFore;
        w1 = smooth01(-m.upperArmLen + 0.034, -m.upperArmLen - 0.034, yLocal);
        w0 = 1 - w1;
      } else if (yLocal > yBot + 0.028) {
        idx0 = bFore;
        idx1 = bHand;
        w0 = 1.0;
        w1 = 0.0;
      } else {
        idx0 = bFore;
        idx1 = bHand;
        w1 = smooth01(yBot + 0.028, yBot, yLocal) * 0.72;
        w0 = 1 - w1;
      }

      for (let j = 0; j <= segR; j++) {
        const u = j / segR;
        const theta = u * Math.PI * 2;
        sampleArmBodyPoint(side, yLocal, theta, m, 0, p);
        if (i === 0) {
          p.x *= 0.25;
          p.z *= 0.25;
        }
        positions.push(shoulderX + p.x, worldY, p.z);
        uvs.push(u, v);
        si.push(idx0, idx1, 0, 0);
        sw.push(w0, w1, 0, 0);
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

    const armGeo = new THREE.BufferGeometry();
    armGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    armGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    armGeo.setIndex(indices);
    armGeo.computeVertexNormals();
    weldSeamNormals(armGeo, rows + 1, stride);
    pushSkinPart(armGeo, si, sw);

    // Mão orgânica posicionada no punho (em espaço de bodyPivot)
    const handGeo = buildSculptedHandGeometry(side, armR, bHand);
    const wristWorldY = shoulderWorldY + yBot + 0.004;
    handGeo.translate(shoulderX, wristWorldY, 0);
    const hSi = Array.from(handGeo.attributes.skinIndex.array as Uint16Array);
    const hSw = Array.from(handGeo.attributes.skinWeight.array as Float32Array);
    pushSkinPart(handGeo, hSi, hSw);
  }

  // --- 2C. Pernas Contínuas + Pés Anatômicos (Quadril -> Joelho -> Panturrilha -> Tornozelo -> Pé + 5 Dedos) ---
  const thighTopR = isMale ? 0.0565 : isNeutral ? 0.0585 : 0.0605;
  const hipWorldY = legHipY - 0.01;
  for (const side of [-1, 1] as const) {
    const bThigh = side === -1 ? B_L_THIGH : B_R_THIGH;
    const bCalf = side === -1 ? B_L_CALF : B_R_CALF;
    const bFoot = side === -1 ? B_L_FOOT : B_R_FOOT;
    const hipX = side * m.hipX;

    const rows = 36;
    const segR = 24;
    const stride = segR + 1;
    const yTop = 0.032;
    const yBot = -(m.thighLen + m.calfLen);
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const si: number[] = [];
    const sw: number[] = [];
    const p = new THREE.Vector3();

    for (let i = 0; i <= rows; i++) {
      const v = i / rows;
      const yLocal = THREE.MathUtils.lerp(yTop, yBot, v);
      const worldY = hipWorldY + yLocal;

      let idx0 = bThigh;
      let idx1 = bCalf;
      let w0 = 1;
      let w1 = 0;

      if (yLocal > -0.022) {
        idx0 = B_PELVIS;
        idx1 = bThigh;
        w1 = THREE.MathUtils.lerp(0.28, 1.0, smooth01(yTop, -0.022, yLocal));
        w0 = 1 - w1;
      } else if (yLocal > -m.thighLen + 0.042) {
        idx0 = bThigh;
        idx1 = bCalf;
        w0 = 1.0;
        w1 = 0.0;
      } else if (yLocal > -m.thighLen - 0.042) {
        idx0 = bThigh;
        idx1 = bCalf;
        w1 = smooth01(-m.thighLen + 0.042, -m.thighLen - 0.042, yLocal);
        w0 = 1 - w1;
      } else if (yLocal > yBot + 0.036) {
        idx0 = bCalf;
        idx1 = bFoot;
        w0 = 1.0;
        w1 = 0.0;
      } else {
        idx0 = bCalf;
        idx1 = bFoot;
        w1 = smooth01(yBot + 0.036, yBot, yLocal) * 0.65;
        w0 = 1 - w1;
      }

      for (let j = 0; j <= segR; j++) {
        const u = j / segR;
        const theta = u * Math.PI * 2;
        sampleLegBodyPoint(side, yLocal, theta, m, 0, p);
        if (i === 0) {
          p.x *= 0.35;
          p.z *= 0.35;
        }
        positions.push(hipX + p.x, worldY, p.z);
        uvs.push(u, v);
        si.push(idx0, idx1, 0, 0);
        sw.push(w0, w1, 0, 0);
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

    const legGeo = new THREE.BufferGeometry();
    legGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    legGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    legGeo.setIndex(indices);
    legGeo.computeVertexNormals();
    weldSeamNormals(legGeo, rows + 1, stride);
    pushSkinPart(legGeo, si, sw);

    // Pé orgânico esculpido + 5 dedos no espaço de bodyPivot
    const footBuilt = buildSculptedFootGeometry(side, thighTopR, footH, bCalf, bFoot);
    const footWorldY = hipWorldY + yBot;
    footBuilt.geometry.translate(hipX, footWorldY, 0);
    pushSkinPart(footBuilt.geometry, footBuilt.skinIndices, footBuilt.skinWeights);
  }

  // Compila a malha cutânea contínua única em SkinnedMesh ligada ao Skeleton
  const unifiedBodyGeo = mergeBufferGeometries(skinParts);
  unifiedBodyGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(allSkinIndices, 4));
  unifiedBodyGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(allSkinWeights, 4));

  const bodySkinnedMesh = new THREE.SkinnedMesh(unifiedBodyGeo, skinMat);
  bodySkinnedMesh.name = 'AvatarOrganicBodySkinned';
  bodySkinnedMesh.castShadow = true;
  bodySkinnedMesh.receiveShadow = true;
  bodySkinnedMesh.frustumCulled = false;

  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  bodyPivot.add(bodySkinnedMesh);
  bodySkinnedMesh.bind(skeleton);

  // =========================================================================
  // 3. ROUPA ÍNTIMA PADRÃO (Malha Skinned Conformal à Pélvis e Busto)
  // =========================================================================
  {
    const underGeos: THREE.BufferGeometry[] = [];
    const underTrimGeos: THREE.BufferGeometry[] = [];
    const uSi: number[] = [];
    const uSw: number[] = [];
    const tSi: number[] = [];
    const tSw: number[] = [];

    const samplePelvisInBodySpace = (y: number, theta: number, off: number, out: THREE.Vector3) => {
      samplePelvisBodyPoint(y - legHipY, theta, m, off, out);
      out.y = y;
      return out;
    };

    const sampleTorsoInBodySpace = (y: number, theta: number, off: number, out: THREE.Vector3) => {
      sampleTorsoBodyPoint(y - torsoWorldY, theta, m, off, out);
      out.y = y;
      return out;
    };

    if (isMale) {
      // Cueca boxer/brief conformal + cós elástico suave
      const cueca = createConformalUnderwearPart({
        yMin: legHipY - 0.022,
        yMax: legHipY + 0.072,
        rows: 14,
        segR: 32,
        offset: 0.0022,
        sampleFn: samplePelvisInBodySpace,
        boneWeightsFn: (y) => {
          const wT = smooth01(legHipY + 0.045, legHipY + 0.085, y);
          return [1 - wT, wT, 0, 0];
        },
        boneIndices: [B_PELVIS, B_TORSO, 0, 0],
      });
      underGeos.push(cueca.geometry);
      uSi.push(...cueca.skinIndices);
      uSw.push(...cueca.skinWeights);

      const band = createConformalUnderwearPart({
        yMin: legHipY + 0.068,
        yMax: legHipY + 0.090,
        rows: 5,
        segR: 32,
        offset: 0.0032,
        sampleFn: samplePelvisInBodySpace,
        boneWeightsFn: (y) => {
          const wT = smooth01(legHipY + 0.045, legHipY + 0.095, y);
          return [1 - wT, wT, 0, 0];
        },
        boneIndices: [B_PELVIS, B_TORSO, 0, 0],
      });
      underTrimGeos.push(band.geometry);
      tSi.push(...band.skinIndices);
      tSw.push(...band.skinWeights);
    } else {
      // Calcinha de biquíni conformal + faixa superior + top anatômico
      const bikiniBottom = createConformalUnderwearPart({
        yMin: legHipY - 0.018,
        yMax: legHipY + 0.048,
        rows: 12,
        segR: 32,
        offset: 0.0022,
        sampleFn: samplePelvisInBodySpace,
        boneWeightsFn: () => [1, 0, 0, 0],
        boneIndices: [B_PELVIS, B_TORSO, 0, 0],
      });
      underGeos.push(bikiniBottom.geometry);
      uSi.push(...bikiniBottom.skinIndices);
      uSw.push(...bikiniBottom.skinWeights);

      const hipStrap = createConformalUnderwearPart({
        yMin: legHipY + 0.044,
        yMax: legHipY + 0.056,
        rows: 4,
        segR: 32,
        offset: 0.0030,
        sampleFn: samplePelvisInBodySpace,
        boneWeightsFn: (y) => {
          const wT = smooth01(legHipY + 0.045, legHipY + 0.085, y);
          return [1 - wT, wT, 0, 0];
        },
        boneIndices: [B_PELVIS, B_TORSO, 0, 0],
      });
      underTrimGeos.push(hipStrap.geometry);
      tSi.push(...hipStrap.skinIndices);
      tSw.push(...hipStrap.skinWeights);

      const bikiniTop = createConformalUnderwearPart({
        yMin: torsoWorldY + m.torsoH * 0.51,
        yMax: torsoWorldY + m.torsoH * 0.66,
        rows: 10,
        segR: 32,
        offset: 0.0026,
        sampleFn: sampleTorsoInBodySpace,
        boneWeightsFn: () => [1, 0, 0, 0],
        boneIndices: [B_TORSO, B_PELVIS, 0, 0],
      });
      underGeos.push(bikiniTop.geometry);
      uSi.push(...bikiniTop.skinIndices);
      uSw.push(...bikiniTop.skinWeights);

      // Alças finas do biquíni abraçando os ombros
      for (const side of [-1, 1]) {
        const strap = new THREE.Mesh(
          new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([
              sampleTorsoBodyPoint(m.torsoH * 0.64, side * 0.45, m, 0.003),
              sampleTorsoBodyPoint(m.torsoH * 0.80, side * 0.55, m, 0.0035),
              sampleTorsoBodyPoint(m.torsoH * 0.87, side * 1.15, m, 0.0035),
              sampleTorsoBodyPoint(m.torsoH * 0.63, side * (Math.PI - 0.55), m, 0.003),
            ]),
            18,
            0.0042,
            8,
            false
          ),
          bikiniTrimMat
        );
        torso.add(strap);
      }
    }

    if (underGeos.length > 0) {
      const mUnderGeo = mergeBufferGeometries(underGeos);
      mUnderGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(uSi, 4));
      mUnderGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(uSw, 4));
      const underMesh = new THREE.SkinnedMesh(mUnderGeo, underwearMat);
      underMesh.castShadow = true;
      underMesh.frustumCulled = false;
      bodyPivot.add(underMesh);
      underMesh.bind(skeleton);
    }

    if (underTrimGeos.length > 0) {
      const mTrimGeo = mergeBufferGeometries(underTrimGeos);
      mTrimGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(tSi, 4));
      mTrimGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(tSw, 4));
      const trimMesh = new THREE.SkinnedMesh(mTrimGeo, isMale ? waistbandMat : bikiniTrimMat);
      trimMesh.frustumCulled = false;
      bodyPivot.add(trimMesh);
      trimMesh.bind(skeleton);
    }
  }

  // =========================================================================
  // 4. CABEÇA ORGÂNICA, ORELHAS INTEGRADAS & ROSTO 3D COM PROFUNDIDADE
  // =========================================================================
  const headGeo = createSculptedHeadGeometry(m.headRadius, m.headHalfH, opts.avatarGender);
  const skull = new THREE.Mesh(headGeo, skinMat);
  skull.castShadow = true;
  skull.receiveShadow = true;
  head.add(skull);

  // Orelhas esculpidas integradas suavemente na curvatura temporal
  for (const side of [-1, 1] as const) {
    const earAnchor = sampleHeadSurfacePoint(-0.07, side * Math.PI * 0.51, m.headRadius, m.headHalfH, opts.avatarGender, -0.003);
    const earMesh = new THREE.Mesh(createSculptedEarGeometry(m.headRadius, side), skinMat);
    earMesh.position.copy(earAnchor);
    earMesh.rotation.y = side * -0.18;
    earMesh.rotation.z = side * -0.06;
    earMesh.castShadow = true;
    head.add(earMesh);
  }

  // Grupo facial posicionado diretamente na órbita anatômica do rosto
  const faceZ = m.headRadius * 0.785;
  const faceGroup = new THREE.Group();
  faceGroup.position.set(0, 0, faceZ);
  head.add(faceGroup);

  const scleraMat = new THREE.MeshPhysicalMaterial({
    color: 0xfbfbfc,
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
  const softHighlightMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.55,
  });
  const lashMat = new THREE.MeshStandardMaterial({ color: 0x181412, roughness: 0.45 });
  const browMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(fc.eyebrowColor || '#2a1d17'),
    roughness: 0.58,
  });

  const blushMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(skinInfo.blush),
    transparent: true,
    opacity: isFemale ? 0.28 : isNeutral ? 0.20 : 0.12,
    depthWrite: false,
  });

  const lipColor =
    fc.mouthColor || (isMale ? skinInfo.shadow : isNeutral ? '#BC707B' : '#C65B6F');
  const lipMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(lipColor),
    roughness: isMale ? 0.48 : 0.20,
    clearcoat: isMale ? 0.14 : 0.72,
    clearcoatRoughness: 0.16,
  });
  const creaseMat = new THREE.MeshStandardMaterial({ color: 0x3b2a24, roughness: 0.65 });

  // Olhos alojados dentro da concavidade orbital com pálpebras esculpidas em pele
  const eyeSpacing = m.headRadius * (isMale ? 0.44 : 0.46);
  const eyeOffsetX = (fc.eyesPosX ?? 0) * 0.00075;
  const eyeOffsetY = (fc.eyesPosY ?? 0) * 0.00075;
  const eyeScaleFactor = Math.max(0.5, Math.min(1.8, fc.eyesScale ?? 1.0));
  const adjustedEyeSpacing = Math.max(0.015, eyeSpacing + eyeOffsetX);
  const eyeY = m.headHalfH * 0.08 + eyeOffsetY;
  const eyeBaseR = m.headRadius * 0.205;

  const buildEyeWithBlink = (side: -1 | 1) => {
    const eyeAssembly = new THREE.Group();
    eyeAssembly.position.set(side * adjustedEyeSpacing, eyeY, -0.006);
    eyeAssembly.scale.set(eyeScaleFactor, eyeScaleFactor, eyeScaleFactor);
    eyeAssembly.rotation.y = side * (fc.eyeStyle === 'marcado' ? 0.24 : 0.18);

    const eyeInner = new THREE.Group();
    eyeAssembly.add(eyeInner);

    const xScale =
      fc.eyeStyle === 'grande'
        ? 1.32
        : fc.eyeStyle === 'marcado'
          ? 1.24
          : fc.eyeStyle === 'suave'
            ? 1.16
            : 1.20;
    const yScale =
      fc.eyeStyle === 'grande'
        ? 0.86
        : fc.eyeStyle === 'marcado'
          ? 0.66
          : fc.eyeStyle === 'suave'
            ? 0.78
            : 0.72;
    const zScale = 0.44;

    const sclera = new THREE.Mesh(new THREE.SphereGeometry(eyeBaseR, 24, 16), scleraMat);
    sclera.scale.set(xScale, yScale, zScale);
    eyeInner.add(sclera);

    const iris = new THREE.Mesh(new THREE.SphereGeometry(eyeBaseR * 0.61, 20, 14), irisMat);
    iris.scale.set(1.0, 1.02, 0.36);
    iris.position.set(-side * 0.0005, 0, eyeBaseR * 0.33);
    eyeInner.add(iris);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(eyeBaseR * 0.29, 14, 10), pupilMat);
    pupil.scale.set(1, 1, 0.34);
    pupil.position.set(-side * 0.0005, 0, eyeBaseR * 0.43);
    eyeInner.add(pupil);

    const glint = new THREE.Mesh(new THREE.SphereGeometry(eyeBaseR * 0.18, 10, 8), highlightMat);
    glint.scale.set(1, 1, 0.42);
    glint.position.set(eyeBaseR * 0.23, eyeBaseR * 0.21, eyeBaseR * 0.47);

    const glintSecondary = new THREE.Mesh(
      new THREE.SphereGeometry(eyeBaseR * 0.08, 8, 6),
      softHighlightMat
    );
    glintSecondary.scale.set(1, 1, 0.42);
    glintSecondary.position.set(-eyeBaseR * 0.15, -eyeBaseR * 0.14, eyeBaseR * 0.44);
    eyeInner.add(glint, glintSecondary);

    // Pálpebra inferior em pele contínua moldada à órbita (sem linha dura de wireframe)
    const lowerLid = new THREE.Mesh(
      createEyelidBandGeometry(eyeBaseR, xScale, yScale, zScale, false, 0.0022),
      skinMat
    );
    eyeAssembly.add(lowerLid);

    // Dobra sutil da pálpebra superior integrada em tom sombreado de pele
    const creaseArc = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-eyeBaseR * 1.06, eyeBaseR * 0.56, eyeBaseR * 0.18),
      new THREE.Vector3(0, eyeBaseR * 0.88, eyeBaseR * 0.44),
      new THREE.Vector3(eyeBaseR * 1.06, eyeBaseR * 0.56, eyeBaseR * 0.18),
    ]);
    const eyeCrease = new THREE.Mesh(
      new THREE.TubeGeometry(creaseArc, 16, 0.00065, 6, false),
      skinShadowMat
    );
    eyeAssembly.add(eyeCrease);

    // Pálpebra Superior Animada (Piscar realista abraçando o globo ocular)
    const upperLidPivot = new THREE.Group();
    eyeAssembly.add(upperLidPivot);

    const upperLidMesh = new THREE.Mesh(
      createEyelidBandGeometry(eyeBaseR, xScale, yScale, zScale, true, 0.0028),
      skinMat
    );
    upperLidPivot.add(upperLidMesh);

    // Borda ciliar suave acompanhando a curvatura da pálpebra superior
    const lashCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-eyeBaseR * xScale * 0.96, 0.0008, eyeBaseR * zScale * 0.40),
      new THREE.Vector3(0, eyeBaseR * yScale * 0.34, eyeBaseR * zScale * 1.08),
      new THREE.Vector3(eyeBaseR * xScale * 0.96, 0.0008, eyeBaseR * zScale * 0.40),
    ]);
    const upperLash = new THREE.Mesh(
      new THREE.TubeGeometry(lashCurve, 18, isMale ? 0.0012 : 0.0016, 6, false),
      lashMat
    );
    upperLidPivot.add(upperLash);

    if (!isMale) {
      for (let w = 0; w < 2; w++) {
        const lashFlick = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.0006, 0.0048, 3, 5),
          lashMat
        );
        lashFlick.position.set(
          side * (eyeBaseR * (1.12 - w * 0.20)),
          eyeBaseR * (0.14 + w * 0.15),
          eyeBaseR * 0.24
        );
        lashFlick.rotation.z = side * -(0.65 + w * 0.2);
        upperLidPivot.add(lashFlick);
      }
    }

    upperLidPivot.rotation.x = -0.56;
    faceGroup.add(eyeAssembly);

    // Sobrancelha moldada diretamente sobre a curvatura da superfície cranial
    const browOffsetX = (fc.eyebrowsPosX ?? 0) * 0.00075;
    const browOffsetY = (fc.eyebrowsPosY ?? 0) * 0.00075;
    const browScaleFactor = Math.max(0.5, Math.min(1.8, fc.eyebrowsScale ?? 1.0));
    const browRadius =
      (fc.eyebrowStyle === 'fina'
        ? 0.0014
        : fc.eyebrowStyle === 'grossa'
          ? 0.0033
          : fc.eyebrowStyle === 'reta'
            ? 0.0019
            : isMale
              ? 0.0030
              : 0.0019) * browScaleFactor;

    const browCenterNy = (isMale ? 0.295 : 0.325) + browOffsetY / m.headHalfH;
    const browCenterPhi = side * Math.atan2(adjustedEyeSpacing + browOffsetX, m.headRadius * 0.85);
    const phiSpan = 0.20 * browScaleFactor;

    const browPts: THREE.Vector3[] = [];
    for (let k = -2; k <= 2; k++) {
      const u = k / 2; // -1 (canto interno) .. +1 (têmpora)
      const pPhi = browCenterPhi + side * u * phiSpan;
      const arch =
        fc.eyebrowStyle === 'reta'
          ? 0
          : (1 - u * u) * (isMale ? 0.025 : 0.042) * browScaleFactor;
      const pNy = browCenterNy + arch;
      const surfPt = sampleHeadSurfacePoint(
        pNy,
        pPhi,
        m.headRadius,
        m.headHalfH,
        opts.avatarGender,
        0.0018
      );
      surfPt.z -= faceZ;
      browPts.push(surfPt);
    }
    const brow = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(browPts), 16, browRadius, 8, false),
      browMat
    );
    faceGroup.add(brow);

    // Blush sutil integrado diretamente à superfície das maçãs do rosto
    const cheekSurf = sampleHeadSurfacePoint(
      -0.19,
      side * 0.54,
      m.headRadius,
      m.headHalfH,
      opts.avatarGender,
      0.0008
    );
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 10), blushMat);
    cheek.scale.set(1.22, 0.65, 0.16);
    cheek.position.set(cheekSurf.x, cheekSurf.y, cheekSurf.z - faceZ);
    cheek.rotation.y = side * 0.42;
    faceGroup.add(cheek);

    return { upperLidPivot, eyeInner };
  };

  const leftEyeRig = buildEyeWithBlink(-1);
  const rightEyeRig = buildEyeWithBlink(1);

  // Nariz esculpido contínuo alinhado exatamente sobre a ponte nasal facial
  const noseOffsetX = (fc.nosePosX ?? 0) * 0.0006;
  const noseOffsetY = (fc.nosePosY ?? 0) * 0.00075;
  const noseScaleFactor = Math.max(0.5, Math.min(1.8, fc.noseScale ?? 1.0));

  const noseY = -m.headHalfH * 0.09 + noseOffsetY;
  const noseSurf = sampleHeadSurfacePoint(
    noseY / m.headHalfH,
    0,
    m.headRadius,
    m.headHalfH,
    opts.avatarGender,
    -0.001
  );
  const noseGroup = createSculptedNoseMesh(fc.noseStyle, skinMat, skinShadowMat, m.headHalfH);
  noseGroup.position.set(noseOffsetX, noseY, noseSurf.z - faceZ);
  noseGroup.scale.setScalar(noseScaleFactor);
  faceGroup.add(noseGroup);

  // Lábios 3D curvos integrados ao contorno inferior da face
  const mouthOffsetX = (fc.mouthPosX ?? 0) * 0.0006;
  const mouthOffsetY = (fc.mouthPosY ?? 0) * 0.00075;
  const mouthScaleFactor = Math.max(0.5, Math.min(1.8, fc.mouthScale ?? 1.0));

  const lipsGroup = createLipsMesh(
    isMale,
    isNeutral,
    lipMat,
    creaseMat,
    m.headHalfH,
    m.headRadius
  );
  if (fc.mouthStyle === 'cheia') lipsGroup.scale.set(1, 1.22, 1);
  else if (fc.mouthStyle === 'delicada') lipsGroup.scale.set(0.90, 0.78, 0.90);
  else if (fc.mouthStyle === 'natural') lipsGroup.scale.set(0.98, 0.92, 0.95);
  else lipsGroup.scale.set(1, 1, 1);

  lipsGroup.scale.multiplyScalar(mouthScaleFactor);
  lipsGroup.position.x += mouthOffsetX;
  lipsGroup.position.y += mouthOffsetY;

  const lipSurf = sampleHeadSurfacePoint(
    (lipsGroup.position.y / m.headHalfH),
    0,
    m.headRadius,
    m.headHalfH,
    opts.avatarGender,
    0.0005
  );
  lipsGroup.position.z = lipSurf.z - faceZ;
  faceGroup.add(lipsGroup);

  // =========================================================================
  // 5. SOQUETES DE ANEXAÇÃO PARA ROUPAS E ACESSÓRIOS
  // =========================================================================
  const eyesSocket = new THREE.Group();
  eyesSocket.position.set(0, eyeY, faceZ + 0.004);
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
  handRSocket.position.set(0, -m.forearmLen - armR * 1.55, armR * 0.72);
  rightForearm.add(handRSocket);

  const wristLSocket = new THREE.Group();
  wristLSocket.position.set(0, -m.forearmLen + 0.020, 0);
  leftForearm.add(wristLSocket);

  const wristRSocket = new THREE.Group();
  wristRSocket.position.set(0, -m.forearmLen + 0.020, 0);
  rightForearm.add(wristRSocket);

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
    leftUpperArm,
    rightUpperArm,
    leftForearm,
    rightForearm,
    leftThigh,
    rightThigh,
    leftCalf,
    rightCalf,
    leftFoot,
    rightFoot,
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
      leftFoot,
      rightFoot,
    },
    metrics: m,
    skinTone: opts.skinTone,
  };

  updateAvatarPose(rig, 'idle', 0);
  return rig;
}

/**
 * Calcula o fator de fechamento das pálpebras [0 = aberto, 1 = fechado] em ciclo natural de 4.6s
 */
function computeEyeBlinkFactor(timeSec: number, phaseOffset: number): number {
  const cyclePeriod = 4.6;
  const total = timeSec + phaseOffset;
  const cycleIndex = Math.floor(total / cyclePeriod);
  const localT = (total % cyclePeriod) / cyclePeriod;

  let blink = 0;
  if (localT >= 0.90 && localT <= 0.96) {
    const u = (localT - 0.90) / 0.06;
    blink = Math.sin(u * Math.PI);
  } else if (cycleIndex % 3 === 1 && localT >= 0.81 && localT <= 0.865) {
    const u = (localT - 0.81) / 0.055;
    blink = Math.sin(u * Math.PI) * 0.95;
  }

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

function applyDynamicIdleTargets(
  timeSec: number,
  phaseSeed: number,
  restArmZ: number,
  isMale: boolean,
  breathe: number
): void {
  const localTime = timeSec + phaseSeed * 2.3;
  const poseDuration = 4.6;
  const totalPoses = 6;
  const cyclePos = localTime / poseDuration;
  const poseIdx = Math.floor(cyclePos) % totalPoses;
  const u = cyclePos - Math.floor(cyclePos);

  const blend = smooth01(0, 0.2, u) * (1 - smooth01(0.8, 1, u));

  _tgt.torsoX = breathe * 0.45;
  _tgt.lArmZ = -restArmZ - breathe * 0.5;
  _tgt.rArmZ = restArmZ + breathe * 0.5;
  _tgt.headY = Math.sin(localTime * 0.65) * 0.05;

  if (poseIdx === 0) {
    _tgt.pelvisZ = 0.03 * blend;
    _tgt.torsoZ = -0.024 * blend;
    _tgt.headY += Math.sin(u * Math.PI * 2) * 0.14 * blend;
    _tgt.headZ = 0.03 * Math.sin(u * Math.PI) * blend;
    _tgt.rThighX = -0.08 * blend;
    _tgt.rCalfX = 0.12 * blend;
  } else if (poseIdx === 1) {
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
    const glance = Math.sin(u * Math.PI * 2 - 0.5);
    _tgt.torsoY = glance * 0.16 * blend;
    _tgt.headY = glance * 0.34 * blend;
    _tgt.headX = -0.06 * Math.sin(u * Math.PI) * blend;
    _tgt.lArmX = -0.09 * Math.sin(u * Math.PI) * blend;
    _tgt.rArmX = 0.07 * Math.sin(u * Math.PI) * blend;
    _tgt.rForeX = -0.22 * blend;
  } else if (poseIdx === 3) {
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

function applyDanceTargets(danceId: DanceAnimationId, timeSec: number, restArmZ: number): void {
  if (danceId === 'anim_aceno_amigavel') {
    const wave = Math.sin(timeSec * 8.4);
    const sway = Math.sin(timeSec * 2.8);
    _tgt.bodyY = Math.abs(Math.sin(timeSec * 2.8)) * 0.025;
    _tgt.pelvisZ = sway * 0.05;
    _tgt.torsoZ = -sway * 0.04;
    _tgt.headZ = 0.11 + sway * 0.05;
    _tgt.headY = sway * 0.12;
    _tgt.rArmZ = 2.38 + wave * 0.24;
    _tgt.rArmX = -0.25;
    _tgt.rForeX = -0.35;
    _tgt.rForeZ = wave * 0.48;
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
      _tgt.lArmZ = -2.1 + snap * 0.22;
      _tgt.rArmZ = 2.1 - snap * 0.22;
      _tgt.lArmX = -0.22;
      _tgt.rArmX = -0.22;
      _tgt.lForeX = -0.45;
      _tgt.rForeX = -0.45;
    } else {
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
    _tgt.lThighX = glide * 0.42;
    _tgt.rThighX = -glide * 0.42;
    _tgt.lCalfX = Math.max(0, -glide * 0.65);
    _tgt.rCalfX = Math.max(0, glide * 0.65);
    _tgt.rArmX = -1.05;
    _tgt.rArmZ = 0.35;
    _tgt.rForeX = -1.25;
    _tgt.lArmX = -glide * 0.52;
    _tgt.lArmZ = -restArmZ - 0.15;
    _tgt.lForeX = -0.38;
  } else if (danceId === 'anim_breakdance_power') {
    const cycle = (timeSec * 0.65) % 2;
    if (cycle < 1.25) {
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
    const port = 0.5 + 0.5 * Math.sin(p);
    _tgt.lArmZ = THREE.MathUtils.lerp(-1.35, -2.55, port);
    _tgt.rArmZ = THREE.MathUtils.lerp(1.35, 2.55, port);
    _tgt.lArmX = -0.35;
    _tgt.rArmX = -0.35;
    _tgt.lForeZ = THREE.MathUtils.lerp(0.25, -0.55, port);
    _tgt.rForeZ = THREE.MathUtils.lerp(-0.25, 0.55, port);
    _tgt.lForeX = -0.45;
    _tgt.rForeX = -0.45;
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
    const p = timeSec * 2.6;
    const hover = Math.sin(p);
    _tgt.bodyY = 0.22 + hover * 0.075;
    _tgt.pelvisY = Math.sin(timeSec * 0.9) * 0.26;
    _tgt.torsoX = -0.1 + hover * 0.06;
    _tgt.torsoY = Math.cos(p * 0.5) * 0.18;
    _tgt.headX = -0.12;
    _tgt.headY = -_tgt.torsoY * 0.5;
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
      breathe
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
  rig.neck.rotation.set(st.headX * 0.25, st.headY * 0.22, st.headZ * 0.22);
  rig.head.rotation.set(st.headX * 0.75, st.headY * 0.78, st.headZ * 0.78);
  rig.leftThigh.rotation.set(st.lThighX, 0, st.lThighZ);
  rig.rightThigh.rotation.set(st.rThighX, 0, st.rThighZ);
  rig.leftCalf.rotation.set(st.lCalfX, 0, 0);
  rig.rightCalf.rotation.set(st.rCalfX, 0, 0);
  rig.leftUpperArm.rotation.set(st.lArmX, st.lArmY, st.lArmZ);
  rig.rightUpperArm.rotation.set(st.rArmX, st.rArmY, st.rArmZ);
  rig.leftForearm.rotation.set(st.lForeX, 0, st.lForeZ);
  rig.rightForearm.rotation.set(st.rForeX, 0, st.rForeZ);

  const blink = computeEyeBlinkFactor(timeSec, rig.eyeBlink.blinkPhaseOffset);
  const lidRotX = THREE.MathUtils.lerp(-0.56, 0.38, blink);
  const eyeScaleY = THREE.MathUtils.lerp(1.0, 0.24, blink);

  rig.eyeBlink.leftLidPivot.rotation.x = lidRotX;
  rig.eyeBlink.rightLidPivot.rotation.x = lidRotX;
  rig.eyeBlink.leftEyeInner.scale.y = eyeScaleY;
  rig.eyeBlink.rightEyeInner.scale.y = eyeScaleY;
}
