'use client';

import { useEffect, useRef } from 'react';

export type InkScene = 'lobby' | 'ferry' | 'phone' | 'bus' | 'borrow' | 'overtime';

interface InkBackgroundCanvasProps {
  scene: InkScene;
}

interface FloatingGlyph {
  char: string;
  side: 'left' | 'right';
  offsetRatio: number;
  y: number;
  speed: number;
  size: number;
  driftPhase: number;
  driftAmp: number;
  maxAlpha: number;
  rotation: number;
}

interface OarRipple {
  x: number;
  y: number;
  rx: number;
  maxRx: number;
  alpha: number;
  speed: number;
}

interface SignalRing {
  r: number;
  maxR: number;
  alpha: number;
  speed: number;
}

interface StaticLine {
  y: number;
  width: number;
  phase: number;
  speed: number;
  alpha: number;
}

interface TunnelBand {
  z: number;
  speed: number;
}

interface InkBlock {
  side: 'left' | 'right';
  offsetRatio: number;
  y: number;
  size: number;
  speed: number;
  phase: number;
  filled: boolean;
  char?: string;
  alpha: number;
}

const LOBBY_GLYPHS = [
  '言', '搖', '心', '默', '問', '諾', '渡', '燈',
  '詞', '止', '川', '影', '遲', '疑', '真', '偽',
  '聲', '隙', '潮', '留', '停', '回', '暗', '光',
];

function createLobbyGlyphs(width: number, height: number): FloatingGlyph[] {
  const isNarrow = width < 640;
  return LOBBY_GLYPHS.map((char, index) => {
    const side: 'left' | 'right' = index % 2 === 0 ? 'left' : 'right';
    const slot = Math.floor(index / 2);
    return {
      char,
      side,
      offsetRatio: 0.025 + ((slot * 41 + index * 13) % 17) / 100,
      y: ((slot * 0.618 + index * 0.13) % 1) * Math.max(height, 760),
      speed: 7 + (index % 5) * 2.8,
      size: isNarrow ? 26 + (index % 5) * 11 : 30 + (index % 6) * 14,
      driftPhase: index * 1.43,
      driftAmp: 6 + (index % 4) * 5,
      maxAlpha: 0.032 + (index % 4) * 0.011,
      rotation: ((index % 7) - 3) * 0.028,
    };
  });
}

function createLobbyBlocks(height: number): InkBlock[] {
  const sealChars = ['言', '止', '川', '默', '疑', '問', '燈', '心'];
  return Array.from({ length: 12 }, (_, i) => ({
    side: i % 2 === 0 ? 'left' : 'right',
    offsetRatio: 0.02 + ((i * 31 + 7) % 18) / 100,
    y: ((i + 0.35) / 12) * Math.max(height, 740),
    size: 16 + (i % 4) * 10,
    speed: 6 + (i % 4) * 2.4,
    phase: i * 1.12,
    filled: i % 3 !== 0,
    char: i % 2 === 0 ? sealChars[i % sealChars.length] : undefined,
    alpha: i % 3 === 0 ? 0.055 : 0.028 + (i % 3) * 0.008,
  }));
}

function createStaticLines(height: number): StaticLine[] {
  const count = 16;
  return Array.from({ length: count }, (_, i) => ({
    y: (i / count) * height + 24,
    width: 36 + ((i * 29) % 110),
    phase: i * 0.9,
    speed: 1.8 + (i % 5) * 0.65,
    alpha: 0.05 + (i % 4) * 0.018,
  }));
}

