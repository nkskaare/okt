// Looks that several components share.

export const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

export const page = "mx-auto px-4 pt-6 pb-16";
export const heading = "flex items-baseline justify-between gap-4";
/** Part of a page, with a line above. */
export const section = "grid min-w-0 grid-cols-1 gap-3 border-t border-line pt-4";
export const fields = "grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] items-end gap-2.5";
export const tag = "rounded border border-current px-1.5 text-xs text-muted";

export const primary = "border-accent bg-accent font-semibold text-on-accent";
export const quiet = "border-transparent bg-transparent px-2 text-sm text-accent";

export const hint = "text-sm text-muted";
export const error = "whitespace-pre-line text-error wrap-anywhere";
export const question = "font-semibold text-warning";
export const notice = "text-warning";
