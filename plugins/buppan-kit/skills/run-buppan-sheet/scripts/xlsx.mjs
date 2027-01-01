// ひな形から組み立てた表を、Excel のファイル（.xlsx）にする。追加の部品を入れずに済むよう、必要な分だけを書く。
// 見た目の決まり（STYLE、COLOR）は、Google の表へ直接足すとき（tsukuru.mjs）にも同じ物を使う。
import { deflateRawSync } from 'node:zlib';

const INK = '#0B3D91', LINE = true;
export const STYLE = {
  見出し: { bold: true, color: '#FFFFFF', bg: '#1F3A5F', middle: true, line: LINE },
  題: { bold: true, size: 14, nowrap: true },
  太字: { bold: true, size: 11, nowrap: true },
  文: {},
  枠: { line: LINE },
  数: { line: LINE, num: '#,##0' },
  小数: { line: LINE, num: '0.0' },
  割合: { line: LINE, num: '0.0%' },
  青: { line: LINE, num: '#,##0', bg: '#EAF2FF', color: INK, bold: true },
  青小数: { line: LINE, num: '#,##0.0##', bg: '#EAF2FF', color: INK, bold: true },
  青割合: { line: LINE, num: '0.0%', bg: '#EAF2FF', color: INK, bold: true },
};
export const COLOR = { 黄: { bg: '#FFF2CC' }, 緑: { bg: '#D9EAD3' }, 赤: { bg: '#F4CCCC' }, 灰: { bg: '#E7E6E6' }, 見本: { color: '#7F7F7F', italic: true } };
export const BORDER = '#D0D5DD';
export const letter = (n) => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + (n - 1) % 26);
export const area = ([r1, c1, r2, c2]) => `${letter(c1)}${r1}${r1 === r2 && c1 === c2 ? '' : `:${letter(c2)}${r2}`}`;

const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const rgb = (c) => `FF${c.slice(1)}`;
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// zip
const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) {
  const parts = [], list = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), raw = Buffer.from(text), d = deflateRawSync(raw), h = Buffer.alloc(30), e = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(0x21, 12);
    h.writeUInt32LE(crc(raw), 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    e.writeUInt32LE(0x02014b50, 0); e.writeUInt16LE(20, 4); h.copy(e, 6, 4, 30); e.writeUInt32LE(at, 42);
    parts.push(h, n, d); list.push(e, n);
    at += 30 + n.length + d.length;
  }
  const dir = Buffer.concat(list), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

