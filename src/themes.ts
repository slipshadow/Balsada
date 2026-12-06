/*
 * Balsada themes. Each one comes from a numbered mockup the user picked.
 * A theme gives a handful of base colours; everything else (surfaces, borders,
 * hover states, ink on accents) is derived, and every text colour is pushed
 * until it passes WCAG AA against what it sits on.
 */

import { COVER_SEEDS } from './theme-art/coverThemes';

export type ThemeMotif = 'none';
export type ThemeLayout = 'banner' | 'side-left' | 'side-right';

export interface ThemeSeed {
  num: number;
  id: string;
  name: string;
  dark: boolean;
  motif: ThemeMotif;
  layout: ThemeLayout;
  rail: string;
  bg: string;
  text: string;
  muted: string;
  accent: string;
  bannerBg: string;
  bannerInk: string;
  wave: string;
  disc: string;
  callBg: string;
  callInk: string;
}

export interface BalsadaTheme extends ThemeSeed {
  vars: Record<string, string>;
}

/* ---------- colour helpers ---------- */
type RGB = [number, number, number];

function hex(c: string): RGB {
  const h = c.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
}
function toHex([r, g, b]: RGB): string {
  return '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
}
function mix(a: string, b: string, t: number): string {
  const x = hex(a);
  const y = hex(b);
  return toHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as RGB);
}
function rgba(c: string, a: number): string {
  const [r, g, b] = hex(c);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
function luminance(c: string): number {
  const [r, g, b] = hex(c).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function isDark(c: string): boolean {
  return luminance(c) < 0.18;
}
/** Nudge fg toward black or white (whichever the bg calls for) until it reaches the ratio. */
export function ensureContrast(fg: string, bg: string, min: number): string {
  if (contrast(fg, bg) >= min) return fg;
  const target = isDark(bg) ? '#fffaf4' : '#120b07';
  let out = fg;
  for (let t = 0.08; t <= 1.0001; t += 0.08) {
    out = mix(fg, target, t);
    if (contrast(out, bg) >= min) return out;
  }
  return target;
}

/* ---------- the 34 themes ---------- */
const SEEDS: ThemeSeed[] = [
  { num: 33, id: 'night-moon', name: 'Night Moon', dark: true, layout: 'banner', motif: 'none',
    rail: '#20140f', bg: '#201510', text: '#f6eadc', muted: '#c4ad97', accent: '#c8663f',
    bannerBg: '#201410', bannerInk: '#f6eadc', wave: '#b95a38', disc: '#b95a38', callBg: '#f3e2c7', callInk: '#24160f' },
  { num: 50, id: 'stardust', name: 'Stardust', dark: true, layout: 'banner', motif: 'none',
    rail: '#4e2a19', bg: '#2e1a11', text: '#f7e9d6', muted: '#cdb59b', accent: '#b9603d',
    bannerBg: '#f3e1ca', bannerInk: '#2a1710', wave: '#b9603d', disc: '#b9603d', callBg: '#2e1a11', callInk: '#f3e1ca' },
  { num: 47, id: 'cocoa', name: 'Cocoa', dark: true, layout: 'banner', motif: 'none',
    rail: '#38211b', bg: '#37211b', text: '#f8e8d6', muted: '#d0b59c', accent: '#c9683f',
    bannerBg: '#f2d9bd', bannerInk: '#37211b', wave: '#c9683f', disc: '#ba6642', callBg: '#ba6642', callInk: '#fbe8d0' },
  { num: 32, id: 'kilim', name: 'Kilim', dark: true, layout: 'banner', motif: 'none',
    rail: '#361c12', bg: '#3f2015', text: '#f4e0c6', muted: '#d6b796', accent: '#b35738',
    bannerBg: '#3d2215', bannerInk: '#f4e0c6', wave: '#4c2b1b', disc: '#b35738', callBg: '#b35738', callInk: '#f0d6b4' },
  { num: 14, id: 'comic', name: 'Comic', dark: true, layout: 'side-left', motif: 'none',
    rail: '#2b1a12', bg: '#2a1a11', text: '#f6e3c9', muted: '#d4b597', accent: '#bf6645',
    bannerBg: '#cb7e58', bannerInk: '#2a1a11', wave: '#bf6645', disc: '#cb7e58', callBg: '#bf6645', callInk: '#fbe7cf' },
  { num: 18, id: 'marquee', name: 'Marquee', dark: true, layout: 'banner', motif: 'none',
    rail: '#271710', bg: '#2b1911', text: '#f6e3cb', muted: '#d1b294', accent: '#b9603d',
    bannerBg: '#965033', bannerInk: '#f8e7d0', wave: '#411e11', disc: '#b9603d', callBg: '#f6e3cb', callInk: '#2b1911' },
  { num: 17, id: 'ember', name: 'Ember', dark: true, layout: 'banner', motif: 'none',
    rail: '#2d1811', bg: '#331b13', text: '#f6e2c7', muted: '#d2b293', accent: '#b65a3a',
    bannerBg: '#3f2219', bannerInk: '#f3dfc2', wave: '#e9cfaa', disc: '#b65a3a', callBg: '#b65a3a', callInk: '#fbe7cf' },
  { num: 9, id: 'sunrise', name: 'Sunrise', dark: true, layout: 'banner', motif: 'none',
    rail: '#3e1b10', bg: '#3b190f', text: '#f8e2c8', muted: '#d8b797', accent: '#c35d35',
    bannerBg: '#fcdbb6', bannerInk: '#3b190f', wave: '#c35d35', disc: '#c35d35', callBg: '#c35d35', callInk: '#fff1e2' },
  { num: 41, id: 'workshop', name: 'Workshop', dark: true, layout: 'banner', motif: 'none',
    rail: '#331d15', bg: '#3d231a', text: '#f6e4d2', muted: '#d3b49b', accent: '#b05f40',
    bannerBg: '#f1cdac', bannerInk: '#2d1810', wave: '#b05f40', disc: '#b05f40', callBg: '#b05f40', callInk: '#fbe8d0' },
  { num: 44, id: 'morning', name: 'Morning', dark: false, layout: 'banner', motif: 'none',
    rail: '#4b2a1d', bg: '#f9e7d6', text: '#2c1d14', muted: '#6b5444', accent: '#b9603d',
    bannerBg: '#f6dac1', bannerInk: '#2c1d14', wave: '#703d28', disc: '#b9603d', callBg: '#f9e7d6', callInk: '#4b2a1d' },
  { num: 2, id: 'hearth', name: 'Hearth', dark: false, layout: 'banner', motif: 'none',
    rail: '#2d1a0f', bg: '#f4e5d5', text: '#2a1a10', muted: '#6e5442', accent: '#b65d40',
    bannerBg: '#f4e5d5', bannerInk: '#26170e', wave: '#b65d40', disc: '#b65d40', callBg: '#f6e9da', callInk: '#26170e' },
  { num: 11, id: 'mid-century', name: 'Mid-Century', dark: false, layout: 'banner', motif: 'none',
    rail: '#3a2116', bg: '#f5e6d4', text: '#2c180f', muted: '#6b5040', accent: '#b75c3f',
    bannerBg: '#f5e6d4', bannerInk: '#2c180f', wave: '#b75c3f', disc: '#b75c3f', callBg: '#f8ecdd', callInk: '#2c180f' },
  { num: 19, id: 'lofi', name: 'Lo-fi', dark: false, layout: 'banner', motif: 'none',
    rail: '#3b261b', bg: '#f8e9d9', text: '#2d1a10', muted: '#6c5141', accent: '#c06a46',
    bannerBg: '#342118', bannerInk: '#f6e4cf', wave: '#c06a46', disc: '#c06a46', callBg: '#f6e4cf', callInk: '#2d1a10' },
  { num: 28, id: 'trading-post', name: 'Trading Post', dark: false, layout: 'banner', motif: 'none',
    rail: '#462717', bg: '#f7e7d6', text: '#2c180d', muted: '#6c4f3c', accent: '#b4553a',
    bannerBg: '#3e2516', bannerInk: '#f6e3c9', wave: '#b4553a', disc: '#b4553a', callBg: '#b4553a', callInk: '#fbe8d0' },
  { num: 48, id: 'dune', name: 'Dune', dark: false, layout: 'banner', motif: 'none',
    rail: '#452215', bg: '#f7e7d6', text: '#2c180d', muted: '#6c4f3c', accent: '#b9603d',
    bannerBg: '#63311f', bannerInk: '#f7e7d6', wave: '#b9603d', disc: '#b9603d', callBg: '#f7e7d6', callInk: '#63311f' },
  { num: 12, id: 'notebook', name: 'Notebook', dark: false, layout: 'side-right', motif: 'none',
    rail: '#683724', bg: '#f9e3c7', text: '#3a2014', muted: '#6e4a33', accent: '#b4573a',
    bannerBg: '#f9e3c7', bannerInk: '#3a2014', wave: '#e0b48e', disc: '#b4573a', callBg: '#b4573a', callInk: '#fff2e4' },
  { num: 22, id: 'canyon', name: 'Canyon', dark: false, layout: 'banner', motif: 'none',
    rail: '#4e2516', bg: '#fbe0c2', text: '#2e170b', muted: '#6c4a35', accent: '#ae472a',
    bannerBg: '#b85633', bannerInk: '#fff0de', wave: '#ae472a', disc: '#b85633', callBg: '#fbe6cc', callInk: '#4e2516' },
  { num: 23, id: 'gazette', name: 'Gazette', dark: false, layout: 'side-right', motif: 'none',
    rail: '#3a2418', bg: '#f9deb9', text: '#2a170c', muted: '#6b4a33', accent: '#b45634',
    bannerBg: '#f9deb9', bannerInk: '#2a170c', wave: '#e6b58e', disc: '#b45634', callBg: '#b45634', callInk: '#fff2e2' },
  { num: 26, id: 'sketchbook', name: 'Sketchbook', dark: false, layout: 'banner', motif: 'none',
    rail: '#532919', bg: '#f7dbbb', text: '#3a1c10', muted: '#6e4935', accent: '#b5532f',
    bannerBg: '#f8d7b1', bannerInk: '#4a2414', wave: '#e2ba94', disc: '#b5532f', callBg: '#b5532f', callInk: '#fff0de' },
  { num: 4, id: 'poster', name: 'Poster', dark: false, layout: 'banner', motif: 'none',
    rail: '#311c10', bg: '#f9e9d5', text: '#2a180e', muted: '#6a4f3c', accent: '#bd6a48',
    bannerBg: '#f4e1c6', bannerInk: '#2a180e', wave: '#bd6a48', disc: '#bd6a48', callBg: '#2a180e', callInk: '#f9e9d5' },
  { num: 6, id: 'diner', name: 'Diner', dark: false, layout: 'side-left', motif: 'none',
    rail: '#321c12', bg: '#faead7', text: '#2a170e', muted: '#6a4f3e', accent: '#b96142',
    bannerBg: '#faead7', bannerInk: '#321c13', wave: '#b96142', disc: '#b96142', callBg: '#b96142', callInk: '#fff3e6' },
  { num: 7, id: 'vinyl', name: 'Vinyl', dark: false, layout: 'banner', motif: 'none',
    rail: '#3c2214', bg: '#f3d8b7', text: '#2e190d', muted: '#6b4b35', accent: '#b25430',
    bannerBg: '#efcfa9', bannerInk: '#3c2214', wave: '#b25430', disc: '#b25430', callBg: '#f6e2c6', callInk: '#3c2214' },
  { num: 20, id: 'scrapbook', name: 'Scrapbook', dark: false, layout: 'side-left', motif: 'none',
    rail: '#a9553a', bg: '#f6debf', text: '#36200f', muted: '#6e4b33', accent: '#b85f3d',
    bannerBg: '#f2d7b8', bannerInk: '#4a2614', wave: '#b85f3d', disc: '#b85f3d', callBg: '#b85f3d', callInk: '#fff1e2' },
  { num: 21, id: 'specimen', name: 'Specimen', dark: false, layout: 'side-left', motif: 'none',
    rail: '#2d1b12', bg: '#faebd6', text: '#26160d', muted: '#6a4e3b', accent: '#b65d3d',
    bannerBg: '#faebd6', bannerInk: '#26160d', wave: '#402314', disc: '#b65d3d', callBg: '#b65d3d', callInk: '#fff3e6' },
  { num: 24, id: 'linen', name: 'Linen', dark: false, layout: 'side-left', motif: 'none',
    rail: '#331c13', bg: '#faeddd', text: '#2a1a10', muted: '#6b5442', accent: '#b65d40',
    bannerBg: '#faeddd', bannerInk: '#2a1a10', wave: '#b65d40', disc: '#b65d40', callBg: '#b65d40', callInk: '#fff3e6' },
  { num: 25, id: 'field-notes', name: 'Field Notes', dark: false, layout: 'banner', motif: 'none',
    rail: '#3e2418', bg: '#f1dcc3', text: '#2c190e', muted: '#6b4c37', accent: '#b4532f',
    bannerBg: '#442618', bannerInk: '#f4e1c6', wave: '#b4532f', disc: '#b4532f', callBg: '#b4532f', callInk: '#fbe9d4' },
  { num: 29, id: 'almanac', name: 'Almanac', dark: false, layout: 'side-left', motif: 'none',
    rail: '#612515', bg: '#fae3c7', text: '#3a180b', muted: '#6e4632', accent: '#8e3d1f',
    bannerBg: '#f7dbbb', bannerInk: '#4a1f10', wave: '#632615', disc: '#b45a36', callBg: '#b45a36', callInk: '#fff1e2' },
  { num: 34, id: 'deco', name: 'Deco', dark: false, layout: 'side-right', motif: 'none',
    rail: '#392214', bg: '#f6e6cf', text: '#2a1810', muted: '#6a4f3c', accent: '#b5532f',
    bannerBg: '#3b2315', bannerInk: '#f5e2c6', wave: '#b5532f', disc: '#b5532f', callBg: '#b5532f', callInk: '#fbe8d0' },
  { num: 36, id: 'terrace', name: 'Terrace', dark: false, layout: 'banner', motif: 'none',
    rail: '#36231a', bg: '#fbe9d3', text: '#2c1b12', muted: '#6b5444', accent: '#b4532f',
    bannerBg: '#efb78a', bannerInk: '#2c1b12', wave: '#592b18', disc: '#b4532f', callBg: '#4a2a1c', callInk: '#fbe9d3' },
  { num: 37, id: 'chapter', name: 'Chapter', dark: false, layout: 'side-left', motif: 'none',
    rail: '#3a231b', bg: '#f4e1cf', text: '#2c1b12', muted: '#6b5444', accent: '#c06a46',
    bannerBg: '#f6e4d1', bannerInk: '#2c1b12', wave: '#c06a46', disc: '#c06a46', callBg: '#c06a46', callInk: '#fff3e6' },
  { num: 38, id: 'polaroid', name: 'Polaroid', dark: false, layout: 'banner', motif: 'none',
    rail: '#3d2216', bg: '#f6e2cb', text: '#2c1b12', muted: '#6b5444', accent: '#c36b47',
    bannerBg: '#562e1a', bannerInk: '#f6e2cb', wave: '#c36b47', disc: '#c36b47', callBg: '#f6e2cb', callInk: '#3d2216' },
  { num: 42, id: 'swell', name: 'Swell', dark: false, layout: 'side-right', motif: 'none',
    rail: '#462619', bg: '#f7e4d2', text: '#2c1a10', muted: '#6b5242', accent: '#b9603d',
    bannerBg: '#693624', bannerInk: '#f6e2cb', wave: '#d6966c', disc: '#b9603d', callBg: '#f6e2cb', callInk: '#462619' },
  { num: 43, id: 'rooftops', name: 'Rooftops', dark: false, layout: 'side-left', motif: 'none',
    rail: '#422415', bg: '#fdedd7', text: '#2c1b12', muted: '#6b5444', accent: '#b9603d',
    bannerBg: '#5e3825', bannerInk: '#fbe6cc', wave: '#b9603d', disc: '#b9603d', callBg: '#b9603d', callInk: '#fff1e2' },
  { num: 45, id: 'clay', name: 'Clay', dark: false, layout: 'side-left', motif: 'none',
    rail: '#42271c', bg: '#fcf1e0', text: '#2c1b12', muted: '#6b5444', accent: '#b9603d',
    bannerBg: '#753f2a', bannerInk: '#fbe6cc', wave: '#b9603d', disc: '#b9603d', callBg: '#b9603d', callInk: '#fff1e2' },
  { num: 1, id: 'stationery', name: 'Stationery', dark: false, layout: 'side-left', motif: 'none',
    rail: '#3a241a', bg: '#f8ecdc', text: '#2c1b12', muted: '#6b5444', accent: '#b85f3d',
    bannerBg: '#f2dcc2', bannerInk: '#3a241a', wave: '#b85f3d', disc: '#b85f3d', callBg: '#b85f3d', callInk: '#fff1e2' },
  { num: 3, id: 'palace', name: 'Palace', dark: true, layout: 'side-right', motif: 'none',
    rail: '#2e1912', bg: '#3a2118', text: '#f6e3cb', muted: '#d2b294', accent: '#b9603d',
    bannerBg: '#2e1912', bannerInk: '#f3dfc4', wave: '#b9603d', disc: '#b9603d', callBg: '#f3dfc4', callInk: '#2e1912' },
  { num: 5, id: 'railway', name: 'Railway', dark: false, layout: 'side-left', motif: 'none',
    rail: '#3a2216', bg: '#f7e2c3', text: '#2c1b12', muted: '#6b5444', accent: '#b85a33',
    bannerBg: '#f2d3ad', bannerInk: '#3a2216', wave: '#b85a33', disc: '#b85a33', callBg: '#b85a33', callInk: '#fff1e2' },
  { num: 8, id: 'mesa', name: 'Mesa', dark: false, layout: 'banner', motif: 'none',
    rail: '#f6ebde', bg: '#fbf5ee', text: '#2c1b12', muted: '#6b5444', accent: '#c4623d',
    bannerBg: '#f4d9c2', bannerInk: '#2c1b12', wave: '#c4623d', disc: '#c4623d', callBg: '#c4623d', callInk: '#fff1e2' },
  { num: 10, id: 'blueprint', name: 'Blueprint', dark: false, layout: 'banner', motif: 'none',
    rail: '#4a2b1e', bg: '#f9ecdc', text: '#2c1b12', muted: '#6b5444', accent: '#c26a45',
    bannerBg: '#f3e0c8', bannerInk: '#2c1b12', wave: '#c26a45', disc: '#c26a45', callBg: '#f9ecdc', callInk: '#c26a45' },
  { num: 13, id: 'exhibition', name: 'Exhibition', dark: false, layout: 'side-left', motif: 'none',
    rail: '#3a2116', bg: '#f8eadb', text: '#2c1b12', muted: '#6b5444', accent: '#c06440',
    bannerBg: '#5a2c1c', bannerInk: '#f8eadb', wave: '#c06440', disc: '#c06440', callBg: '#c06440', callInk: '#fff1e2' },
  { num: 15, id: 'radio', name: 'Radio', dark: false, layout: 'banner', motif: 'none',
    rail: '#6b3520', bg: '#f6e5d0', text: '#2c1b12', muted: '#6b5444', accent: '#b9603d',
    bannerBg: '#c97a52', bannerInk: '#2c1b12', wave: '#b9603d', disc: '#b9603d', callBg: '#b9603d', callInk: '#fff1e2' },
  { num: 16, id: 'classic', name: 'Classic', dark: false, layout: 'banner', motif: 'none',
    rail: '#efd4b8', bg: '#f8eadb', text: '#2c1b12', muted: '#6b5444', accent: '#b9603d',
    bannerBg: '#f4dcc4', bannerInk: '#2c1b12', wave: '#b9603d', disc: '#b9603d', callBg: '#b9603d', callInk: '#fff1e2' },
  { num: 27, id: 'pebble', name: 'Pebble', dark: false, layout: 'banner', motif: 'none',
    rail: '#3a1f16', bg: '#f4e3d2', text: '#2c1b12', muted: '#6b5444', accent: '#b65a3a',
    bannerBg: '#b9603d', bannerInk: '#f6e3cb', wave: '#b65a3a', disc: '#b65a3a', callBg: '#f6e3cb', callInk: '#3a1f16' },
  { num: 30, id: 'viaduct', name: 'Viaduct', dark: false, layout: 'banner', motif: 'none',
    rail: '#3b1f14', bg: '#f8e6d2', text: '#2c1b12', muted: '#6b5444', accent: '#b4532f',
    bannerBg: '#d9905f', bannerInk: '#2c1b12', wave: '#b4532f', disc: '#b4532f', callBg: '#f8e6d2', callInk: '#3b1f14' },
  { num: 31, id: 'metro', name: 'Metro', dark: false, layout: 'side-left', motif: 'none',
    rail: '#3a2116', bg: '#fbf0e3', text: '#2c1b12', muted: '#6b5444', accent: '#c4623d',
    bannerBg: '#f6e2cf', bannerInk: '#2c1b12', wave: '#c4623d', disc: '#c4623d', callBg: '#c4623d', callInk: '#fff1e2' },
  { num: 35, id: 'hello', name: 'Hello', dark: false, layout: 'banner', motif: 'none',
    rail: '#3a2116', bg: '#fbefe1', text: '#2c1b12', muted: '#6b5444', accent: '#c06440',
    bannerBg: '#d98a62', bannerInk: '#2c1b12', wave: '#c06440', disc: '#c06440', callBg: '#2c1b12', callInk: '#fbefe1' },
  { num: 39, id: 'ink-wash', name: 'Ink Wash', dark: false, layout: 'side-left', motif: 'none',
    rail: '#3a2116', bg: '#f6e6d1', text: '#2c1b12', muted: '#6b5444', accent: '#b85f3d',
    bannerBg: '#efd3b4', bannerInk: '#2c1b12', wave: '#b85f3d', disc: '#b85f3d', callBg: '#b85f3d', callInk: '#fff1e2' },
  { num: 40, id: 'evening', name: 'Evening', dark: true, layout: 'banner', motif: 'none',
    rail: '#2e1a12', bg: '#2f1b13', text: '#f6e3cb', muted: '#d2b294', accent: '#c06a46',
    bannerBg: '#e9b991', bannerInk: '#2c1b12', wave: '#c06a46', disc: '#c06a46', callBg: '#c06a46', callInk: '#fff1e2' },
  { num: 46, id: 'plush', name: 'Plush', dark: false, layout: 'side-left', motif: 'none',
    rail: '#3a2116', bg: '#fdf3e8', text: '#2c1b12', muted: '#6b5444', accent: '#bf6447',
    bannerBg: '#b9603d', bannerInk: '#fbe6cc', wave: '#bf6447', disc: '#bf6447', callBg: '#bf6447', callInk: '#fff1e2' },
  { num: 49, id: 'overpass', name: 'Overpass', dark: true, layout: 'banner', motif: 'none',
    rail: '#3a2016', bg: '#3e2318', text: '#f6e3cb', muted: '#d2b294', accent: '#c06a46',
    bannerBg: '#5a3020', bannerInk: '#f6e3cb', wave: '#c06a46', disc: '#c06a46', callBg: '#f6e3cb', callInk: '#3a2016' },
  { num: 51, id: 'tuxedo-nocturne', name: 'Tuxedo Nocturne', dark: false, layout: 'banner', motif: 'none',
    rail: '#1f1c1a', bg: '#f3eadb', text: '#1f1c1a', muted: '#4a4846', accent: '#c9963c',
    bannerBg: '#f3eadb', bannerInk: '#1f1c1a', wave: '#1f1c1a', disc: '#c9963c', callBg: '#c9963c', callInk: '#1f1c1a' },
  { num: 52, id: 'cocoa-atelier', name: 'Cocoa Atelier', dark: false, layout: 'banner', motif: 'none',
    rail: '#4a2419', bg: '#fbeee6', text: '#3a1d14', muted: '#6e4a3e', accent: '#c0602f',
    bannerBg: '#f3d9cf', bannerInk: '#4a2419', wave: '#c98a83', disc: '#c98a83', callBg: '#c0602f', callInk: '#fff1e2' },
  { num: 53, id: 'gilded-dusk', name: 'Gilded Dusk', dark: false, layout: 'banner', motif: 'none',
    rail: '#3b3836', bg: '#f6eddc', text: '#2e2b28', muted: '#5f5a54', accent: '#c38b2c',
    bannerBg: '#ece2cf', bannerInk: '#2e2b28', wave: '#6b625a', disc: '#c38b2c', callBg: '#c38b2c', callInk: '#2e2b28' },
  { num: 54, id: 'silver-tide', name: 'Silver Tide', dark: false, layout: 'banner', motif: 'none',
    rail: '#5d7487', bg: '#f1f5f8', text: '#2b3e4c', muted: '#506878', accent: '#5b7d93',
    bannerBg: '#dfe9f0', bannerInk: '#2b3e4c', wave: '#a9c3d3', disc: '#a9c3d3', callBg: '#5b7d93', callInk: '#f1f5f8' },
  { num: 55, id: 'apothecary', name: 'Apothecary', dark: false, layout: 'banner', motif: 'none',
    rail: '#9a5038', bg: '#f8efe0', text: '#3a2116', muted: '#6b5444', accent: '#7f9168',
    bannerBg: '#f3e4d0', bannerInk: '#3a2116', wave: '#efc4a8', disc: '#a35a3e', callBg: '#7f9168', callInk: '#f8efe0' },
  { num: 56, id: 'observatory', name: 'Observatory', dark: false, layout: 'banner', motif: 'none',
    rail: '#2f2d29', bg: '#f6eedb', text: '#2a2824', muted: '#5d5850', accent: '#7d8f6a',
    bannerBg: '#3b3934', bannerInk: '#f6eedb', wave: '#e8dcc0', disc: '#c9a86a', callBg: '#7d8f6a', callInk: '#f6eedb' },
  { num: 57, id: 'nocturnal-deco', name: 'Nocturnal Deco', dark: true, layout: 'banner', motif: 'none',
    rail: '#1e2133', bg: '#2a2738', text: '#f1e3cc', muted: '#c9b8a8', accent: '#c99a6a',
    bannerBg: '#1e2133', bannerInk: '#e7c79a', wave: '#9d8090', disc: '#9a6a4c', callBg: '#e7c79a', callInk: '#1e2133' },
  { num: 58, id: 'twilight-plum', name: 'Twilight Plum', dark: true, layout: 'banner', motif: 'none',
    rail: '#1d1a20', bg: '#4a3646', text: '#f4e6e8', muted: '#d9b8bf', accent: '#cfae78',
    bannerBg: '#2e2430', bannerInk: '#f4e6e8', wave: '#4e3a4a', disc: '#cfae78', callBg: '#cfae78', callInk: '#1d1a20' },
  { num: 59, id: 'starry-violet', name: 'Starry Violet', dark: true, layout: 'banner', motif: 'none',
    rail: '#241d33', bg: '#2a2140', text: '#ece4f2', muted: '#c3b6d4', accent: '#b6a3d6',
    bannerBg: '#1f1830', bannerInk: '#ece4f2', wave: '#3a2e55', disc: '#c9a86a', callBg: '#b6a3d6', callInk: '#241d33' },
  // Sheet 8: tortoiseshell art-deco on cream pages (ink black, plum, tan gold, lilac, copper)
  { num: 60, id: 'tortoiseshell-deco', name: 'Tortoiseshell Deco', dark: false, layout: 'banner', motif: 'none',
    rail: '#282628', bg: '#f4ecdc', text: '#282628', muted: '#5a4f55', accent: '#ab7056',
    bannerBg: '#433542', bannerInk: '#f4e4cc', wave: '#a78c9e', disc: '#bd997a', callBg: '#ab7056', callInk: '#fff3e6' },
  // Sheet 11: rosewood art-deco (plum, dusty rose, peach beige, charcoal, black)
  { num: 61, id: 'rosewood-deco', name: 'Rosewood Deco', dark: true, layout: 'banner', motif: 'none',
    rail: '#2d2b2c', bg: '#44353c', text: '#f6e6da', muted: '#deba9f', accent: '#c1837d',
    bannerBg: '#2d2b2c', bannerInk: '#deba9f', wave: '#4e4748', disc: '#c1837d', callBg: '#c1837d', callInk: '#2d2b2c' },
];

/** The user's favourites, shown first in the picker. */
export const FAVOURITE_THEMES = [33, 50, 47, 32, 14, 18, 11, 2];
export const DEFAULT_THEME_ID = 'night-moon';
export const DEFAULT_LIGHT_THEME_ID = 'morning';

function build(s: ThemeSeed): BalsadaTheme {
  const text = ensureContrast(s.text, s.bg, 7);
  const muted = ensureContrast(s.muted, s.bg, 4.6);
  const railDark = isDark(s.rail);
  const railInk = railDark ? ensureContrast(s.dark ? s.text : '#f6eadc', s.rail, 7) : ensureContrast(s.text, s.rail, 7);
  const railMuted = ensureContrast(railDark ? mix(railInk, s.rail, 0.3) : s.muted, s.rail, 4.6);
  const surface = s.dark ? mix(s.bg, s.text, 0.06) : mix(s.bg, '#ffffff', 0.5);
  const surface2 = mix(s.bg, s.text, s.dark ? 0.1 : 0.05);
  const hover = mix(s.bg, s.text, s.dark ? 0.15 : 0.09);
  const bannerInk = ensureContrast(s.bannerInk, s.bannerBg, 7);
  const bannerDark = isDark(s.bannerBg);
  const activeInk = ensureContrast('#fff8f2', s.accent, 4.6);
  const accentText = ensureContrast(s.accent, s.bg, 4.6);

  const vars: Record<string, string> = {
    '--bg': s.bg,
    '--pane-bg': s.dark ? mix(s.bg, s.rail, 0.35) : mix(s.bg, s.text, 0.025),
    '--surface': surface,
    '--surface-2': surface2,
    '--surface-hover': hover,
    '--bubble-ai': surface,
    '--accent-terra': s.accent,
    '--accent-terra-hover': mix(s.accent, s.dark ? '#ffffff' : '#000000', 0.12),
    '--accent-terra-soft': rgba(s.accent, s.dark ? 0.2 : 0.14),
    '--accent-ink': accentText,
    // Filled accent buttons/badges: near-black text if it passes AA on the accent, otherwise cream text on an
    // accent deepened just enough to pass (mid-tone terracottas reach neither colour at 4.5:1).
    '--accent-solid': contrast('#1b1410', s.accent) >= 4.6 ? s.accent : ensureContrast(s.accent, '#fffaf3', 4.6),
    '--on-accent': contrast('#1b1410', s.accent) >= 4.6 ? '#1b1410' : '#fffaf3',
    '--border': rgba(s.text, s.dark ? 0.1 : 0.12),
    '--border-strong': rgba(s.text, s.dark ? 0.2 : 0.24),
    '--text': text,
    '--muted': muted,
    '--pill-bg': surface,
    '--pill-text': text,

    '--rail-bg': s.rail,
    '--rail-ink': railInk,
    '--rail-muted': railMuted,
    '--rail-surface': railDark ? mix(s.rail, railInk, 0.1) : mix(s.rail, s.text, 0.07),

    '--banner-bg': s.bannerBg,
    '--banner-wave': s.wave,
    '--banner-line': rgba(bannerInk, bannerDark ? 0.42 : 0.34),
    '--banner-ink': bannerInk,
    '--banner-muted': ensureContrast(mix(bannerInk, s.bannerBg, 0.28), s.bannerBg, 4.6),
    '--disc': s.disc,
    '--moon': bannerDark ? mix(bannerInk, s.disc, 0.12) : s.accent,
    '--call-bg': s.callBg,
    '--call-ink': ensureContrast(s.callInk, s.callBg, 4.6),
    '--call-ring': s.accent,
    '--rail-active-bg': s.accent,
    '--rail-active-ink': activeInk,
    '--sheet-line': rgba(text, s.dark ? 0.5 : 0.4),
    '--chip-bg': rgba(s.bannerBg, 0.72),
    '--chip-ink': bannerInk,
    '--face-you': hover,
  };
  return { ...s, vars };
}

export const THEMES: BalsadaTheme[] = [...SEEDS, ...COVER_SEEDS].map(build);
const BY_ID = new Map(THEMES.map((t) => [t.id, t]));

export function getTheme(id: string | undefined | null): BalsadaTheme {
  return (id && BY_ID.get(id)) || BY_ID.get(DEFAULT_THEME_ID)!;
}
