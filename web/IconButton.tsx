import type { ButtonHTMLAttributes } from "react";
import type { LucideIcon } from "lucide-react";
import { cx } from "./ui.ts";

const LOOKS = { plain: "border-transparent bg-transparent", primary: "border-accent bg-accent text-on-accent", outlined: "border-muted bg-background" };
const SHAPES = { small: "w-11", round: "size-16 rounded-full", large: "size-20 rounded-full" };

/** The label is read aloud by screen readers and shown on hover. */
export const IconButton = ({ icon: Icon, label, size = 22, look = "plain", shape = "small", spin, className, ...rest }: {
  icon: LucideIcon; label: string; size?: number; look?: keyof typeof LOOKS; shape?: keyof typeof SHAPES; spin?: boolean;
} & ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" aria-label={label} title={label} className={cx("inline-grid shrink-0 place-items-center p-0", LOOKS[look], SHAPES[shape], className)} {...rest}>
    <Icon size={size} aria-hidden="true" className={spin ? "animate-spin" : undefined} />
  </button>
);
