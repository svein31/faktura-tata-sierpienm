"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { HelpCircle, Info } from "lucide-react";
import { cn } from "@/lib/utils";

interface TooltipProps {
  content: React.ReactNode;
  children?: React.ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  className?: string;
}

export function Tooltip({
  content,
  children,
  side = "top",
  className,
}: TooltipProps) {
  const reducedMotion = useReducedMotion();
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLSpanElement>(null);
  const tooltipId = React.useId();
  const panelRef = React.useRef<HTMLSpanElement>(null);

  // Position the bubble itself inside the viewport, including while it fades
  // out. Translating an oversized absolute box can leave scrollable overflow.
  React.useLayoutEffect(() => {
    const trigger = containerRef.current;
    const panel = panelRef.current;
    if (!open || !trigger || !panel) return;
    const position = () => {
      const rect = trigger.getBoundingClientRect();
      const width = panel.offsetWidth;
      const preferred = side === "left" ? rect.left - width - 8
        : side === "right" ? rect.right + 8
        : rect.left + (rect.width - width) / 2;
      const right = document.documentElement.clientWidth - width - 8;
      panel.style.left = Math.max(8, Math.min(preferred, right)) - rect.left + "px";
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(trigger);
    observer.observe(panel);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open, side]);

  React.useEffect(() => {
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("touchstart", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [open]);

  const sideClasses = {
    top: "bottom-full mb-2",
    bottom: "top-full mt-2",
    left: "top-1/2 -translate-y-1/2",
    right: "top-1/2 -translate-y-1/2",
  };

  return (
    <span
      ref={containerRef}
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={event => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        aria-label="Informacja"
        aria-describedby={open ? tooltipId : undefined}
        className="inline-flex h-6 w-6 shrink-0 cursor-help items-center justify-center rounded p-0.5 text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {children || <Info className="h-3.5 w-3.5 stroke-[2]" />}
      </button>

      <AnimatePresence>
        {open && (
          <motion.span
            ref={panelRef}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.12 }}
            className={cn(
              "pointer-events-none absolute z-50 w-max max-w-[min(260px,calc(100vw-16px))] [overflow-wrap:anywhere] rounded-md border border-border bg-popover px-3 py-2 text-left text-xs font-normal leading-relaxed text-popover-foreground shadow-[var(--shadow-popup)]",
              sideClasses[side],
              className
            )}
            role="tooltip"
            id={tooltipId}
          >
            {content}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

/**
 * Elegancka ikona (i) lub (?) z krótkim wyjaśnieniem po najechaniu
 */
export function InfoTooltip({
  text,
  icon = "info",
  side = "top",
}: {
  text: string;
  icon?: "info" | "help";
  side?: "top" | "bottom" | "left" | "right";
}) {
  return (
    <Tooltip content={text} side={side}>
      {icon === "help" ? (
        <HelpCircle aria-hidden="true" className="h-3.5 w-3.5 stroke-[2]" />
      ) : (
        <Info aria-hidden="true" className="h-3.5 w-3.5 stroke-[2]" />
      )}
    </Tooltip>
  );
}

/** Alias dla wstecznej kompatybilności */
export const HelpTooltip = InfoTooltip;
