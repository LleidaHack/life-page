"use client";
import { useEffect } from "react";

// Full-screen image viewer: arrows/keys to browse, Esc or backdrop to close.
export default function ImageViewer({
  images,
  index,
  title,
  onChange,
  onClose,
}: {
  images: string[];
  index: number;
  title: string;
  onChange: (index: number) => void;
  onClose: () => void;
}) {
  const count = images.length;
  const go = (step: number) => onChange((index + step + count) % count);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") onChange((index + 1) % count);
      else if (e.key === "ArrowLeft") onChange((index - 1 + count) % count);
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [index, count, onChange, onClose]);
  return (
    <div
      className="company-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={`Imatges de ${title}`}
      onClick={onClose}
    >
      <div className="company-viewer-bar" onClick={(e) => e.stopPropagation()}>
        <span>
          {index + 1} / {count}
        </span>
        <a href={images[index]} target="_blank" rel="noreferrer">
          Obrir original ↗
        </a>
        <button type="button" onClick={onClose} aria-label="Tancar">
          ✕
        </button>
      </div>
      {count > 1 && (
        <button
          type="button"
          className="company-viewer-nav company-viewer-prev"
          aria-label="Imatge anterior"
          onClick={(e) => {
            e.stopPropagation();
            go(-1);
          }}
        >
          ‹
        </button>
      )}
      {/* Devpost hosts the images; next/image needs per-host config. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={images[index]}
        alt={`Imatge ${index + 1} de ${title}`}
        referrerPolicy="no-referrer"
        onClick={(e) => e.stopPropagation()}
      />
      {count > 1 && (
        <button
          type="button"
          className="company-viewer-nav company-viewer-next"
          aria-label="Imatge següent"
          onClick={(e) => {
            e.stopPropagation();
            go(1);
          }}
        >
          ›
        </button>
      )}
    </div>
  );
}
