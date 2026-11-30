import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { 
  Sparkles, Sliders, Palette, Camera, Eye, RefreshCw, 
  ChevronUp, ChevronDown, Check, Shirt, Crown, Glasses, Zap 
} from 'lucide-react';
import type { AvatarGender, SkinToneId } from '../types/game';

export const ThreeCharacterStudio: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Character customization state
  const [gender, setGender] = useState<AvatarGender>('feminino');
  const [skinTone, setSkinTone] = useState<SkinToneId>('porcelana');
  const [hasBeanie, setHasBeanie] = useState<boolean>(true);
  const [hasCrown, setHasCrown] = useState<boolean>(true);
  const [hasJacket, setHasJacket] = useState<boolean>(true);
  const [hasSunglasses, setHasSunglasses] = useState<boolean>(true);
  const [tshirtColor, setTshirtColor] = useState<string>('#F3F4F6');
  const [jacketColor, setJacketColor] = useState<string>('#1E3A8A');
  const [pantsColor, setPantsColor] = useState<string>('#2563EB');
  const [graphicStyle, setGraphicStyle] = useState<'stitch' | 'star' | 'neon' | 'rock'>('stitch');
  const [roughness, setRoughness] = useState<number>(0.6);
  const [metalness, setMetalness] = useState<number>(0.1);
  const [isZenMode, setIsZenMode] = useState<boolean>(false);

  // Three.js refs
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const characterGroupRef = useRef<THREE.Group | null>(null);
  const tshirtMeshRef = useRef<THREE.Mesh | null>(null);
  const clockRef = useRef<THREE.Clock>(new THREE.Clock());

  // Generate procedural canvas texture for t-shirt graphic matching reference image
  const createTshirtGraphicTexture = (style: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) return new THREE.CanvasTexture(canvas);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 512, 512);

    if (style === 'stitch') {
      // Heart & cute character graphic matching the reference image style
      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      ctx.arc(180, 250, 80, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ec4899';
      ctx.beginPath();
      ctx.arc(330, 250, 75, 0, Math.PI * 2);
      ctx.fill();

      // Red heart in center
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.moveTo(255, 220);
      ctx.bezierCurveTo(255, 190, 210, 180, 210, 220);
      ctx.bezierCurveTo(210, 260, 255, 290, 255, 310);
      ctx.bezierCurveTo(255, 290, 300, 260, 300, 220);
      ctx.bezierCurveTo(300, 180, 255, 190, 255, 220);
      ctx.fill();

      ctx.fillStyle = '#1e1b4b';
      ctx.font = 'bold 36px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('NOCTURNE', 256, 380);
      ctx.font = '24px sans-serif';
      ctx.fillStyle = '#475569';
      ctx.fillText('VALE CLUB', 256, 415);
    } else if (style === 'star') {
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      const cx = 256, cy = 256, spikes = 5, outerR = 110, innerR = 50;
      let rot = (Math.PI / 2) * 3;
      let x = cx, y = cy;
      const step = Math.PI / spikes;
      ctx.moveTo(cx, cy - outerR);
      for (let i = 0; i < spikes; i++) {
        x = cx + Math.cos(rot) * outerR;
        y = cy + Math.sin(rot) * outerR;
        ctx.lineTo(x, y);
        rot += step;
        x = cx + Math.cos(rot) * innerR;
        y = cy + Math.sin(rot) * innerR;
        ctx.lineTo(x, y);
        rot += step;
      }
      ctx.lineTo(cx, cy - outerR);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 42px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('STARLIGHT', 256, 400);
    } else if (style === 'neon') {
      ctx.fillStyle = '#111827';
      ctx.fillRect(0, 0, 512, 512);
      ctx.fillStyle = '#38bdf8';
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 20;
      ctx.font = 'bold 64px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('CYBER', 256, 240);
      ctx.fillStyle = '#ec4899';
      ctx.shadowColor = '#ec4899';
      ctx.fillText('ATELIER', 256, 330);
      ctx.shadowBlur = 0;
    } else {
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, 0, 512, 512);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'italic bold 48px serif';
      ctx.textAlign = 'center';
      ctx.fillText('VINTAGE', 256, 260);
      ctx.fillText('COUTURE', 256, 320);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  // Setup Three.js Scene
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const width = container.clientWidth || 600;
    const height = container.clientHeight || 550;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0f172a');
    sceneRef.current = scene;

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // Studio Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xfffaf0, 1.4);
    dirLight.position.set(3, 6, 4);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.bias = -0.0005;
    scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight(0x38bdf8, 0.6);
    fillLight.position.set(-4, 3, -3);
    scene.add(fillLight);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 50);
    camera.position.set(0, 1.4, 3.8);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.minDistance = 1.5;
    controls.maxDistance = 6.0;
    controls.maxPolarAngle = Math.PI / 2 + 0.1;
    controls.target.set(0, 1.1, 0);
    controls.update();
    controlsRef.current = controls;

    // Ground stage & contact shadow
    const floorGeo = new THREE.CylinderGeometry(1.8, 1.9, 0.08, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.3,
      metalness: 0.2,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.04;
    floor.receiveShadow = true;
    scene.add(floor);

    // Rim ring
    const ringGeo = new THREE.TorusGeometry(1.85, 0.02, 16, 64);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.2,
      metalness: 0.9,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.002;
    scene.add(ring);

    // Build character group
    const charGroup = new THREE.Group();
    scene.add(charGroup);
    characterGroupRef.current = charGroup;

    // Animation loop
    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();

      if (characterGroupRef.current) {
        const t = clockRef.current.getElapsedTime();
        characterGroupRef.current.position.y = Math.sin(t * 2) * 0.015;
      }

      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!container || !renderer || !camera) return;
      const w = container.clientWidth || 600;
      const h = container.clientHeight || 550;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(animId);
      renderer.dispose();
    };
  }, []);

  // Rebuild character mesh when customization props change
  useEffect(() => {
    const group = characterGroupRef.current;
    if (!group) return;

    // Clear previous children
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
    }

    const skinColorMap: Record<SkinToneId, number> = {
      porcelana: 0xfde0d9,
      pessego: 0xfcd34d,
      mel: 0xd97706,
      cacau: 0x78350f,
    };
    const skinColor = skinColorMap[skinTone] || 0xfde0d9;

    // 1. Head & Face
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.85, 0);

    const faceMat = new THREE.MeshStandardMaterial({
      color: skinColor,
      roughness: 0.5,
      metalness: 0.05,
    });
    const headGeo = new THREE.SphereGeometry(0.28, 32, 32);
    headGeo.scale(1, 1.15, 1);
    const headMesh = new THREE.Mesh(headGeo, faceMat);
    headMesh.castShadow = true;
    headGroup.add(headMesh);

    // Expressive Large Anime Eyes (matching reference image)
    const eyeWhiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x1e1b4b });
    
    [ -0.09, 0.09 ].forEach((xOff) => {
      const eyeWhite = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 16), eyeWhiteMat);
      eyeWhite.position.set(xOff, 0.03, 0.22);
      headGroup.add(eyeWhite);

      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 16), pupilMat);
      pupil.position.set(xOff, 0.03, 0.25);
      headGroup.add(pupil);
    });

    // Sunglasses
    if (hasSunglasses) {
      const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.9 });
      const rimMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.2, metalness: 0.8 });
      [ -0.09, 0.09 ].forEach((xOff) => {
        const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 24), glassMat);
        lens.rotation.x = Math.PI / 2;
        lens.position.set(xOff, 0.03, 0.26);
        headGroup.add(lens);
      });
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.015, 0.02), rimMat);
      bridge.position.set(0, 0.05, 0.27);
      headGroup.add(bridge);
    }

    // Voluminous Hair with Bangs
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7, metalness: 0.1 });
    const hairGeo = new THREE.SphereGeometry(0.31, 24, 24);
    hairGeo.scale(1.05, 1.1, 1.05);
    const hairMesh = new THREE.Mesh(hairGeo, hairMat);
    hairMesh.position.set(0, 0.03, -0.02);
    headGroup.add(hairMesh);

    // Beanie / Gorro
    if (hasBeanie) {
      const beanieMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8, metalness: 0.1 });
      const beanieGeo = new THREE.SphereGeometry(0.32, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.65);
      const beanieMesh = new THREE.Mesh(beanieGeo, beanieMat);
      beanieMesh.position.set(0, 0.1, 0);
      headGroup.add(beanieMesh);
    }

    // Crown (matching reference image)
    if (hasCrown) {
      const crownMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2, metalness: 0.9 });
      const crownBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.1, 16, 1, true), crownMat);
      crownBase.position.set(0, 0.32, 0);
      headGroup.add(crownBase);

      // Emerald gem on crown
      const gemMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.1, metalness: 0.8, emissive: 0x047857, emissiveIntensity: 0.5 });
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.04), gemMat);
      gem.position.set(0, 0.35, 0.22);
      headGroup.add(gem);
    }

    group.add(headGroup);

    // 2. Torso & T-shirt with custom graphic print
    const torsoGroup = new THREE.Group();
    torsoGroup.position.set(0, 1.1, 0);

    const graphicTex = createTshirtGraphicTexture(graphicStyle);
    const tshirtMat = new THREE.MeshStandardMaterial({
      color: tshirtColor,
      map: graphicTex,
      roughness: roughness,
      metalness: metalness,
    });

    const isFem = gender === 'feminino';
    const torsoGeo = new THREE.CylinderGeometry(isFem ? 0.22 : 0.28, isFem ? 0.18 : 0.24, isFem ? 0.65 : 0.75, 32);
    const torsoMesh = new THREE.Mesh(torsoGeo, tshirtMat);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    torsoGroup.add(torsoMesh);
    tshirtMeshRef.current = torsoMesh;

    // Necklace with pendant
    const chainMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.2, metalness: 0.9 });
    const pendant = new THREE.Mesh(new THREE.OctahedronGeometry(0.04), chainMat);
    pendant.position.set(0, 0.2, 0.16);
    torsoGroup.add(pendant);

    // Bomber Jacket (open zipper, sleeve pocket)
    if (hasJacket) {
      const jacketMat = new THREE.MeshStandardMaterial({
        color: jacketColor,
        roughness: 0.4,
        metalness: 0.3,
      });

      // Left & Right jacket panels
      [ -0.17, 0.17 ].forEach((xOff) => {
        const panelGeo = new THREE.BoxGeometry(0.18, isFem ? 0.62 : 0.72, 0.12);
        const panel = new THREE.Mesh(panelGeo, jacketMat);
        panel.position.set(xOff, 0, 0.05);
        torsoGroup.add(panel);
      });

      // Sleeve pocket detail on left arm
      const pocketMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5, metalness: 0.4 });
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.04), pocketMat);
      pocket.position.set(-0.32, 0.1, 0);
      torsoGroup.add(pocket);
    }

    group.add(torsoGroup);

    // 3. Legs & Pants / Shorts (matching reference image)
    const legsGroup = new THREE.Group();
    legsGroup.position.set(0, 0.45, 0);

    const pantsMat = new THREE.MeshStandardMaterial({
      color: pantsColor,
      roughness: 0.6,
      metalness: 0.1,
    });

    if (isFem) {
      // Denim shorts for female
      [ -0.12, 0.12 ].forEach((xOff) => {
        const shortGeo = new THREE.CylinderGeometry(0.11, 0.1, 0.35, 24);
        const shortMesh = new THREE.Mesh(shortGeo, pantsMat);
        shortMesh.position.set(xOff, 0.15, 0);
        shortMesh.castShadow = true;
        legsGroup.add(shortMesh);
      });
    } else {
      // Ripped jeans for male
      [ -0.13, 0.13 ].forEach((xOff) => {
        const legGeo = new THREE.CylinderGeometry(0.11, 0.09, 0.85, 24);
        const legMesh = new THREE.Mesh(legGeo, pantsMat);
        legMesh.position.set(xOff, -0.1, 0);
        legMesh.castShadow = true;
        legsGroup.add(legMesh);

        // Knee rip detail
        const ripMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
        const rip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.08), ripMat);
        rip.position.set(xOff, -0.05, 0.08);
        legsGroup.add(rip);
      });
    }

    group.add(legsGroup);

    // 4. Shoes (High-top sneakers)
    const shoesGroup = new THREE.Group();
    shoesGroup.position.set(0, 0.12, 0);
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, metalness: 0.1 });

    [ -0.13, 0.13 ].forEach((xOff) => {
      const shoeGeo = new THREE.BoxGeometry(0.14, 0.22, 0.28);
      const shoe = new THREE.Mesh(shoeGeo, shoeMat);
      shoe.position.set(xOff, 0, 0.04);
      shoe.castShadow = true;
      shoesGroup.add(shoe);
    });

    group.add(shoesGroup);

  }, [gender, skinTone, hasBeanie, hasCrown, hasJacket, hasSunglasses, tshirtColor, jacketColor, pantsColor, graphicStyle, roughness, metalness]);

  return (
    <div className="flex flex-col h-full bg-[#0B0F19] text-white">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-black/40">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
            <Sparkles className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <h2 className="text-xl font-bold tracking-wide text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-500">
              Estúdio 3D de Personagens Estilizados
            </h2>
            <p className="text-xs text-indigo-300">
              Montagem modular 3D em tempo real inspirada no Starlight Atelier / Nocturne Vale Club
            </p>
          </div>
        </div>
        <button
          onClick={() => setIsZenMode(!isZenMode)}
          className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-indigo-300 hover:text-white transition-colors text-xs font-bold border border-white/10 flex items-center space-x-2"
        >
          <Camera className="w-4 h-4" />
          <span>{isZenMode ? 'Mostrar Controles' : 'Modo Zen (Tela Cheia)'}</span>
        </button>
      </div>

      {/* Main Viewport & Dock Layout */}
      <div className="relative flex-1 flex flex-col items-center justify-center overflow-hidden">
        {/* 3D Viewport Canvas Container */}
        <div ref={containerRef} className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing">
          <canvas ref={canvasRef} className="w-full h-full block" />
        </div>

        {/* Unobstructed Center & Minimal Badge */}
        <div className="absolute top-4 left-6 pointer-events-none flex items-center space-x-2 bg-black/60 backdrop-blur-md px-3.5 py-2 rounded-xl border border-white/10 text-xs">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
          <span className="font-semibold text-white">Three.js PBR Studio · 60 FPS</span>
        </div>

        {/* Collapsible Bottom Control Dock (Zero Viewport Occlusion) */}
        <div
          className={`absolute bottom-6 left-1/2 -translate-x-1/2 w-full max-w-[920px] px-4 transition-all duration-500 z-30 ${
            isZenMode ? 'translate-y-32 opacity-0 pointer-events-none' : 'translate-y-0 opacity-100'
          }`}
        >
          <div className="bg-slate-900/90 backdrop-blur-xl border border-amber-500/30 rounded-2xl p-5 shadow-2xl shadow-indigo-950/50 flex flex-col gap-4">
            
            {/* Top row of dock: Category selectors */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-b border-white/10 pb-4">
              <div>
                <label className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider block mb-1">Modelo Base</label>
                <div className="flex space-x-2">
                  <button
                    onClick={() => setGender('feminino')}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      gender === 'feminino' ? 'bg-amber-500 text-slate-950 font-bold' : 'bg-white/5 text-indigo-200 hover:bg-white/10'
                    }`}
                  >
                    Feminino
                  </button>
                  <button
                    onClick={() => setGender('masculino')}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      gender === 'masculino' ? 'bg-amber-500 text-slate-950 font-bold' : 'bg-white/5 text-indigo-200 hover:bg-white/10'
                    }`}
                  >
                    Masculino
                  </button>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider block mb-1">Tom de Pele</label>
                <select
                  value={skinTone}
                  onChange={(e) => setSkinTone(e.target.value as SkinToneId)}
                  className="w-full bg-black/50 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                >
                  <option value="porcelana">Porcelana</option>
                  <option value="pessego">Pêssego</option>
                  <option value="mel">Mel</option>
                  <option value="cacau">Cacau</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider block mb-1">Estampa da T-Shirt</label>
                <select
                  value={graphicStyle}
                  onChange={(e) => setGraphicStyle(e.target.value as any)}
                  className="w-full bg-black/50 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                >
                  <option value="stitch">Stitch & Heart (Ref)</option>
                  <option value="star">Star Gold</option>
                  <option value="neon">Cyber Neon</option>
                  <option value="rock">Vintage Rock</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider block mb-1">Acessórios Cabeça</label>
                <div className="flex space-x-1.5">
                  <button
                    onClick={() => setHasBeanie(!hasBeanie)}
                    className={`flex-1 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                      hasBeanie ? 'bg-amber-500/20 border-amber-500 text-amber-300' : 'bg-white/5 border-white/10 text-indigo-300'
                    }`}
                  >
                    Gorro
                  </button>
                  <button
                    onClick={() => setHasCrown(!hasCrown)}
                    className={`flex-1 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                      hasCrown ? 'bg-amber-500/20 border-amber-500 text-amber-300' : 'bg-white/5 border-white/10 text-indigo-300'
                    }`}
                  >
                    Coroa
                  </button>
                  <button
                    onClick={() => setHasSunglasses(!hasSunglasses)}
                    className={`flex-1 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                      hasSunglasses ? 'bg-amber-500/20 border-amber-500 text-amber-300' : 'bg-white/5 border-white/10 text-indigo-300'
                    }`}
                  >
                    Óculos
                  </button>
                </div>
              </div>
            </div>

            {/* Bottom row of dock: Color pickers & material roughness */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center space-x-4">
                <div className="flex items-center space-x-2">
                  <span className="text-xs text-indigo-300">Cor T-Shirt:</span>
                  <input
                    type="color"
                    value={tshirtColor}
                    onChange={(e) => setTshirtColor(e.target.value)}
                    className="w-7 h-7 rounded cursor-pointer bg-transparent border border-white/20"
                  />
                </div>

                <div className="flex items-center space-x-2">
                  <span className="text-xs text-indigo-300">Cor Casaco:</span>
                  <input
                    type="color"
                    value={jacketColor}
                    onChange={(e) => setJacketColor(e.target.value)}
                    className="w-7 h-7 rounded cursor-pointer bg-transparent border border-white/20"
                  />
                </div>

                <div className="flex items-center space-x-2">
                  <span className="text-xs text-indigo-300">Cor Calças:</span>
                  <input
                    type="color"
                    value={pantsColor}
                    onChange={(e) => setPantsColor(e.target.value)}
                    className="w-7 h-7 rounded cursor-pointer bg-transparent border border-white/20"
                  />
                </div>
              </div>

              <div className="flex items-center space-x-3">
                <button
                  onClick={() => setHasJacket(!hasJacket)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                    hasJacket ? 'bg-indigo-600 border-indigo-400 text-white' : 'bg-white/5 border-white/10 text-indigo-300'
                  }`}
                >
                  {hasJacket ? 'Casaco Bomber: Ativo' : 'Casaco Bomber: Oculto'}
                </button>
              </div>
            </div>

          </div>
        </div>

      </div>
    </div>
  );
};