function styles() {
  const keys = Object.keys(STYLE), nums = [...new Set(keys.map((k) => STYLE[k].num).filter(Boolean))];
  const font = (s) => `<font>${s.bold ? '<b/>' : ''}${s.italic ? '<i/>' : ''}<sz val="${s.size ?? 10}"/><color rgb="${rgb(s.color ?? '#000000')}"/><name val="Arial"/></font>`;
  const line = ['left', 'right', 'top', 'bottom'].map((k) => `<${k} style="thin"><color rgb="${rgb(BORDER)}"/></${k}>`).join('');
  return `${HEAD}<styleSheet ${NS}><numFmts count="${nums.length}">${nums.map((n, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(n)}"/>`).join('')}</numFmts>`
    + `<fonts count="${keys.length + 1}">${font({})}${keys.map((k) => font(STYLE[k])).join('')}</fonts>`
    + `<fills count="${keys.length + 2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${keys.map((k) => (STYLE[k].bg ? `<fill><patternFill patternType="solid"><fgColor rgb="${rgb(STYLE[k].bg)}"/></patternFill></fill>` : '<fill><patternFill patternType="none"/></fill>')).join('')}</fills>`
    + `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${line}<diagonal/></border></borders>`
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${keys.length + 1}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${keys.map((k, i) => { const s = STYLE[k]; return `<xf numFmtId="${s.num ? 164 + nums.indexOf(s.num) : 0}" fontId="${i + 1}" fillId="${s.bg ? i + 2 : 0}" borderId="${s.line ? 1 : 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="${s.middle ? 'center' : 'top'}"${s.nowrap ? '' : ' wrapText="1"'}/></xf>`; }).join('')}</cellXfs>`
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + `<dxfs count="${Object.keys(COLOR).length}">${Object.values(COLOR).map((c) => `<dxf>${c.color ? `<font>${c.italic ? '<i/>' : ''}<color rgb="${rgb(c.color)}"/></font>` : ''}${c.bg ? `<fill><patternFill patternType="solid"><fgColor rgb="${rgb(c.bg)}"/><bgColor rgb="${rgb(c.bg)}"/></patternFill></fill>` : ''}</dxf>`).join('')}</dxfs></styleSheet>`;
}

function sheetXml(g) {
  const st = (k) => (k ? Object.keys(STYLE).indexOf(k) + 1 : 0);
  const rows = new Map(), put = (r, c, v, k) => { if (!rows.has(r)) rows.set(r, new Map()); rows.get(r).set(c, [v, k]); };
  for (const [r, c, v, k] of g.cells) put(r, c, v, k);
  // 結合した範囲の残りのマスにも、枠と色を付ける
  for (const [r1, c1, r2, c2] of g.merges) for (let r = r1; r <= r2; r += 1) for (let c = c1; c <= c2; c += 1) if (!rows.get(r)?.has(c)) put(r, c, null, rows.get(r1)?.get(c1)?.[1]);
  const body = [...rows].sort((a, b) => a[0] - b[0]).map(([r, cs]) => `<row r="${r}"${g.heights[r] ? ` ht="${g.heights[r]}" customHeight="1"` : ''}>${[...cs].sort((a, b) => a[0] - b[0]).map(([c, [v, k]]) => {
    const at = `<c r="${letter(c)}${r}" s="${st(k)}"`;
    if (v === null || v === undefined || v === '') return `${at}/>`;
    if (typeof v === 'number') return `${at}><v>${v}</v></c>`;
    return v.startsWith('=') ? `${at}><f>${esc(v.slice(1))}</f></c>` : `${at} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  const { freezeRows: fr = 0, freezeCols: fc = 0 } = g;
  const pane = fr || fc ? `<pane${fc ? ` xSplit="${fc}"` : ''}${fr ? ` ySplit="${fr}"` : ''} topLeftCell="${letter(fc + 1)}${fr + 1}" activePane="${fr && fc ? 'bottomRight' : fr ? 'bottomLeft' : 'topRight'}" state="frozen"/>` : '';
  const rules = g.lists.map((l) => `<dataValidation type="${l.choices ? 'list' : 'decimal'}" allowBlank="1" showErrorMessage="1" errorTitle="入れられない値" error="${esc(l.hint)}" sqref="${area(l.at)}"><formula1>${l.choices ? `&quot;${esc(l.choices.join(','))}&quot;` : l.min}</formula1>${l.choices ? '' : `<formula2>${l.max}</formula2>`}</dataValidation>`);
  return `${HEAD}<worksheet ${NS}><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView${g.freeform ? ' showGridLines="0"' : ''} workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>`
    + `<cols>${g.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"${g.cols[i] ? ` style="${st(g.cols[i])}"` : ''}/>`).join('')}</cols><sheetData>${body}</sheetData>`
    + (g.merges.length ? `<mergeCells count="${g.merges.length}">${g.merges.map((m) => `<mergeCell ref="${area(m)}"/>`).join('')}</mergeCells>` : '')
    + g.paints.map((p, i) => `<conditionalFormatting sqref="${area(p.at)}"><cfRule type="expression" dxfId="${Object.keys(COLOR).indexOf(p.color)}" priority="${i + 1}"><formula>${esc(p.when.slice(1))}</formula></cfRule></conditionalFormatting>`).join('')
    + (rules.length ? `<dataValidations count="${rules.length}">${rules.join('')}</dataValidations>` : '')
    + '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
}

export function toXlsx(grids) {
  const each = (f) => grids.map((g, i) => f(g, i + 1)).join('');
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${each((_, n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)}</Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook ${NS} xmlns:r="${REL}"><sheets>${each((g, n) => `<sheet name="${esc(g.name)}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${each((_, n) => `<Relationship Id="rId${n}" Type="${REL}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}<Relationship Id="rId${grids.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', styles()],
    ...grids.map((g, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(g)]),
  ]);
}
