import { promises as fs } from 'fs';
import path from 'path';
import fontkit from '@pdf-lib/fontkit';
import {
  PDFDocument,
  clip,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import { LOGO_WHITE_PNG } from '../tickets/template/assets.ts';

/**
 * A talent's comp card: an A5 card, two sides, in the website's look.
 *
 * Front: the cover photo across the whole page, the name in Bebas Neue over a
 * dark fade, the framed logo. Back: up to four photos, the measurements and
 * the agency's contact details on black.
 *
 * Photos are cropped to their boxes inside the PDF (no image library needed
 * on the server), so they must be JPEG or PNG.
 */

export interface CompCardInput {
  name: string;
  /** e.g. "Model · Leeds, UK" */
  subtitle: string | null;
  /** Label → value, in order (Height, Chest/Bust, ...) */
  measurements: Record<string, string>;
  cover: Uint8Array;
  photos: Uint8Array[];
  contact: { email: string; website: string; instagram: string };
}

export const MAX_BACK_PHOTOS = 4;

/** A5 in points */
const PAGE = { width: 419.53, height: 595.28 };
const MARGIN = 26;
const BLACK = rgb(0, 0, 0);
const WHITE = rgb(1, 1, 1);
const GOLD = rgb(212 / 255, 175 / 255, 55 / 255);
const GREY = rgb(0.62, 0.62, 0.62);

const ASSETS = path.join(process.cwd(), 'src', 'assets', 'comp-card');

export type PhotoFormat = 'jpg' | 'png';

/** JPEG or PNG, from the file's first bytes; anything else can't go in the PDF */
export function photoFormat(bytes: Uint8Array): PhotoFormat | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  return null;
}

/** The standard PDF fonts only cover Western European characters; swap the rest */
export function printable(text: string): string {
  return text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

/** Boxes for the back's photos: 1 fills the area, 2 or 3 side by side, 4 in a grid */
export function photoBoxes(count: number, area: { x: number; y: number; width: number; height: number }, gap = 6) {
  const n = Math.max(0, Math.min(count, MAX_BACK_PHOTOS));
  if (n === 0) return [];
  const cols = n === 4 ? 2 : n;
  const rows = n === 4 ? 2 : 1;
  const w = (area.width - gap * (cols - 1)) / cols;
  const h = (area.height - gap * (rows - 1)) / rows;
  const boxes = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    boxes.push({ x: area.x + c * (w + gap), y: area.y + area.height - (r + 1) * h - r * gap, width: w, height: h });
  }
  return boxes;
}

