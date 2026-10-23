"use client";
import { useEffect, useRef } from "react";
import { rasterPixels, type RasterImage } from "@/lib/printer/raster";

/** 印刷する白黒の点を、そのまま canvas に描く（レシートに印字される見た目）。店舗ロゴのプレビューとレシートの見本で使う。 */
export function RasterCanvas({ image, label, className }: { image: RasterImage; label: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current, context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const pixels = context.createImageData(image.width, image.height), black = rasterPixels(image);
    for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4, value = black(x, y) ? 0 : 255;
      pixels.data[i] = value; pixels.data[i + 1] = value; pixels.data[i + 2] = value; pixels.data[i + 3] = 255;
    }
    context.putImageData(pixels, 0, 0);
  }, [image]);
  return <canvas ref={ref} className={className} width={image.width} height={image.height} role="img" aria-label={label}/>;
}
