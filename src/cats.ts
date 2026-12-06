import { CAT_LIBRARY } from './catLibrary';

/** The three original cats, then every cat cut from the cat sheets. */
export const BUILTIN_CATS = ['calico', 'cream', 'smoke'] as const;
export const ALL_CATS: string[] = [...BUILTIN_CATS, ...CAT_LIBRARY];

export function catSrc(variant: string): string {
  if (variant === 'cream') return './avatars/cat_cream_hd.svg';
  if (variant === 'calico' || variant === 'smoke' || !CAT_LIBRARY.includes(variant)) return './avatars/cat_calico_hd.webp';
  return `./avatars/cats/${variant}.webp`;
}

/** A library cat no current companion uses, so each new companion looks different. */
export function freshCat(taken: string[]): string {
  const free = CAT_LIBRARY.filter((c) => !taken.includes(c));
  const pool = free.length ? free : CAT_LIBRARY;
  return pool[Math.floor(Math.random() * pool.length)];
}
