import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { DanceAnimationId, SuiteAvatarPosition } from '../../types/game';
import { updateAvatarPose } from '../../three/avatar3d';
import {
  animateAvatarCompanions,
  syncAvatarAssemblyTransforms,
  type AvatarAssemblyGroup,
} from '../../three/clothing3d';
import { suitePxToWorld, worldToSuitePx } from '../../three/roomScenes3d';
import { useThreeScene } from './ThreeSceneProvider';

interface Suite3DViewportProps {
  selectedInstanceId: string | null;
  onSelectFurniture: (instanceId: string | null) => void;
  onMoveFurniture: (instanceId: string, x: number, y: number) => void;
  onActivateMusicFurniture?: (instanceId: string) => void;
  avatarPos: SuiteAvatarPosition;
  onWalkAvatar: (x: number, y: number, facingRight: boolean) => void;
  activeDanceId?: DanceAnimationId;
  /** Referências aos objetos 3D injetados por SuiteRoom no ThreeSceneProvider */
  avatarAssemblyRef: React.MutableRefObject<AvatarAssemblyGroup | null>;
  furnitureMapRef: React.MutableRefObject<Map<string, THREE.Group>>;
  floorMeshRef: React.MutableRefObject<THREE.Mesh | null>;
  selectionRingRef: React.MutableRefObject<THREE.Mesh | null>;
  currentAvatarWorldRef: React.MutableRefObject<{
    x: number;
    z: number;
    rotY: number;
    initialized: boolean;
  }>;
}

/**
 * Viewport 3D interativa da Suíte conectada ao ThreeSceneProvider centralizado.
 * Acopla o canvas WebGL compartilhado, executa raycasting de móveis/piso e anima a caminhada do avatar injetado.
 */
