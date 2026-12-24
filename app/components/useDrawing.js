import { useEffect, useRef } from 'react';

/**
 * Binds a canvas drawing from lib/draw to a component: created on mount, handed
 * `options` whenever they change (so memoize them), stopped on unmount.
 *
 * @param {(canvas: HTMLCanvasElement, options: Object) => {set: Function, stop: Function}} create
 * @param {Object} options
 * @param {() => Object} [initial] options to read once, at creation
 */
export default function useDrawing(create, options, initial) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(null);
  const startRef = useRef({ options, initial });
  startRef.current = { options, initial };

  useEffect(() => {
    const start = startRef.current;
    const drawing = create(canvasRef.current, { ...start.options, ...start.initial?.() });
    drawingRef.current = drawing;
    return () => {
      drawingRef.current = null;
      drawing.stop();
    };
  }, [create]);

  useEffect(() => {
    drawingRef.current?.set(options);
  }, [options]);

  return [canvasRef, drawingRef];
}
