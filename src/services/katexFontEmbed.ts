import amsRegular from 'katex/dist/fonts/KaTeX_AMS-Regular.woff2?inline';
import caligraphicBold from 'katex/dist/fonts/KaTeX_Caligraphic-Bold.woff2?inline';
import caligraphicRegular from 'katex/dist/fonts/KaTeX_Caligraphic-Regular.woff2?inline';
import frakturBold from 'katex/dist/fonts/KaTeX_Fraktur-Bold.woff2?inline';
import frakturRegular from 'katex/dist/fonts/KaTeX_Fraktur-Regular.woff2?inline';
import mainBold from 'katex/dist/fonts/KaTeX_Main-Bold.woff2?inline';
import mainBoldItalic from 'katex/dist/fonts/KaTeX_Main-BoldItalic.woff2?inline';
import mainItalic from 'katex/dist/fonts/KaTeX_Main-Italic.woff2?inline';
import mainRegular from 'katex/dist/fonts/KaTeX_Main-Regular.woff2?inline';
import mathBoldItalic from 'katex/dist/fonts/KaTeX_Math-BoldItalic.woff2?inline';
import mathItalic from 'katex/dist/fonts/KaTeX_Math-Italic.woff2?inline';
import sansSerifBold from 'katex/dist/fonts/KaTeX_SansSerif-Bold.woff2?inline';
import sansSerifItalic from 'katex/dist/fonts/KaTeX_SansSerif-Italic.woff2?inline';
import sansSerifRegular from 'katex/dist/fonts/KaTeX_SansSerif-Regular.woff2?inline';
import scriptRegular from 'katex/dist/fonts/KaTeX_Script-Regular.woff2?inline';
import size1Regular from 'katex/dist/fonts/KaTeX_Size1-Regular.woff2?inline';
import size2Regular from 'katex/dist/fonts/KaTeX_Size2-Regular.woff2?inline';
import size3Regular from 'katex/dist/fonts/KaTeX_Size3-Regular.woff2?inline';
import size4Regular from 'katex/dist/fonts/KaTeX_Size4-Regular.woff2?inline';
import typewriterRegular from 'katex/dist/fonts/KaTeX_Typewriter-Regular.woff2?inline';

const KATEX_FONT_FACES: ReadonlyArray<[family: string, style: string, weight: number, dataUrl: string]> = [
  ['KaTeX_AMS', 'normal', 400, amsRegular],
  ['KaTeX_Caligraphic', 'normal', 700, caligraphicBold],
  ['KaTeX_Caligraphic', 'normal', 400, caligraphicRegular],
  ['KaTeX_Fraktur', 'normal', 700, frakturBold],
  ['KaTeX_Fraktur', 'normal', 400, frakturRegular],
  ['KaTeX_Main', 'normal', 700, mainBold],
  ['KaTeX_Main', 'italic', 700, mainBoldItalic],
  ['KaTeX_Main', 'italic', 400, mainItalic],
  ['KaTeX_Main', 'normal', 400, mainRegular],
  ['KaTeX_Math', 'italic', 700, mathBoldItalic],
  ['KaTeX_Math', 'italic', 400, mathItalic],
  ['KaTeX_SansSerif', 'normal', 700, sansSerifBold],
  ['KaTeX_SansSerif', 'italic', 400, sansSerifItalic],
  ['KaTeX_SansSerif', 'normal', 400, sansSerifRegular],
  ['KaTeX_Script', 'normal', 400, scriptRegular],
  ['KaTeX_Size1', 'normal', 400, size1Regular],
  ['KaTeX_Size2', 'normal', 400, size2Regular],
  ['KaTeX_Size3', 'normal', 400, size3Regular],
  ['KaTeX_Size4', 'normal', 400, size4Regular],
  ['KaTeX_Typewriter', 'normal', 400, typewriterRegular],
];

let cachedCss: string | null = null;

/**
 * Build self-contained `@font-face` rules for all KaTeX woff2 fonts so exported
 * standalone HTML renders math accurately offline on any device or OS.
 */
export function getEmbeddedKatexFontFaceCss(): string {
  if (cachedCss !== null) return cachedCss;
  cachedCss = KATEX_FONT_FACES.map(
    ([family, style, weight, dataUrl]) =>
      `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};font-display:block;src:url("${dataUrl}") format("woff2");}`
  ).join('\n');
  return cachedCss;
}
