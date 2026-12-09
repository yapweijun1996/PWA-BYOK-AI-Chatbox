import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minus,
  Plus,
  X,
} from "lucide-react";
import { interpolate, translate, type Locale } from "../i18n";
import type { Attachment } from "../types";
import { IconButton } from "./IconButton";
import "../image-preview.css";

export type OpenImagePreview = (
  attachments: readonly Attachment[],
  imageId: string,
  opener: HTMLButtonElement,
) => void;

export function ImageAttachmentThumbnail({
  file,
  label,
  onOpen,
}: {
  file: Attachment;
  label: string;
  onOpen: (opener: HTMLButtonElement) => void;
}) {
  return (
    <IconButton
      className="image-attachment-thumbnail"
      label={interpolate(label, file.name)}
      aria-haspopup="dialog"
      onClick={(event) => onOpen(event.currentTarget)}
    >
      <img src={file.data} alt="" loading="lazy" decoding="async" />
    </IconButton>
  );
}

const maxZoom = 4;
const zoomStep = 0.5;

export function ImagePreview({
  locale,
  images,
  initialIndex,
  opener,
  onClose,
}: {
  locale: Locale;
  images: readonly Attachment[];
  initialIndex: number;
  opener: HTMLButtonElement;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const caption = useId();
  const backdropPressed = useRef(false);
  const drag = useRef<{
    pointerId: number;
    x: number;
    y: number;
    left: number;
    top: number;
  }>(null);
  const scrollProgress = useRef({ x: 0.5, y: 0.5 });
  const [index, setIndex] = useState(initialIndex);
  const [zoom, setZoom] = useState(1);
  const [dimensions, setDimensions] = useState<{
    width: number;
    height: number;
  }>();
  const [unreadable, setUnreadable] = useState(false);
  const [dragging, setDragging] = useState(false);
  const file = images[index];
  const zoomed = zoom > 1;
  const t = (text: string) => translate(locale, text);

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      element.close();
      if (opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [opener]);

  const changeZoom = useCallback(
    (delta: number) => {
      if (!dimensions) return;
      const pane = stage.current!;
      const width = pane.scrollWidth - pane.clientWidth;
      const height = pane.scrollHeight - pane.clientHeight;
      scrollProgress.current = {
        x: width ? pane.scrollLeft / width : 0.5,
        y: height ? pane.scrollTop / height : 0.5,
      };
      setZoom((value) => Math.max(1, Math.min(maxZoom, value + delta)));
    },
    [dimensions],
  );

  useLayoutEffect(() => {
    const element = dialog.current!;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      // Trackpad pinch is delivered as a Ctrl+wheel with small pixel deltas.
      const units = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 100 : 3;
      const delta = (-event.deltaY / units) * zoomStep;
      changeZoom(Math.max(-zoomStep, Math.min(zoomStep, delta)));
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [changeZoom]);

  useLayoutEffect(() => {
    const pane = stage.current!;
    const { x, y } = scrollProgress.current;
    pane.scrollLeft = (pane.scrollWidth - pane.clientWidth) * x;
    pane.scrollTop = (pane.scrollHeight - pane.clientHeight) * y;
  }, [zoom, index]);

  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };
  const step = (delta: number) => {
    if (!images[index + delta]) return;
    endDrag();
    setDimensions(undefined);
    setUnreadable(false);
    setZoom(1);
    setIndex(index + delta);
  };
  const fit = () => setZoom(1);

  return (
    <dialog
      className="image-preview"
      ref={dialog}
      aria-label={t("Image preview")}
      aria-describedby={caption}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        backdropPressed.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (backdropPressed.current && event.target === event.currentTarget)
          onClose();
      }}
      onKeyDown={(event) => {
        switch (event.key) {
          case "Escape":
            onClose();
            break;
          case "ArrowLeft":
            step(-1);
            break;
          case "ArrowRight":
            step(1);
            break;
          case "+":
          case "=":
            changeZoom(zoomStep);
            break;
          case "-":
            changeZoom(-zoomStep);
            break;
          case "0":
            fit();
            break;
          default:
            return;
        }
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <div className="image-preview-bar">
        <span
          className="image-preview-caption"
          id={caption}
          aria-live="polite"
          title={file.name}
        >
          {images.length > 1 && `${index + 1}/${images.length} · `}
          {file.name}
        </span>
        <div className="image-preview-controls">
          {images.length > 1 && (
            <>
              <IconButton
                label={t("Previous image")}
                aria-disabled={index === 0}
                onClick={() => step(-1)}
              >
                <ChevronLeft size={20} aria-hidden="true" />
              </IconButton>
              <IconButton
                label={t("Next image")}
                aria-disabled={index === images.length - 1}
                onClick={() => step(1)}
              >
                <ChevronRight size={20} aria-hidden="true" />
              </IconButton>
            </>
          )}
          <IconButton
            label={t("Zoom out")}
            aria-disabled={!zoomed}
            onClick={() => changeZoom(-zoomStep)}
          >
            <Minus size={20} aria-hidden="true" />
          </IconButton>
          <IconButton
            label={t("Zoom in")}
            aria-disabled={!dimensions || zoom === maxZoom}
            onClick={() => changeZoom(zoomStep)}
          >
            <Plus size={20} aria-hidden="true" />
          </IconButton>
          <IconButton
            label={t("Fit image")}
            aria-disabled={!zoomed}
            onClick={fit}
          >
            <Maximize size={20} aria-hidden="true" />
          </IconButton>
          <IconButton
            label={t("Close preview")}
            ref={closeButton}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </IconButton>
        </div>
      </div>
      <div
        className="image-preview-stage"
        ref={stage}
        data-zoomed={zoomed || undefined}
        data-dragging={dragging || undefined}
        onPointerDown={(event) => {
          if (!zoomed || !event.isPrimary || event.button !== 0) return;
          event.preventDefault();
          const pane = event.currentTarget;
          pane.setPointerCapture(event.pointerId);
          drag.current = {
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            left: pane.scrollLeft,
            top: pane.scrollTop,
          };
          setDragging(true);
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (start?.pointerId !== event.pointerId) return;
          event.currentTarget.scrollLeft = start.left + start.x - event.clientX;
          event.currentTarget.scrollTop = start.top + start.y - event.clientY;
        }}
        onLostPointerCapture={endDrag}
      >
        <div className="image-preview-canvas">
          {unreadable ? (
            <p role="status">{t("Image could not be displayed.")}</p>
          ) : (
            <img
              key={file.id}
              src={file.data}
              alt={file.name}
              draggable={false}
              style={{
                inlineSize:
                  dimensions &&
                  `calc(min(${dimensions.width}px, 100cqw, 100cqh * ${dimensions.width / dimensions.height}) * ${zoom})`,
              }}
              onLoad={({ currentTarget: image }) =>
                setDimensions({
                  width: image.naturalWidth,
                  height: image.naturalHeight,
                })
              }
              onError={() => setUnreadable(true)}
            />
          )}
        </div>
      </div>
    </dialog>
  );
}
