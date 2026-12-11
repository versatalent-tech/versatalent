import { promises as fs } from 'fs';
import path from 'path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFEmbeddedPage, type PDFFont, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';

/**
 * The VIP welcome letter posted with a membership card: the designed A5 page
 * (src/assets/vip-letter/template.pdf, one 300 dpi image), with its two
 * "[First Name]" spots and the QR box painted over in white and filled in.
 *
 * Positions are in the template image's pixels (1748 × 2480) and converted to
 * PDF points, so they line up with the artwork exactly.
 */

const ASSETS = path.join(process.cwd(), 'src', 'assets', 'vip-letter');

const IMAGE = { width: 1748, height: 2480 };
const PAGE = { width: 419.5276, height: 595.2756 };
const SX = PAGE.width / IMAGE.width;
const SY = PAGE.height / IMAGE.height;
const pt = (px: number) => px * SX;
const ptY = (pxFromTop: number) => PAGE.height - pxFromTop * SY;

/** The letter's text colour, sampled from the artwork */
const INK = rgb(32 / 255, 32 / 255, 32 / 255);
const WHITE = rgb(1, 1, 1);
/** EB Garamond's capital height, as a share of the font size */
const CAP_HEIGHT = 0.65;
/** Text can run to here (px) before the right margin */
const RIGHT_EDGE_PX = 1640;

/** Where a name goes: the white patch over "[First Name]", and where the new text sits */
interface NameSpot {
  cover: { x0: number; y0: number; x1: number; y1: number };
  x: number;
  baseline: number;
  capHeight: number;
  italic: boolean;
  /** The punctuation that followed the placeholder, put back after the name */
  after: string;
}

const NAME_SPOTS: NameSpot[] = [
  // "Dear [First Name],"
  { cover: { x0: 266, y0: 500, x1: 575, y1: 576 }, x: 272, baseline: 550, capHeight: 38, italic: true, after: ',' },
  // "We are delighted to have you with us, [First Name]."
  { cover: { x0: 784, y0: 1232, x1: 1025, y1: 1294 }, x: 785, baseline: 1269, capHeight: 30, italic: false, after: '.' },
];

/** Inside the QR box's border: painted white, then the QR code is centred in it */
const QR_BOX = { x0: 1259, y0: 1830, x1: 1527, y1: 2097 };
const QR_SIZE_PX = 236;

export interface WelcomeLetter {
  firstName: string;
  /** Where the QR code takes them: their member pass */
  passUrl: string;
}

let assets: Promise<{ template: Uint8Array; regular: Uint8Array; italic: Uint8Array }> | null = null;
function loadAssets() {
  assets ??= Promise.all([
    fs.readFile(path.join(ASSETS, 'template.pdf')),
    fs.readFile(path.join(ASSETS, 'EBGaramond-Regular.ttf')),
    fs.readFile(path.join(ASSETS, 'EBGaramond-Italic.ttf')),
  ]).then(([template, regular, italic]) => ({ template, regular, italic }));
  return assets;
}

function whiteOut(page: PDFPage, box: { x0: number; y0: number; x1: number; y1: number }) {
  page.drawRectangle({ x: pt(box.x0), y: ptY(box.y1), width: pt(box.x1 - box.x0), height: (box.y1 - box.y0) * SY, color: WHITE });
}

function drawName(page: PDFPage, spot: NameSpot, name: string, font: PDFFont) {
  whiteOut(page, spot.cover);
  const text = `${name}${spot.after}`;
  // The size that gives the artwork's capital height, made smaller only if a long name would run into the margin
  let size = (spot.capHeight * SY) / CAP_HEIGHT;
  const room = pt(RIGHT_EDGE_PX - spot.x);
  const width = font.widthOfTextAtSize(text, size);
  if (width > room) size *= room / width;
  page.drawText(text, { x: pt(spot.x), y: ptY(spot.baseline), size, font, color: INK });
}

/** One page per letter, in the order given */
export async function buildWelcomeLetters(letters: WelcomeLetter[]): Promise<Uint8Array> {
  const { template, regular, italic } = await loadAssets();
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(letters.length === 1 ? `VersaTalent VIP welcome: ${letters[0].firstName}` : 'VersaTalent VIP welcome letters');
  pdf.setAuthor('VersaTalent');
  // Who each page is for and the pass its QR opens, in page order
  pdf.setKeywords([letters.map((l) => `${l.firstName} ${l.passUrl}`).join(' | ')]);

  const [artwork]: PDFEmbeddedPage[] = await pdf.embedPdf(template, [0]);
  // Whole fonts: pdf-lib's subsetting drops glyphs from EB Garamond
  const fonts = {
    regular: await pdf.embedFont(regular),
    italic: await pdf.embedFont(italic),
  };

  for (const letter of letters) {
    const page = pdf.addPage([PAGE.width, PAGE.height]);
    page.drawPage(artwork, { x: 0, y: 0, width: PAGE.width, height: PAGE.height });
    for (const spot of NAME_SPOTS) drawName(page, spot, letter.firstName, spot.italic ? fonts.italic : fonts.regular);

    whiteOut(page, QR_BOX);
    const png = await QRCode.toBuffer(letter.passUrl, { errorCorrectionLevel: 'M', margin: 1, width: 600, color: { dark: '#202020', light: '#ffffff' } });
    const qr = await pdf.embedPng(png);
    const cx = (QR_BOX.x0 + QR_BOX.x1) / 2;
    const cy = (QR_BOX.y0 + QR_BOX.y1) / 2;
    page.drawImage(qr, {
      x: pt(cx - QR_SIZE_PX / 2),
      y: ptY(cy + QR_SIZE_PX / 2),
      width: pt(QR_SIZE_PX),
      height: QR_SIZE_PX * SY,
    });
  }
  return pdf.save();
}

/** The first word of a member's name, for "Dear Maria," */
export function letterFirstName(name: string | null | undefined, fallback: string): string {
  const first = (name ?? '').trim().split(/\s+/)[0];
  return first || fallback.trim().split(/\s+/)[0] || 'Member';
}