/** Draw an image filling the box, cropped to it (like CSS object-fit: cover) */
function drawCover(page: PDFPage, image: PDFImage, box: { x: number; y: number; width: number; height: number }, focusY = 0.35) {
  const scale = Math.max(box.width / image.width, box.height / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  const x = box.x + (box.width - w) / 2;
  // focusY: which part of the photo stays in view vertically (0 top, 1 bottom); faces sit high
  const y = box.y + box.height - h + (h - box.height) * focusY;
  page.pushOperators(pushGraphicsState(), rectangle(box.x, box.y, box.width, box.height), clip(), endPath());
  page.drawImage(image, { x, y, width: w, height: h });
  page.pushOperators(popGraphicsState());
}

/** Shrink a line of text until it fits the width */
function fitSize(font: PDFFont, text: string, max: number, min: number, width: number): number {
  let size = max;
  while (size > min && font.widthOfTextAtSize(text, size) > width) size -= 1;
  return size;
}

/** The website's framed logo: the white mark inside gold corner marks */
function framedLogo(page: PDFPage, logo: PDFImage, x: number, y: number, size: number) {
  const pad = size * 0.22;
  page.drawImage(logo, { x: x + pad, y: y + pad, width: size - pad * 2, height: size - pad * 2 });
  const arm = size * 0.22;
  const t = 0.8;
  for (const [cx, cy, dx, dy] of [
    [x, y + size, 1, -1],
    [x + size, y + size, -1, -1],
    [x, y, 1, 1],
    [x + size, y, -1, 1],
  ] as const) {
    page.drawLine({ start: { x: cx, y: cy }, end: { x: cx + arm * dx, y: cy }, thickness: t, color: GOLD, opacity: 0.85 });
    page.drawLine({ start: { x: cx, y: cy }, end: { x: cx, y: cy + arm * dy }, thickness: t, color: GOLD, opacity: 0.85 });
  }
}

/** Draw text with extra space between the letters (the eyebrow and label style) */
function spacedText(page: PDFPage, text: string, o: { x: number; y: number; size: number; font: PDFFont; color: ReturnType<typeof rgb>; spacing: number }) {
  let x = o.x;
  for (const ch of text) {
    page.drawText(ch, { x, y: o.y, size: o.size, font: o.font, color: o.color });
    x += o.font.widthOfTextAtSize(ch, o.size) + o.spacing;
  }
}

/** A gold eyebrow label with a short rule before it, as on the website */
function eyebrow(page: PDFPage, font: PDFFont, text: string, x: number, y: number, size = 7) {
  page.drawLine({ start: { x, y: y + size * 0.35 }, end: { x: x + 16, y: y + size * 0.35 }, thickness: 0.8, color: GOLD });
  spacedText(page, text.toUpperCase(), { x: x + 22, y, size, font, color: GOLD, spacing: size * 0.3 });
}

async function embedPhoto(pdf: PDFDocument, bytes: Uint8Array): Promise<PDFImage> {
  const format = photoFormat(bytes);
  if (format === 'jpg') return pdf.embedJpg(bytes);
  if (format === 'png') return pdf.embedPng(bytes);
  throw new Error('Photos must be JPEG or PNG');
}

export async function buildCompCard(input: CompCardInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`${printable(input.name)} - comp card`);
  pdf.setAuthor('VersaTalent');
  pdf.setCreator('VersaTalent');

  const font = async (file: string) => pdf.embedFont(await fs.readFile(path.join(ASSETS, file)), { subset: true });
  const display = await font('BebasNeue-Regular.ttf');
  const body = await font('Montserrat-Regular.ttf');
  const bold = await font('Montserrat-SemiBold.ttf');
  const logo = await pdf.embedPng(Buffer.from(LOGO_WHITE_PNG, 'base64'));
  const cover = await embedPhoto(pdf, input.cover);
  const photos = await Promise.all(input.photos.slice(0, MAX_BACK_PHOTOS).map((p) => embedPhoto(pdf, p)));
  const name = printable(input.name).toUpperCase();
  const textWidth = PAGE.width - MARGIN * 2;

  // ---- Front ---------------------------------------------------------------
  const front = pdf.addPage([PAGE.width, PAGE.height]);
  front.drawRectangle({ x: 0, y: 0, width: PAGE.width, height: PAGE.height, color: BLACK });
  drawCover(front, cover, { x: 0, y: 0, width: PAGE.width, height: PAGE.height }, 0.3);
  // A dark fade at the bottom so the name always reads
  const steps = 24;
  const fade = 230;
  for (let i = 0; i < steps; i++) {
    front.drawRectangle({ x: 0, y: (fade / steps) * i, width: PAGE.width, height: fade / steps + 0.5, color: BLACK, opacity: 0.85 * (1 - i / steps) });
  }
  front.drawRectangle({ x: 0, y: PAGE.height - 70, width: PAGE.width, height: 70, color: BLACK, opacity: 0.25 });
  framedLogo(front, logo, MARGIN, PAGE.height - MARGIN - 34, 34);

  const nameSize = fitSize(display, name, 64, 28, textWidth);
  const subtitle = input.subtitle ? printable(input.subtitle) : null;
  const nameY = MARGIN + (subtitle ? 22 : 8);
  front.drawText(name, { x: MARGIN, y: nameY, size: nameSize, font: display, color: WHITE });
  eyebrow(front, bold, 'VersaTalent', MARGIN, nameY + nameSize * 0.78 + 8);
  if (subtitle) front.drawText(subtitle, { x: MARGIN, y: MARGIN + 4, size: 9, font: body, color: WHITE, opacity: 0.8 });

  // ---- Back ----------------------------------------------------------------
  const back = pdf.addPage([PAGE.width, PAGE.height]);
  back.drawRectangle({ x: 0, y: 0, width: PAGE.width, height: PAGE.height, color: BLACK });

  const headY = PAGE.height - MARGIN - 20;
  const backName = fitSize(display, name, 26, 16, textWidth - 60);
  back.drawText(name, { x: MARGIN, y: headY, size: backName, font: display, color: WHITE });
  framedLogo(back, logo, PAGE.width - MARGIN - 26, headY - 4, 26);

  // Measurements: label in gold, value in white, up to five per row
  const entries = Object.entries(input.measurements).filter(([, v]) => v.trim() !== '');
  const perRow = 5;
  const rowsOfMeasurements = Math.ceil(entries.length / perRow);
  const footerTop = MARGIN + 30;
  const measureTop = footerTop + 14 + rowsOfMeasurements * 30;
  const colWidth = textWidth / perRow;
  entries.forEach(([label, value], i) => {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    const x = MARGIN + col * colWidth;
    const y = measureTop - row * 30;
    spacedText(back, printable(label).toUpperCase(), { x, y: y - 8, size: 6, font: bold, color: GOLD, spacing: 0.6 });
    const v = printable(value);
    back.drawText(v, { x, y: y - 21, size: fitSize(body, v, 10, 6, colWidth - 6), font: body, color: WHITE });
  });

  // Photos fill the space between the name and the measurements
  const photoTop = headY - 14;
  const photoBottom = (entries.length ? measureTop + 6 : footerTop + 14);
  const boxes = photoBoxes(photos.length, { x: MARGIN, y: photoBottom, width: textWidth, height: photoTop - photoBottom });
  boxes.forEach((box, i) => drawCover(back, photos[i], box));

  // Footer: the agency's details
  back.drawLine({ start: { x: MARGIN, y: footerTop }, end: { x: PAGE.width - MARGIN, y: footerTop }, thickness: 0.5, color: GOLD, opacity: 0.6 });
  spacedText(back, 'VERSATALENT MANAGEMENT', { x: MARGIN, y: MARGIN + 10, size: 7, font: bold, color: WHITE, spacing: 1.2 });
  const contact = printable(`${input.contact.email}   ${input.contact.website}   ${input.contact.instagram}`);
  back.drawText(contact, { x: MARGIN, y: MARGIN - 1, size: fitSize(body, contact, 7.5, 5.5, textWidth), font: body, color: GREY });

  return pdf.save();
}
