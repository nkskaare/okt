import type { ButtonHTMLAttributes } from "react";
import type { LucideIcon } from "lucide-react";

/** The label is read aloud by screen readers and shown on hover. */
export const IconButton = ({ icon: Icon, label, size = 22, className = "", ...rest }: { icon: LucideIcon; label: string; size?: number } & ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" aria-label={label} title={label} className={`icon ${className}`} {...rest}><Icon size={size} aria-hidden="true" /></button>
);