export const Suite3DViewport: React.FC<Suite3DViewportProps> = ({
  selectedInstanceId,
  onSelectFurniture,
  onMoveFurniture,
  onActivateMusicFurniture,
  avatarPos,
  onWalkAvatar,
  activeDanceId,
  avatarAssemblyRef,
  furnitureMapRef,
  floorMeshRef,
  selectionRingRef,
  currentAvatarWorldRef,
}) => {
  const three = useThreeScene();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const targetAvatarWorldRef = useRef<{ x: number; z: number }>(
    suitePxToWorld(avatarPos.x, avatarPos.y)
  );
  const activeDanceIdRef = useRef<DanceAnimationId | undefined>(activeDanceId);
  activeDanceIdRef.current = activeDanceId;

  const callbacksRef = useRef({
    onSelectFurniture,
    onMoveFurniture,
    onActivateMusicFurniture,
    onWalkAvatar,
  });
  callbacksRef.current = {
    onSelectFurniture,
    onMoveFurniture,
    onActivateMusicFurniture,
    onWalkAvatar,
  };

  const selectedRef = useRef<string | null>(selectedInstanceId);
  selectedRef.current = selectedInstanceId;

  useEffect(() => {
    targetAvatarWorldRef.current = suitePxToWorld(avatarPos.x, avatarPos.y);
  }, [avatarPos.x, avatarPos.y]);

  useEffect(() => {
    if (!three.isReady || !containerRef.current || !three.canvas || !three.camera || !three.controls) {
      return;
    }

    const canvas = three.canvas;
    const camera = three.camera;
    const controls = three.controls;

    const unmountViewport = three.mountViewport(containerRef.current, {
      backgroundHex: '#201A1E',
      lightingIntensityScale: 1.05,
      fov: 40,
      near: 0.2,
      far: 45,
      position: [0, 4.4, 8.2],
      target: [0, 0.85, -0.35],
      enablePan: false,
      minDistance: 4.2,
      maxDistance: 12.5,
      minPolarAngle: 0.35,
      maxPolarAngle: Math.PI * 0.44,
      minAzimuthAngle: -Infinity,
      maxAzimuthAngle: Infinity,
      cursorClassName: 'cursor-pointer',
    });

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPoint = new THREE.Vector3();

    let draggingInstanceId: string | null = null;
    let downX = 0;
    let downY = 0;
    let moved = false;

    const getNdc = (ev: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
      moved = false;
      getNdc(ev);
      raycaster.setFromCamera(pointerNdc, camera);

      const furnRoots = Array.from(furnitureMapRef.current.values());
      const hits = raycaster.intersectObjects(furnRoots, true);
      if (hits.length > 0) {
        let cur: THREE.Object3D | null = hits[0].object;
        while (cur && !cur.userData.instanceId) {
          cur = cur.parent;
        }
        if (cur?.userData.instanceId) {
          draggingInstanceId = String(cur.userData.instanceId);
          callbacksRef.current.onSelectFurniture(draggingInstanceId);
          controls.enabled = false;
        }
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 4) {
        moved = true;
      }
      if (!draggingInstanceId) return;
      getNdc(ev);
      raycaster.setFromCamera(pointerNdc, camera);
      if (raycaster.ray.intersectPlane(floorPlane, hitPoint)) {
        const clampedX = Math.max(-5.0, Math.min(5.0, hitPoint.x));
        const clampedZ = Math.max(-2.6, Math.min(2.8, hitPoint.z));
        const grp = furnitureMapRef.current.get(draggingInstanceId);
        if (grp) {
          grp.position.set(clampedX, 0, clampedZ);
        }
        if (selectionRingRef.current && selectedRef.current === draggingInstanceId) {
          selectionRingRef.current.position.set(clampedX, 0.015, clampedZ);
        }
      }
    };

    let clickSprint = false;
    let jumpStartPerf = 0;
    const keysDown = new Set<string>();

    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (isTyping(ev.target)) return;
      const k = ev.key.toLowerCase();
      if (ev.code === 'Space') {
        ev.preventDefault();
        const now = performance.now();
        if (now - jumpStartPerf > 540) {
          jumpStartPerf = now;
        }
        return;
      }
      if (k === 'shift') {
        keysDown.add('shift');
        return;
      }
      if (
        k === 'w' ||
        k === 'a' ||
        k === 's' ||
        k === 'd' ||
        k === 'arrowup' ||
        k === 'arrowdown' ||
        k === 'arrowleft' ||
        k === 'arrowright'
      ) {
        ev.preventDefault();
        keysDown.add(k);
      }
    };

    const onKeyUp = (ev: KeyboardEvent) => {
      keysDown.delete(ev.key.toLowerCase());
    };

    const onWindowBlur = () => {
      keysDown.clear();
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (draggingInstanceId) {
        const grp = furnitureMapRef.current.get(draggingInstanceId);
        if (grp && moved) {
          const px = worldToSuitePx(grp.position.x, grp.position.z);
          callbacksRef.current.onMoveFurniture(draggingInstanceId, px.x, px.y);
        } else if (grp && !moved && grp.userData.isMusicPlayer) {
          callbacksRef.current.onActivateMusicFurniture?.(draggingInstanceId);
        }
        draggingInstanceId = null;
        controls.enabled = true;
        return;
      }

      if (!moved && floorMeshRef.current) {
        getNdc(ev);
        raycaster.setFromCamera(pointerNdc, camera);
        const floorHit = raycaster.intersectObject(floorMeshRef.current, false);
        if (floorHit.length > 0) {
          const pt = floorHit[0].point;
          const clampedX = Math.max(-5.0, Math.min(5.0, pt.x));
          const clampedZ = Math.max(-2.5, Math.min(2.8, pt.z));
          clickSprint = ev.detail >= 2 || ev.shiftKey;
          targetAvatarWorldRef.current = { x: clampedX, z: clampedZ };
          const px = worldToSuitePx(clampedX, clampedZ);
          callbacksRef.current.onSelectFurniture(null);
          callbacksRef.current.onWalkAvatar(
            px.x,
            px.y,
            clampedX >= currentAvatarWorldRef.current.x
          );
        }
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);

    let lastSavedKeyboardSync = 0;

    const unregisterTick = three.registerFrameTick('suite-viewport', (dt, t) => {
      const assembly = avatarAssemblyRef.current;
      if (!assembly) return;

      const cur = currentAvatarWorldRef.current;
      const tgt = targetAvatarWorldRef.current;

      // Movimentação contínua por teclado WASD / Setas na Suíte 3D
      let kvx = 0;
      let kvz = 0;
      if (keysDown.has('a') || keysDown.has('arrowleft')) kvx -= 1;
      if (keysDown.has('d') || keysDown.has('arrowright')) kvx += 1;
      if (keysDown.has('w') || keysDown.has('arrowup')) kvz -= 1;
      if (keysDown.has('s') || keysDown.has('arrowdown')) kvz += 1;

      const isKeySprint = keysDown.has('shift');
      if (kvx !== 0 || kvz !== 0) {
        const mag = Math.hypot(kvx, kvz);
        const spd = isKeySprint ? 3.8 : 2.1;
        tgt.x = Math.max(-5.0, Math.min(5.0, cur.x + (kvx / mag) * spd * dt * 2.1));
        tgt.z = Math.max(-2.5, Math.min(2.8, cur.z + (kvz / mag) * spd * dt * 2.1));
        clickSprint = isKeySprint;
        if (t - lastSavedKeyboardSync > 0.35) {
          lastSavedKeyboardSync = t;
          const px = worldToSuitePx(tgt.x, tgt.z);
          callbacksRef.current.onWalkAvatar(px.x, px.y, kvx >= 0);
        }
      }

      const dx = tgt.x - cur.x;
      const dz = tgt.z - cur.z;
      const dist = Math.hypot(dx, dz);
      const isMoving = dist > 0.05;
      const sprinting = clickSprint || isKeySprint;

      if (dist > 0.01) {
        const lambda = sprinting ? 9.5 : 6.0;
        cur.x = THREE.MathUtils.damp(cur.x, tgt.x, lambda, dt);
        cur.z = THREE.MathUtils.damp(cur.z, tgt.z, lambda, dt);
        if (isMoving) {
          const targetRot = Math.atan2(dx, dz);
          const diff = Math.atan2(
            Math.sin(targetRot - cur.rotY),
            Math.cos(targetRot - cur.rotY),
          );
          cur.rotY += diff * Math.min(1, dt * 12);
        }
      } else {
        clickSprint = false;
      }

      let curY = 0;
      let isJumping = false;
      const jumpElapsed = performance.now() - jumpStartPerf;
      if (jumpStartPerf > 0 && jumpElapsed >= 0 && jumpElapsed < 560) {
        const u = jumpElapsed / 560;
        curY = 4 * 0.72 * u * (1 - u);
        isJumping = true;
      }

      assembly.rootGroup.position.set(cur.x, curY, cur.z);
      assembly.rootGroup.rotation.y = cur.rotY;

      const pose = isJumping
        ? 'jump'
        : isMoving
          ? sprinting
            ? 'run'
            : 'walk'
          : activeDanceIdRef.current
            ? activeDanceIdRef.current
            : 'idle';

      if (assembly.gltfResult?.mixer) {
        assembly.gltfResult.mixer.update(dt);
      } else if (assembly.proceduralRig) {
        updateAvatarPose(assembly.proceduralRig, pose, t);
      }
      animateAvatarCompanions(assembly.rootGroup, t);
      syncAvatarAssemblyTransforms(assembly);
    });

    return () => {
      unregisterTick();
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      controls.enabled = true;
      unmountViewport();
    };
  }, [
    three,
    three.isReady,
    avatarAssemblyRef,
    furnitureMapRef,
    floorMeshRef,
    selectionRingRef,
    currentAvatarWorldRef,
  ]);

  return (
    <div className="relative w-full h-[500px] rounded-2xl overflow-hidden border border-[#E5D7C6] bg-[#1C1917] select-none">
      <div ref={containerRef} className="w-full h-full" />
      <div className="absolute top-3 left-3 bg-[#1C1917]/90 text-amber-100 text-[11px] font-medium px-3 py-1.5 rounded-lg border border-white/15 pointer-events-none">
        Sala Pessoal 3D · WASD/Setas · Shift Correr · Espaço Pular · Clique em móveis de música p/ YouTube
      </div>
    </div>
  );
};