export default function InkBackgroundCanvas({ scene }: InkBackgroundCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<InkScene>(scene);

  useEffect(() => {
    sceneRef.current = scene;
  }, [scene]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    let glyphs = createLobbyGlyphs(width, height);
    let blocks = createLobbyBlocks(height);
    let staticLines = createStaticLines(height);
    let oarRipples: OarRipple[] = [];
    let signalRings: SignalRing[] = [
      { r: 40, maxR: 380, alpha: 0.09, speed: 24 },
      { r: 170, maxR: 380, alpha: 0.09, speed: 24 },
      { r: 295, maxR: 380, alpha: 0.09, speed: 24 },
    ];
    let tunnelBands: TunnelBand[] = Array.from({ length: 6 }, (_, i) => ({
      z: (i + 1) / 6,
      speed: 0.095,
    }));

    let nextRippleTimer = 1.1;
    let flowOffset = 0;
    let elapsed = 0;
    let lastTs = performance.now();
    let rafId = 0;

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas!.width = Math.floor(width * dpr);
      canvas!.height = Math.floor(height * dpr);
      canvas!.style.width = `${width}px`;
      canvas!.style.height = `${height}px`;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      glyphs = createLobbyGlyphs(width, height);
      blocks = createLobbyBlocks(height);
      staticLines = createStaticLines(height);
      if (reducedMotion) {
        renderFrame(false);
      }
    }

    function drawLobby(dt: number, animate: boolean) {
      ctx!.save();
      ctx!.textAlign = 'center';
      ctx!.textBaseline = 'middle';
      const inkBase = '20, 20, 20';

      // Drifting ethereal ink seal blocks (字塊) along both margins.
      for (const b of blocks) {
        if (animate) {
          b.y -= b.speed * dt;
          if (b.y < -b.size * 2) {
            b.y = height + b.size * 1.5;
          }
        }
        const progress = Math.max(0, Math.min(1, b.y / Math.max(height, 1)));
        const verticalFade = Math.sin(progress * Math.PI);
        const breathe = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(elapsed * 0.45 + b.phase));
        const alpha = b.alpha * verticalFade * breathe;
        if (alpha <= 0.003) continue;

        const baseX =
          b.side === 'left'
            ? Math.max(18, width * b.offsetRatio)
            : Math.min(width - 18, width * (1 - b.offsetRatio));
        const x = baseX + Math.sin(elapsed * 0.3 + b.phase) * 7;

        ctx!.save();
        ctx!.translate(x, b.y);
        if (b.filled) {
          ctx!.fillStyle = `rgba(${inkBase}, ${alpha.toFixed(4)})`;
          ctx!.fillRect(-b.size / 2, -b.size / 2, b.size, b.size);
          if (b.char && b.size >= 22) {
            ctx!.fillStyle = `rgba(248, 248, 246, ${(alpha * 2.2).toFixed(4)})`;
            ctx!.font = `400 ${Math.floor(b.size * 0.62)}px "LXGW WenKai TC", "Kaiti TC", serif`;
            ctx!.fillText(b.char, 0, 1);
          }
        } else {
          ctx!.strokeStyle = `rgba(${inkBase}, ${alpha.toFixed(4)})`;
          ctx!.lineWidth = 0.85;
          ctx!.strokeRect(-b.size / 2, -b.size / 2, b.size, b.size);
          if (b.char && b.size >= 20) {
            ctx!.fillStyle = `rgba(${inkBase}, ${(alpha * 1.1).toFixed(4)})`;
            ctx!.font = `400 ${Math.floor(b.size * 0.6)}px "LXGW WenKai TC", "Kaiti TC", serif`;
            ctx!.fillText(b.char, 0, 1);
          }
        }
        ctx!.restore();
      }

      // Faint floating calligraphy glyphs that subtly breathe in and dissolve out (若隱若現).
      for (const g of glyphs) {
        if (animate) {
          g.y -= g.speed * dt;
          if (g.y < -g.size * 1.4) {
            g.y = height + g.size * 1.2;
          }
        }

        const progress = Math.max(0, Math.min(1, g.y / Math.max(height, 1)));
        const verticalFade = Math.pow(Math.sin(progress * Math.PI), 0.9);
        const breathe =
          0.25 + 0.75 * (0.5 + 0.5 * Math.sin(elapsed * 0.55 + g.driftPhase));
        const alpha = g.maxAlpha * verticalFade * breathe;
        if (alpha <= 0.003) continue;

        const edgeX =
          g.side === 'left'
            ? Math.max(26, width * g.offsetRatio)
            : Math.min(width - 26, width * (1 - g.offsetRatio));
        const swayX = Math.sin(elapsed * 0.35 + g.driftPhase) * g.driftAmp;
        const x = edgeX + swayX;

        const bleed = (1 - verticalFade) * 8 + 1.5;
        ctx!.save();
        ctx!.translate(x, g.y);
        ctx!.rotate(g.rotation + Math.sin(elapsed * 0.22 + g.driftPhase) * 0.025);
        ctx!.font = `400 ${g.size}px "LXGW WenKai TC", "Kaiti TC", "STKaiti", serif`;

        ctx!.fillStyle = `rgba(${inkBase}, ${(alpha * 0.36).toFixed(4)})`;
        ctx!.fillText(g.char, -bleed * 0.5, 0);
        ctx!.fillText(g.char, bleed * 0.5, 0);

        ctx!.fillStyle = `rgba(${inkBase}, ${(alpha * 0.7).toFixed(4)})`;
        ctx!.fillText(g.char, 0, 0);
        ctx!.restore();
      }
      ctx!.restore();
    }

    function drawFerry(dt: number, animate: boolean) {
      if (animate) {
        flowOffset = (flowOffset + dt * 26) % 90;
        nextRippleTimer -= dt;
        if (nextRippleTimer <= 0 && oarRipples.length < 6) {
          const isLeft = Math.random() < 0.5;
          const x = isLeft
            ? Math.max(30, width * (0.06 + Math.random() * 0.14))
            : Math.min(width - 30, width * (0.8 + Math.random() * 0.14));
          oarRipples.push({
            x,
            y: height * (0.18 + Math.random() * 0.66),
            rx: 12,
            maxRx: 78 + Math.random() * 58,
            alpha: 0.095,
            speed: 19 + Math.random() * 10,
          });
          nextRippleTimer = 2.1 + Math.random() * 2.2;
        }
      }

      ctx!.save();
      ctx!.lineWidth = 1;

      // Flowing vertical-drifting ink river ripples hugging both margins.
      const bandWidth = Math.min(260, width * 0.24);
      const spacing = 45;
      const linesCount = Math.ceil(height / spacing) + 3;

      for (const side of ['left', 'right'] as const) {
        for (let i = -1; i < linesCount; i += 1) {
          const baseY = i * spacing + flowOffset;
          const edgeFade = Math.sin((baseY / Math.max(height, 1)) * Math.PI);
          const alpha = 0.038 + Math.max(0, edgeFade) * 0.036;
          ctx!.strokeStyle = `rgba(20, 20, 20, ${alpha.toFixed(4)})`;
          ctx!.beginPath();

          const segments = 14;
          for (let s = 0; s <= segments; s += 1) {
            const t = s / segments;
            const x =
              side === 'left'
                ? t * bandWidth
                : width - t * bandWidth;
            const wave =
              Math.sin(t * 5.2 + elapsed * 0.65 + i * 0.7) * 5.5 +
              Math.cos(t * 2.8 - elapsed * 0.4 + i * 0.4) * 3;
            const y = baseY + wave;
            if (s === 0) ctx!.moveTo(x, y);
            else ctx!.lineTo(x, y);
          }
          ctx!.stroke();
        }
      }

      // Occasional expanding elliptical oar ripples along the banks.
      const nextRipples: OarRipple[] = [];
      for (const r of oarRipples) {
        if (animate) {
          r.rx += r.speed * dt;
        }
        const life = 1 - r.rx / r.maxRx;
        if (life <= 0.02) continue;

        const strokeAlpha = r.alpha * life;
        ctx!.strokeStyle = `rgba(20, 20, 20, ${strokeAlpha.toFixed(4)})`;
        ctx!.beginPath();
        ctx!.ellipse(r.x, r.y, r.rx, r.rx * 0.34, 0, 0, Math.PI * 2);
        ctx!.stroke();

        if (r.rx > 28) {
          ctx!.strokeStyle = `rgba(20, 20, 20, ${(strokeAlpha * 0.55).toFixed(4)})`;
          ctx!.beginPath();
          ctx!.ellipse(r.x, r.y, r.rx * 0.64, r.rx * 0.22, 0, 0, Math.PI * 2);
          ctx!.stroke();
        }

        nextRipples.push(r);
      }
      oarRipples = nextRipples;
      ctx!.restore();
    }

    function drawPhone(dt: number, animate: boolean) {
      ctx!.save();
      const originX = width * 0.94;
      const originY = height * 0.1;
      const maxRadius = Math.max(280, Math.min(width, height) * 0.55);

      ctx!.lineWidth = 1;
      for (const ring of signalRings) {
        ring.maxR = maxRadius;
        if (animate) {
          ring.r += ring.speed * dt;
          if (ring.r > ring.maxR) {
            ring.r = 16;
          }
        }
        const life = 1 - ring.r / ring.maxR;
        const alpha = 0.095 * Math.sin(life * Math.PI);
        if (alpha <= 0.003) continue;

        ctx!.strokeStyle = `rgba(20, 20, 20, ${alpha.toFixed(4)})`;
        ctx!.beginPath();
        ctx!.arc(originX, originY, ring.r, Math.PI * 0.48, Math.PI * 1.15);
        ctx!.stroke();
      }

      // Faint subtle vibrating horizontal static ink lines along the left margin.
      for (let i = 0; i < staticLines.length; i += 1) {
        const line = staticLines[i];
        const wobble = animate
          ? Math.sin(elapsed * line.speed + line.phase) * 2.2
          : 0;
        const stretch = animate
          ? Math.sin(elapsed * (line.speed * 0.6) + line.phase * 1.7) * 18
          : 0;
        const len = Math.max(20, Math.min(width * 0.2, line.width + stretch));
        const y = line.y + wobble;

        const grad = ctx!.createLinearGradient(0, y, len, y);
        grad.addColorStop(0, `rgba(20, 20, 20, ${line.alpha.toFixed(4)})`);
        grad.addColorStop(1, 'rgba(20, 20, 20, 0)');
        ctx!.strokeStyle = grad;
        ctx!.lineWidth = i % 5 === 0 ? 1.4 : 0.9;
        ctx!.beginPath();
        ctx!.moveTo(0, y);
        ctx!.lineTo(len, y);
        ctx!.stroke();
      }

      ctx!.restore();
    }

    function drawBus(dt: number, animate: boolean) {
      ctx!.save();
      const centerX = width * 0.5;
      const horizonY = height * 0.42;

      // Subtle vertical-perspective tunnel wall shadow rails along both outer edges.
      const leftRailTop = width * 0.22;
      const rightRailTop = width * 0.78;

      ctx!.strokeStyle = 'rgba(20, 20, 20, 0.055)';
      ctx!.lineWidth = 1;
      for (const offset of [0, 32, 68]) {
        ctx!.beginPath();
        ctx!.moveTo(Math.max(0, leftRailTop - offset), 0);
        ctx!.lineTo(Math.max(0, 12 + offset * 0.6), height);
        ctx!.stroke();

        ctx!.beginPath();
        ctx!.moveTo(Math.min(width, rightRailTop + offset), 0);
        ctx!.lineTo(Math.min(width, width - 12 - offset * 0.6), height);
        ctx!.stroke();
      }

      // Sweeping overhead tunnel light bands (faint translucent ink bands passing outward/downward).
      for (const band of tunnelBands) {
        if (animate) {
          band.z += band.speed * dt;
          if (band.z > 1.05) band.z -= 1.05;
        }
        const depth = Math.pow(Math.max(0.01, band.z), 1.9);
        const y = horizonY - (1 - depth) * height * 0.48 + depth * height * 0.62;
        const alpha = 0.055 * Math.sin(Math.min(1, band.z) * Math.PI);
        if (alpha <= 0.004) continue;

        const halfW = Math.min(width * 0.48, 80 + depth * width * 0.44);
        const thickness = 2 + depth * 6;

        // Left & right side streaks leave the center reading column airy and calm.
        const segLen = Math.min(150, halfW * 0.34);
        ctx!.fillStyle = `rgba(20, 20, 20, ${alpha.toFixed(4)})`;
        ctx!.fillRect(centerX - halfW, y, segLen, thickness);
        ctx!.fillRect(centerX + halfW - segLen, y, segLen, thickness);

        // Very faint overhead crossbar shadow.
        ctx!.fillStyle = `rgba(20, 20, 20, ${(alpha * 0.35).toFixed(4)})`;
        ctx!.fillRect(centerX - halfW * 0.42, Math.max(0, y - height * 0.24), halfW * 0.84, Math.max(1, thickness * 0.45));
      }

      ctx!.restore();
    }

    function drawBorrow(dt: number, animate: boolean) {
      ctx!.save();

      // Faint rising tea-smoke curves hugging both outer edges.
      const plumeCount = 6;
      for (let i = 0; i < plumeCount; i += 1) {
        const isLeft = i % 2 === 0;
        const baseOffset = 0.06 + (Math.floor(i / 2) * 0.045);
        const baseX = isLeft
          ? Math.max(24, width * baseOffset)
          : Math.min(width - 24, width * (1 - baseOffset));
        const phase = i * 1.37;
        const driftSpeed = 0.42 + (i % 3) * 0.14;
        const alpha = 0.048 + (i % 3) * 0.012;

        ctx!.strokeStyle = `rgba(20, 20, 20, ${alpha.toFixed(4)})`;
        ctx!.lineWidth = 1.1;
        ctx!.beginPath();

        const steps = 28;
        const startY = height * (0.94 - (i % 2) * 0.08);
        const plumeHeight = height * (0.58 + (i % 3) * 0.12);
        for (let s = 0; s <= steps; s += 1) {
          const t = s / steps;
          const y = startY - t * plumeHeight;
          const sway =
            Math.sin(t * 5.4 - elapsed * driftSpeed + phase) * (10 + t * 22) +
            Math.cos(t * 2.6 - elapsed * (driftSpeed * 0.6) + phase) * 6;
          const x = baseX + sway;
          if (s === 0) ctx!.moveTo(x, y);
          else ctx!.lineTo(x, y);
        }
        ctx!.stroke();
      }

      // Subtle circular tea-cup ripples expanding quietly along lower margins.
      if (animate) {
        nextRippleTimer -= dt;
        if (nextRippleTimer <= 0 && oarRipples.length < 5) {
          const isLeft = Math.random() < 0.5;
          const x = isLeft
            ? Math.max(36, width * (0.08 + Math.random() * 0.12))
            : Math.min(width - 36, width * (0.8 + Math.random() * 0.12));
          oarRipples.push({
            x,
            y: height * (0.55 + Math.random() * 0.3),
            rx: 10,
            maxRx: 68 + Math.random() * 44,
            alpha: 0.075,
            speed: 14 + Math.random() * 7,
          });
          nextRippleTimer = 2.6 + Math.random() * 2.4;
        }
      }

      const nextRipples: OarRipple[] = [];
      ctx!.lineWidth = 0.9;
      for (const r of oarRipples) {
        if (animate) {
          r.rx += r.speed * dt;
        }
        const life = 1 - r.rx / r.maxRx;
        if (life <= 0.02) continue;

        const strokeAlpha = r.alpha * life;
        ctx!.strokeStyle = `rgba(20, 20, 20, ${strokeAlpha.toFixed(4)})`;
        ctx!.beginPath();
        ctx!.arc(r.x, r.y, r.rx, 0, Math.PI * 2);
        ctx!.stroke();

        if (r.rx > 22) {
          ctx!.strokeStyle = `rgba(20, 20, 20, ${(strokeAlpha * 0.45).toFixed(4)})`;
          ctx!.beginPath();
          ctx!.arc(r.x, r.y, r.rx * 0.62, 0, Math.PI * 2);
          ctx!.stroke();
        }
        nextRipples.push(r);
      }
      oarRipples = nextRipples;

      ctx!.restore();
    }

    function drawOvertime(_dt: number, animate: boolean) {
      ctx!.save();

      // Subtle desk-lamp diagonal light cone from the top-right corner.
      const lampX = width * 0.92;
      const lampY = -20;
      const beamRadius = Math.max(width, height) * 0.68;
      const grad = ctx!.createRadialGradient(
        lampX,
        lampY,
        24,
        lampX,
        lampY,
        beamRadius
      );
      grad.addColorStop(0, 'rgba(20, 20, 20, 0.065)');
      grad.addColorStop(0.45, 'rgba(20, 20, 20, 0.022)');
      grad.addColorStop(1, 'rgba(20, 20, 20, 0)');
      ctx!.fillStyle = grad;
      ctx!.beginPath();
      ctx!.moveTo(lampX, lampY);
      ctx!.lineTo(lampX - beamRadius * 0.92, height);
      ctx!.lineTo(width + 40, height);
      ctx!.closePath();
      ctx!.fill();

      // Ultra-slow sweeping clock-hand shadow lines anchored near top-left margin.
      const clockX = Math.max(24, width * 0.08);
      const clockY = height * 0.28;
      const dialR = Math.min(200, Math.max(110, width * 0.16));

      ctx!.strokeStyle = 'rgba(20, 20, 20, 0.045)';
      ctx!.lineWidth = 1;
      ctx!.beginPath();
      ctx!.arc(clockX, clockY, dialR, 0, Math.PI * 2);
      ctx!.stroke();

      // Minimal 12-hour tick marks.
      for (let i = 0; i < 12; i += 1) {
        const ang = (i / 12) * Math.PI * 2;
        const inner = dialR - (i % 3 === 0 ? 12 : 6);
        ctx!.beginPath();
        ctx!.moveTo(clockX + Math.cos(ang) * inner, clockY + Math.sin(ang) * inner);
        ctx!.lineTo(clockX + Math.cos(ang) * dialR, clockY + Math.sin(ang) * dialR);
        ctx!.stroke();
      }

      const slowElapsed = animate ? elapsed : 0;
      const minuteAngle = -Math.PI * 0.5 + slowElapsed * 0.065;
      const hourAngle = Math.PI * 0.35 + slowElapsed * 0.008;

      ctx!.strokeStyle = 'rgba(20, 20, 20, 0.07)';
      ctx!.lineWidth = 1.25;
      ctx!.beginPath();
      ctx!.moveTo(clockX, clockY);
      ctx!.lineTo(
        clockX + Math.cos(hourAngle) * (dialR * 0.62),
        clockY + Math.sin(hourAngle) * (dialR * 0.62)
      );
      ctx!.stroke();

      ctx!.strokeStyle = 'rgba(20, 20, 20, 0.055)';
      ctx!.lineWidth = 0.9;
      ctx!.beginPath();
      ctx!.moveTo(clockX, clockY);
      ctx!.lineTo(
        clockX + Math.cos(minuteAngle) * (dialR * 1.15),
        clockY + Math.sin(minuteAngle) * (dialR * 1.15)
      );
      ctx!.stroke();

      ctx!.restore();
    }

    function renderFrame(animate: boolean) {
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      if (animate) elapsed += dt;

      ctx!.clearRect(0, 0, width, height);

      const currentScene = sceneRef.current;
      if (currentScene === 'lobby') {
        drawLobby(dt, animate);
      } else if (currentScene === 'ferry') {
        drawFerry(dt, animate);
      } else if (currentScene === 'phone') {
        drawPhone(dt, animate);
      } else if (currentScene === 'bus') {
        drawBus(dt, animate);
      } else if (currentScene === 'borrow') {
        drawBorrow(dt, animate);
      } else if (currentScene === 'overtime') {
        drawOvertime(dt, animate);
      }
    }

    function tick() {
      renderFrame(true);
      rafId = window.requestAnimationFrame(tick);
    }

    function handleMotionChange(event: MediaQueryListEvent) {
      reducedMotion = event.matches;
      window.cancelAnimationFrame(rafId);
      if (reducedMotion) {
        renderFrame(false);
      } else {
        lastTs = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    }

    resize();
    window.addEventListener('resize', resize);
    motionQuery.addEventListener('change', handleMotionChange);

    if (reducedMotion) {
      renderFrame(false);
    } else {
      lastTs = performance.now();
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      motionQuery.removeEventListener('change', handleMotionChange);
    };
  }, []);

  // Re-draw static frame when scene changes under prefers-reduced-motion.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    window.dispatchEvent(new Event('resize'));
  }, [scene]);

  return (
    <canvas
      id="ink-bg-canvas"
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  );
}
