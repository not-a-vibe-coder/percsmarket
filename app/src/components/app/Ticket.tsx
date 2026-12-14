"use client";

/**
 * The coupon ticket from the coupon-dust checkout, as a Percsmarket primitive:
 * notched at the seam, a dashed perforation, an iridescent face tinted per side.
 * YES/NO picks, parlay legs and the order chip are all tickets, so dust can
 * flow between them.
 */
import { forwardRef } from "react";
import { STOPS, ticketBg, type TicketKind } from "@/lib/dust";

type TicketProps = {
  kind: TicketKind;
  /** Small label top-left (e.g. the market). */
  tag?: React.ReactNode;
  /** Big code left of the seam (YES / NO / PARLAY). */
  code: React.ReactNode;
  /** Right of the seam (odds). */
  right?: React.ReactNode;
  /** Seam position, 0–100 (% from the left). */
  seam?: number;
  size?: "chip" | "sm" | "md";
  dim?: boolean;
  className?: string;
} & Omit<React.HTMLAttributes<HTMLSpanElement>, "children">;

export const Ticket = forwardRef<HTMLSpanElement, TicketProps>(function Ticket({ kind, tag, code, right, seam = 69, size = "md", dim, className = "", style, ...rest }, ref) {
  return (
    <span
      ref={ref}
      className={`pm-ticket pm-ticket-${size} ${dim ? "pm-ticket-dim" : ""} ${className}`}
      style={{ ["--seam" as string]: `${seam}%`, background: ticketBg(STOPS[kind]), ...style }}
      {...rest}
    >
      <span className="pm-ticket-seam" aria-hidden />
      {tag !== undefined && <span className="pm-ticket-tag">{tag}</span>}
      <span className="pm-ticket-line">
        <span className="pm-ticket-code">{code}</span>
        {right !== undefined && <span className="pm-ticket-right num">{right}</span>}
      </span>
    </span>
  );
});
