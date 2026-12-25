"use client";

import React, { useEffect, useRef } from "react";

export type CoreState = "idle" | "listening" | "thinking" | "speaking";

interface UltronCoreProps {
  state: CoreState;
  audioLevelRef: React.MutableRefObject<number>;
  onPressStart?: () => void;
  onPressEnd?: () => void;
  onClick?: () => void;
}

export function UltronCore({
  state,
  audioLevelRef,
  onPressStart,
  onPressEnd,
  onClick,
}: UltronCoreProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<CoreState>(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = 320;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;

    let rafId = 0;
    let smoothedAudio = 0;
    let phase = 0;

    const render = (now: number) => {
      const t = now * 0.001;
      const currentState = stateRef.current;
      const targetAudio = Math.max(0, Math.min(1, audioLevelRef.current || 0));
      smoothedAudio += (targetAudio - smoothedAudio) * 0.22;

      const stateSpeed =
        currentState === "thinking"
          ? 2.6
          : currentState === "speaking"
            ? 1.8 + smoothedAudio * 2.2
            : currentState === "listening"
              ? 1.35
              : 0.55;

      phase += 0.016 * stateSpeed;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;

      const basePulse =
        currentState === "speaking"
          ? 0.25 + smoothedAudio * 0.75
          : currentState === "listening"
            ? 0.22 + smoothedAudio * 0.5 + Math.sin(t * 4) * 0.06
            : currentState === "thinking"
              ? 0.35 + Math.sin(t * 6.5) * 0.16
              : 0.1 + Math.sin(t * 1.8) * 0.05;

      // Outer crimson corona
      const coronaRadius = 112 + basePulse * 38;
      const corona = ctx.createRadialGradient(cx, cy, 18, cx, cy, coronaRadius);
      corona.addColorStop(0, `rgba(255, 72, 66, ${0.42 + basePulse * 0.45})`);
      corona.addColorStop(0.42, `rgba(220, 38, 38, ${0.22 + basePulse * 0.28})`);
      corona.addColorStop(0.76, `rgba(127, 29, 29, ${0.08 + basePulse * 0.12})`);
      corona.addColorStop(1, "rgba(0, 0, 0, 0)");

      ctx.fillStyle = corona;
      ctx.beginPath();
      ctx.arc(cx, cy, coronaRadius, 0, Math.PI * 2);
      ctx.fill();

      // Radial frequency / energy bars
      const barCount = 64;
      const ringRadius = 92 + basePulse * 8;
      for (let i = 0; i < barCount; i++) {
        const angle = (i / barCount) * Math.PI * 2 + phase * 0.18;
        const harmonic =
          Math.sin(i * 0.45 + t * (currentState === "speaking" ? 11 : 4)) *
            0.5 +
          0.5;
        const amp =
          currentState === "speaking"
            ? 4 + smoothedAudio * 26 * (0.45 + harmonic * 0.75)
            : currentState === "listening"
              ? 3 + (0.15 + smoothedAudio) * 16 * harmonic
              : currentState === "thinking"
                ? 4 + harmonic * 10
                : 2 + harmonic * 3.5;

        const x1 = cx + Math.cos(angle) * ringRadius;
        const y1 = cy + Math.sin(angle) * ringRadius;
        const x2 = cx + Math.cos(angle) * (ringRadius + amp);
        const y2 = cy + Math.sin(angle) * (ringRadius + amp);

        ctx.strokeStyle =
          currentState === "speaking"
            ? `rgba(255, 92, 84, ${0.45 + smoothedAudio * 0.55})`
            : currentState === "listening"
              ? "rgba(248, 113, 113, 0.7)"
              : "rgba(220, 38, 38, 0.42)";
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      // Outer containment arcs
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(phase * 0.55);
      ctx.lineWidth = 2.2;
      for (let seg = 0; seg < 3; seg++) {
        const start = seg * ((Math.PI * 2) / 3) + 0.18;
        const end = start + 1.45;
        ctx.strokeStyle =
          currentState === "speaking"
            ? "rgba(255, 115, 105, 0.85)"
            : "rgba(239, 68, 68, 0.52)";
        ctx.beginPath();
        ctx.arc(0, 0, 126, start, end);
        ctx.stroke();
      }
      ctx.restore();

      // Counter-rotating inner orbital ring
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-phase * 0.9);
      ctx.lineWidth = 1.6;
      for (let seg = 0; seg < 6; seg++) {
        const start = seg * ((Math.PI * 2) / 6) + 0.14;
        const end = start + 0.62;
        ctx.strokeStyle = "rgba(255, 180, 176, 0.42)";
        ctx.beginPath();
        ctx.arc(0, 0, 74 + basePulse * 5, start, end);
        ctx.stroke();
      }
      ctx.restore();

      // Central reactor core orb
      const coreR = 46 + basePulse * 14;
      const coreGrad = ctx.createRadialGradient(
        cx - 6,
        cy - 6,
        4,
        cx,
        cy,
        coreR
      );
      coreGrad.addColorStop(0, "#fff2f1");
      coreGrad.addColorStop(0.22, "#ff685e");
      coreGrad.addColorStop(0.58, "#dc2626");
      coreGrad.addColorStop(0.88, "#6b0f14");
      coreGrad.addColorStop(1, "rgba(40, 4, 8, 0.95)");

      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();

      // Inner Ultron geometric visor lattice
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = `rgba(255, 225, 222, ${0.32 + basePulse * 0.4})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-coreR * 0.55, 0);
      ctx.lineTo(-coreR * 0.2, -coreR * 0.24);
      ctx.lineTo(0, -coreR * 0.1);
      ctx.lineTo(coreR * 0.2, -coreR * 0.24);
      ctx.lineTo(coreR * 0.55, 0);
      ctx.lineTo(coreR * 0.22, coreR * 0.34);
      ctx.lineTo(0, coreR * 0.18);
      ctx.lineTo(-coreR * 0.22, coreR * 0.34);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      // Speaking shockwave pulse ring
      if (currentState === "speaking" && smoothedAudio > 0.12) {
        const waveProgress = (t * 2.2) % 1;
        const waveR = 56 + waveProgress * 88;
        ctx.strokeStyle = `rgba(255, 84, 76, ${(1 - waveProgress) * 0.45 * smoothedAudio})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, waveR, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [audioLevelRef]);

  return (
    <button
      id="ultron-core-button"
      type="button"
      className="core-canvas-btn"
      aria-label="Ultron Core — Hold to talk or click to activate"
      onMouseDown={onPressStart}
      onMouseUp={onPressEnd}
      onTouchStart={onPressStart}
      onTouchEnd={onPressEnd}
      onClick={onClick}
    >
      <canvas ref={canvasRef} />
    </button>
  );
}
