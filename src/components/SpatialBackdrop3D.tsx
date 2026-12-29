import React, { useEffect, useRef } from 'react';

interface SpatialBackdrop3DProps {
  isActive?: boolean;
  isLiveVoice?: boolean;
  visionMode?: 'off' | 'camera' | 'screen';
}

interface StarParticle3D {
  x: number;
  y: number;
  z: number;
  size: number;
  tint: 'amber' | 'gold' | 'white';
  speed: number;
}

export const SpatialBackdrop3D: React.FC<SpatialBackdrop3DProps> = ({
  isActive = false,
  isLiveVoice = false,
  visionMode = 'off',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ isActive, isLiveVoice, visionMode });
  const pointerRef = useRef({ tx: 0, ty: 0, cx: 0, cy: 0 });

  useEffect(() => {
    stateRef.current = { isActive, isLiveVoice, visionMode };
  }, [isActive, isLiveVoice, visionMode]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      pointerRef.current.tx = Math.max(-1, Math.min(1, nx));
      pointerRef.current.ty = Math.max(-1, Math.min(1, ny));
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const particles: StarParticle3D[] = Array.from({ length: 120 }).map((_, i) => ({
      x: (Math.random() - 0.5) * 2400,
      y: (Math.random() - 0.5) * 1400,
      z: 100 + Math.random() * 1400,
      size: 0.9 + (i % 3) * 0.55,
      tint: i % 5 === 0 ? 'white' : i % 2 === 0 ? 'gold' : 'amber',
      speed: 1.4 + (i % 4) * 0.55,
    }));

    let width = 0;
    let height = 0;
    let dpr = 1;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
    };
    resize();
    window.addEventListener('resize', resize);

    let rafId = 0;
    let time = 0;
    let gridOffset = 0;

    const project3D = (x: number, y: number, z: number, cx: number, cy: number, fov = 560) => {
      const scale = fov / Math.max(40, fov + z);
      return {
        sx: cx + x * scale,
        sy: cy + y * scale,
        scale,
      };
    };

    const render = () => {
      const { isActive: active, isLiveVoice: live, visionMode: vMode } = stateRef.current;
      const energy = live ? 2.1 : active ? 1.75 : vMode !== 'off' ? 1.45 : 1.0;

      // Smooth pointer parallax interpolation
      pointerRef.current.cx += (pointerRef.current.tx - pointerRef.current.cx) * 0.05;
      pointerRef.current.cy += (pointerRef.current.ty - pointerRef.current.cy) * 0.05;

      const camX = pointerRef.current.cx * 48;
      const camY = pointerRef.current.cy * 28;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5 - camX * 0.5;
      const cy = height * 0.48 - camY * 0.5;

      // Ambient volumetric core glow
      const bgGlow = ctx.createRadialGradient(cx, cy, 20, cx, cy, Math.max(width, height) * 0.68);
      bgGlow.addColorStop(0, live ? 'rgba(255, 196, 48, 0.14)' : 'rgba(255, 176, 0, 0.09)');
      bgGlow.addColorStop(0.45, 'rgba(140, 94, 26, 0.04)');
      bgGlow.addColorStop(1, 'rgba(7, 8, 10, 0)');
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, 0, width, height);

      // 1. 3D Perspective Cyber-Grid Floor & Ceiling Horizon
      const horizonY = height * 0.5 - camY * 0.85;
      const floorDepthSteps = 14;
      const laneCount = 16;

      ctx.lineWidth = 1;
      for (const dir of [1, -1]) {
        const yEdge = dir > 0 ? height * 1.15 : -height * 0.15;
        // Converging perspective rays
        for (let i = -laneCount; i <= laneCount; i++) {
          const xBottom = cx + i * (width / 11) - camX * 1.6;
          const xHorizon = cx + i * 24;
          const alpha = Math.max(0.015, 0.09 - Math.abs(i) * 0.004);
          ctx.strokeStyle = `rgba(255, 176, 0, ${alpha})`;
          ctx.beginPath();
          ctx.moveTo(xHorizon, horizonY + dir * 24);
          ctx.lineTo(xBottom, yEdge);
          ctx.stroke();
        }

        // Animated scrolling horizontal depth lines
        for (let d = 0; d < floorDepthSteps; d++) {
          const rawT = (d / floorDepthSteps + gridOffset) % 1;
          const eased = Math.pow(rawT, 2.35);
          const yPos = horizonY + dir * (24 + eased * (Math.abs(yEdge - horizonY) - 24));
          const spreadHalf = 24 * laneCount + eased * width * 0.95;
          const alpha = eased * (dir > 0 ? 0.13 : 0.075);
          ctx.strokeStyle = `rgba(255, 196, 64, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(cx - spreadHalf, yPos);
          ctx.lineTo(cx + spreadHalf, yPos);
          ctx.stroke();
        }
      }

      // 2. Twin Tilted 3D Holographic Orbital Rings around the center axis
      const ringSpecs = [
        { radius: Math.min(width, height) * 0.36, tiltX: 1.05 + pointerRef.current.cy * 0.14, tiltY: 0.25 + pointerRef.current.cx * 0.12, speed: 0.28, dash: [14, 10], alpha: 0.18 },
        { radius: Math.min(width, height) * 0.44, tiltX: -0.92 + pointerRef.current.cy * 0.1, tiltY: -0.35 + pointerRef.current.cx * 0.1, speed: -0.2, dash: [6, 14], alpha: 0.14 },
      ];

      for (const ring of ringSpecs) {
        ctx.save();
        ctx.beginPath();
        const segs = 90;
        const rotZ = time * ring.speed * energy;
        const cosX = Math.cos(ring.tiltX);
        const sinX = Math.sin(ring.tiltX);
        const cosY = Math.cos(ring.tiltY);
        const sinY = Math.sin(ring.tiltY);

        for (let i = 0; i <= segs; i++) {
          const theta = (i / segs) * Math.PI * 2 + rotZ;
          const rx = Math.cos(theta) * ring.radius;
          const ry = Math.sin(theta) * ring.radius;
          const rz = 0;

          // Rotate around X then Y
          const y1 = ry * cosX - rz * sinX;
          const z1 = ry * sinX + rz * cosX;
          const x2 = rx * cosY + z1 * sinY;
          const z2 = -rx * sinY + z1 * cosY;

          const p = project3D(x2, y1, z2 + 120, cx, cy, 680);
          if (i === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.setLineDash(ring.dash);
        ctx.strokeStyle = `rgba(255, 213, 79, ${ring.alpha})`;
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();
      }

      // 3. Depth-sorted 3D Spatial Particles streaming smoothly toward viewer
      for (const p of particles) {
        if (!prefersReducedMotion) {
          p.z -= p.speed * energy;
          if (p.z < -420) {
            p.z = 1350;
            p.x = (Math.random() - 0.5) * 2400;
            p.y = (Math.random() - 0.5) * 1400;
          }
        }
        const proj = project3D(p.x - camX * 2.5, p.y - camY * 2.5, p.z, cx, cy, 520);
        if (proj.sx < -40 || proj.sx > width + 40 || proj.sy < -40 || proj.sy > height + 40) {
          continue;
        }
        const depthAlpha = Math.max(0.05, Math.min(0.75, (1400 - p.z) / 1500));
        const r = Math.max(0.6, p.size * proj.scale * 1.45);
        ctx.fillStyle =
          p.tint === 'white'
            ? `rgba(245, 242, 235, ${depthAlpha * 0.85})`
            : p.tint === 'gold'
            ? `rgba(255, 213, 79, ${depthAlpha})`
            : `rgba(255, 176, 0, ${depthAlpha})`;
        ctx.beginPath();
        ctx.arc(proj.sx, proj.sy, r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!prefersReducedMotion) {
        time += 0.016;
        gridOffset = (gridOffset + 0.0022 * energy) % 1;
        rafId = requestAnimationFrame(render);
      }
    };

    render();
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-0"
    />
  );
};
