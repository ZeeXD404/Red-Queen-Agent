import React, { useEffect, useRef } from 'react';
import type { PetAnimationState, PetInfo } from '../core/types';

interface PetSpriteCanvasProps {
  pet: PetInfo;
  state: PetAnimationState;
  sizePx?: number;
  className?: string;
}

/**
 * Procedural crisp pixel-art canvas renderer for Petdex companions
 * (reverse-engineered from PetSprite.kt / PetSheetLayout.kt).
 */
export const PetSpriteCanvas: React.FC<PetSpriteCanvasProps> = ({
  pet,
  state,
  sizePx = 48,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    let timerId: number | null = null;

    const drawFrame = () => {
      const w = 16;
      const h = 16;
      ctx.clearRect(0, 0, w, h);

      const bob = prefersReducedMotion
        ? 0
        : state === 'celebrate'
          ? (frame % 2 === 0 ? -1 : 0)
          : state === 'walk'
            ? (frame % 2 === 0 ? 0 : -1)
            : state === 'think'
              ? (frame % 4 === 0 ? -1 : 0)
              : (frame % 6 === 0 ? 1 : 0);

      const px = (x: number, y: number, color: string) => {
        ctx.fillStyle = color;
        ctx.fillRect(x, y + bob, 1, 1);
      };

      const rect = (x: number, y: number, rw: number, rh: number, color: string) => {
        ctx.fillStyle = color;
        ctx.fillRect(x, y + bob, rw, rh);
      };

      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(3, 14, 10, 1);

      // Ears / Crown tufts
      px(4, 2, pet.primaryColor);
      px(5, 3, pet.primaryColor);
      px(11, 2, pet.primaryColor);
      px(10, 3, pet.primaryColor);
      px(5, 2, pet.accentColor);
      px(10, 2, pet.accentColor);

      // Head
      rect(4, 4, 8, 5, pet.primaryColor);
      rect(5, 5, 6, 3, pet.primaryColor);

      // Eyes (blink on frame 7, widen on celebrate, squint on sleep)
      if (state === 'sleep' || (!prefersReducedMotion && frame % 12 === 11)) {
        rect(5, 6, 2, 1, '#0F1416');
        rect(9, 6, 2, 1, '#0F1416');
      } else {
        px(5, 6, pet.eyeColor);
        px(6, 6, '#FFFFFF');
        px(9, 6, pet.eyeColor);
        px(10, 6, '#FFFFFF');
      }

      // Snout / Accent collar
      rect(6, 8, 4, 1, pet.accentColor);
      px(7, 7, '#0F1416');

      // Body
      rect(5, 9, 6, 4, pet.primaryColor);
      rect(6, 10, 4, 2, pet.accentColor);

      // Tail wag
      const tailOffset = !prefersReducedMotion && frame % 2 === 1 ? -1 : 0;
      ctx.fillStyle = pet.primaryColor;
      ctx.fillRect(11, 10 + bob + tailOffset, 2, 2);
      ctx.fillStyle = pet.accentColor;
      ctx.fillRect(12, 9 + bob + tailOffset, 1, 1);

      // Feet
      const stepL = state === 'walk' && frame % 2 === 0 ? -1 : 0;
      const stepR = state === 'walk' && frame % 2 === 1 ? -1 : 0;
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(5, 13 + bob + stepL, 2, 1);
      ctx.fillRect(9, 13 + bob + stepR, 2, 1);

      // Tool / Think spark indicator
      if (state === 'think') {
        ctx.fillStyle = pet.eyeColor;
        ctx.fillRect(13, 2 + (frame % 2), 1, 1);
        ctx.fillRect(14, 1 + (frame % 2), 1, 1);
      } else if (state === 'tool') {
        ctx.fillStyle = pet.accentColor;
        ctx.fillRect(1, 5 + (frame % 2), 2, 1);
      }
    };

    drawFrame();
    if (!prefersReducedMotion) {
      const intervalMs = state === 'celebrate' || state === 'walk' ? 220 : 420;
      timerId = window.setInterval(() => {
        frame = (frame + 1) % 24;
        drawFrame();
      }, intervalMs);
    }

    return () => {
      if (timerId !== null) window.clearInterval(timerId);
    };
  }, [pet.primaryColor, pet.accentColor, pet.eyeColor, state]);

  const scaled = Math.round(sizePx * (pet.scale || 1));

  return (
    <canvas
      ref={canvasRef}
      width={16}
      height={16}
      style={{ width: `${scaled}px`, height: `${scaled}px` }}
      className={`pixelated shrink-0 ${className}`}
      aria-label={`${pet.name} (${state})`}
    />
  );
};
