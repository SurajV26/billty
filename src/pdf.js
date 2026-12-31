import { charges, conditions, dateLabel, goodsText, modes, toPaise, totals } from './model.js';

const pageWidth = 841.89;
const pageHeight = 595.28;
const resolution = 4;
const formWidth = 630;
const formHeight = 447;
const printMargin = 18;

const ink = '#141414';
const entryInk = '#224b91';
const writingFamily = '"Kalam", cursive';
const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const amount = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cash = value => value === '' || value == null ? '' : amount.format(toPaise(value) / 100);
const join = (parts, separator = ', ') => parts.filter(Boolean).join(separator);

function loadImage(src) {
  return new Promise(resolve => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    if (src) image.src = src;
    else resolve(null);
  });
}

export async function renderBilty(record, pageResolution = resolution) {
  const goods = goodsText(record);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(pageWidth * pageResolution);
  canvas.height = Math.round(pageHeight * pageResolution);
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.scale(canvas.width / pageWidth, canvas.height / pageHeight);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, pageWidth, pageHeight);
  const fit = Math.min((pageWidth - 2 * printMargin) / formWidth, (pageHeight - 2 * printMargin) / formHeight);
  ctx.translate((pageWidth - formWidth * fit) / 2, (pageHeight - formHeight * fit) / 2);
  ctx.scale(fit, fit);

  function rule(x1, y1, x2, y2, weight = .62, dotted = false) {
    ctx.beginPath();
    ctx.strokeStyle = dotted ? '#696969' : ink;
    ctx.lineWidth = weight;
    ctx.setLineDash(dotted ? [1.1, 1.35] : []);
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function outline(x, y, w, h, weight = .62) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = weight;
    ctx.strokeRect(x, y, w, h);
  }

  function font(size, bold, handwritten = false) {
    ctx.font = (handwritten ? '400 ' : bold ? '800 ' : '500 ') + size + 'px ' + (handwritten ? writingFamily : 'Arial, sans-serif');
  }

  function writeLine(value, x, middleY, w, handwritten) {
    if (!handwritten) {
      ctx.fillText(value, x, middleY, w);
      return;
    }
    // Center the pen strokes within the row using the visible glyph bounds.
    const { actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent } = ctx.measureText(value);
    ctx.fillText(value, x, middleY + (ascent - descent) / 2, w);
  }

  function entry(value, x, y, w, h, { size = 9, min = 6.5, bold = false, align = 'left', color = entryInk, handwritten = true } = {}) {
    if (value == null || value === '' || w <= 0) return;
    value = String(value).replace(/\s+/g, ' ').trim();
    font(size, bold, handwritten);
    while (size > min && ctx.measureText(value).width > w) {
      size = Math.max(min, size - .4);
      font(size, bold, handwritten);
    }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = handwritten ? 'alphabetic' : 'middle';
    const anchor = align === 'center' ? x + w / 2 : align === 'right' ? x + w : x;
    writeLine(value, anchor, y + h / 2, w, handwritten);
  }

  function label(value, x, y, w, h, options = {}) {
    entry(value, x, y, w, h, { size: 7.6, min: 6, bold: true, color: ink, handwritten: false, ...options });
  }

  function wrap(value, w) {
    return String(value).trim().split(/\r?\n+/).flatMap(paragraph => {
      const lines = [];
      let line = '';
      for (const word of paragraph.trim().split(/\s+/)) {
        const next = line ? line + ' ' + word : word;
        if (ctx.measureText(next).width <= w) {
          line = next;
          continue;
        }
        if (line) lines.push(line);
        line = '';
        if (ctx.measureText(word).width <= w) {
          line = word;
          continue;
        }
        const letters = graphemes ? Array.from(graphemes.segment(word), part => part.segment) : word;
        for (const character of letters) {
          if (line && ctx.measureText(line + character).width > w) {
            lines.push(line);
            line = '';
          }
          line += character;
        }
      }
      if (line) lines.push(line);
      return lines;
    });
  }

  function paragraph(value, x, y, w, h, { size = 10, min = 5.4, bold = false, color = entryInk,
    align = 'left', center = false, guide = 0, handwritten = true } = {}) {
    if (!value) return;
    const content = String(value).trim();
    let lines;
    let spacing;
    for (;;) {
      font(size, bold, handwritten);
      lines = wrap(content, w);
      spacing = guide && lines.length <= Math.floor(h / guide) ? guide : size * 1.18;
      if (lines.length * spacing <= h + .001 || size <= min) break;
      size = Math.max(min, size - .4);
    }
    if (lines.length * spacing > h + .001) {
      // Dense entries still fit on the form. Reflow at the available line count,
      // scaling long lines horizontally so every entered character is printed.
      const count = Math.max(1, Math.floor(h / (size * 1.13)));
      const chunks = lines.length / count;
      lines = Array.from({ length: count }, (_, i) =>
        lines.slice(Math.floor(i * chunks), Math.floor((i + 1) * chunks)).join(' '));
      spacing = h / count;
    }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = handwritten ? 'alphabetic' : 'middle';
    const anchor = align === 'center' ? x + w / 2 : x;
    const top = center ? y + (h - lines.length * spacing) / 2 : y;
    lines.forEach((line, i) => {
      writeLine(line, anchor, top + (i + .5) * spacing, w, handwritten);
    });
  }

  function inline(caption, value, x, y, w, h, labelWidth, guided = false) {
    label(caption, x, y, labelWidth - 3, h);
    if (guided) rule(x + labelWidth, y + h - 2, x + w, y + h - 2, .42, true);
    entry(value, x + labelWidth, y, w - labelWidth, h, { size: 9.2, min: 6 });
  }

  function check(x, y, selected, boxSize = 7) {
    outline(x, y, boxSize, boxSize, .62);
    if (selected) {
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = entryInk;
      ctx.lineWidth = 1.15;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.moveTo(x + boxSize * .15, y + boxSize * .49);
      ctx.lineTo(x + boxSize * .40, y + boxSize * .74);
      ctx.lineTo(x + boxSize * .86, y + boxSize * .18);
      ctx.stroke();
      ctx.restore();
    }
  }

  function placeImage(image, x, y, w, h) {
    if (!image) return;
    const ratio = Math.min(w / image.width, h / image.height);
    const imageW = image.width * ratio;
    const imageH = image.height * ratio;
    ctx.drawImage(image, x + (w - imageW) / 2, y + (h - imageH) / 2, imageW, imageH);
  }

  const company = record.company || {};
  const [logo, signature] = await Promise.all([
    loadImage(company.logo), loadImage(company.signature), document.fonts.load('400 16px "Kalam"', 'Aa012 Ā हिन्दी'),
  ]);
  const calculated = totals(record);
  const asPerBill = Object.hasOwn(record, 'billTotal');
  const hasCharges = asPerBill ? record.billTotal !== '' : [...charges, ['tax']].some(([key]) => record[key] !== '' && record[key] != null);
  const headerStart = 15;
  const partyStart = 80;
  const goodsStart = 179;
  const bottomStart = 348;
  const companyEnd = 375;
  const middle = 279;
  const goodsEnd = 257;
  const chargesStart = 438;

  label('GSTIN' + (company.gstin ? ' : ' + company.gstin : ''), 4, 0, 200, 15, { size: 9.2 });
  label(company.heading, 207, 0, 218, 15, { size: 9.2, align: 'center' });
  label('PAN No.' + (company.pan ? ' : ' + company.pan : ''), 429, 0, 197, 15, { size: 9.2, align: 'right' });

  rule(companyEnd, headerStart, companyEnd, partyStart, 1);
  const logoSpace = logo ? 91 : 0;
  placeImage(logo, 6, headerStart, 82, partyStart - headerStart - 4);
  const titleX = logoSpace + 6;
  const titleW = companyEnd - titleX - 6;
  const numbers = join([company.mobile1, company.mobile2, company.mobile3], '  ·  ');
  const phone = numbers && 'Mob: ' + numbers;
  const contact = join([phone, company.email], '  ·  ');
  const splitContact = !!(company.mobile3 && company.email);
  const hasCompanyDetails = company.tagline || company.address || contact;
  label((company.name || 'Transport Bilty').toUpperCase(), titleX, hasCompanyDetails ? 15 : 24, titleW,
    hasCompanyDetails ? 25 : 47, { size: 24, min: 13.5, align: 'center' });

  if (company.tagline) {
    font(8.3, true);
    const taglineWidth = Math.min(titleW, ctx.measureText(company.tagline).width + 15);
    const taglineX = titleX + (titleW - taglineWidth) / 2;
    ctx.fillStyle = ink;
    ctx.fillRect(taglineX, 40, taglineWidth, 10);
    label(company.tagline, taglineX + 4, 40, taglineWidth - 8, 10, { size: 8.3, align: 'center', color: '#fff' });
  }
  const addressTop = company.tagline ? 51 : 42;
  const contactTop = splitContact ? 65 : 69;
  paragraph(company.address, titleX, addressTop, titleW, (contact ? contactTop : 78) - addressTop, {
    size: 8.2, min: 5.6, align: 'center', center: true, color: ink, handwritten: false,
  });
  entry(splitContact ? phone : contact, titleX, contactTop, titleW, splitContact ? 7 : 10,
    { size: 7.3, min: 5.5, align: 'center', color: ink, handwritten: false });
  if (splitContact) entry(company.email, titleX, 72, titleW, 7, { size: 7.1, min: 5.5, align: 'center', color: ink, handwritten: false });

  const routeWidth = (formWidth - companyEnd) / 2;
  rule(companyEnd + routeWidth, headerStart, companyEnd + routeWidth, partyStart, .8);
  for (const y of [27, 48, 60]) rule(companyEnd, y, formWidth, y, .76);
  [['DATE', dateLabel(record.date), 0, 15], ['DOCKET NO.', record.docket, 1, 15],
    ['FROM', record.from, 0, 48], ['TO', record.to, 1, 48]].forEach(([caption, value, i, y]) => {
    const x = companyEnd + i * routeWidth + 5;
    label(caption, x, y, routeWidth - 10, 12, { size: 8.4, align: 'center' });
    paragraph(value, x, y + 13, routeWidth - 10, 18, { size: 11.7, min: 6.5, align: 'center', center: true, bold: caption === 'DOCKET NO.' });
  });

  rule(0, partyStart, formWidth, partyStart, 1);
  rule(middle, partyStart, middle, goodsStart, 1);
  function party(title, partyDetails = {}, x, w) {
    const rail = 19;
    const start = x + rail + 6;
    const inner = x + w - start - 6;
    rule(x + rail, partyStart, x + rail, goodsStart, .82);
    [...title].forEach((letter, i) => {
      label(letter, x, partyStart + 6 + i * 9.5, rail, 9.5, { size: 8.9, align: 'center' });
    });

    inline('M/s.', partyDetails.name, start, 81.5, inner, 15, 24, true);
    for (let y = 108; y <= 147; y += 13) rule(start, y, start + inner, y, .46, true);
    const address = partyDetails.address || '';
    const words = value => ' ' + String(value || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim() + ' ';
    const printedAddress = words(address);
    const [city, state, pin] = [partyDetails.city, partyDetails.state, partyDetails.pin]
      .map(value => value && !printedAddress.includes(words(value)) ? value : '');
    const locality = join([join([city, state]), pin], ' ');
    paragraph(join([address, locality], '\n'), start, 95, inner, 52, { size: 10.6, guide: 13 });

    const contactW = inner * .58;
    inline('Contact Person', partyDetails.contact, start, 148, contactW - 2, 15, 57, true);
    inline('M. No.', partyDetails.mobile, start + contactW, 148, inner - contactW, 15, 27, true);
    inline('GSTIN', partyDetails.gstin, start, 163, inner, 15, 28, true);
  }
  party('CONSIGNOR', record.consignor, 0, middle);
  party('CONSIGNEE', record.consignee, middle, formWidth - middle);

  const packageCols = [
    [0, 51, 'No. of Pkgs.', record.packages], [51, 115, 'Type of Pkgs.', record.packageType],
    [115, 185, 'Actual Weight', record.actualWeight], [185, goodsEnd, 'Chargeable', record.chargeable],
  ];
  const packageEnd = 239;
  const goodsCaptionEnd = 192;
  const paymentStart = 278;
  rule(0, goodsStart, formWidth, goodsStart, 1);
  rule(0, goodsCaptionEnd, formWidth, goodsCaptionEnd);
  rule(0, packageEnd, goodsEnd, packageEnd, .82);
  packageCols.forEach(([x, nextX, caption, value]) => {
    if (x) rule(x, goodsStart, x, asPerBill ? goodsCaptionEnd : packageEnd);
    label(caption, x + 2, goodsStart, nextX - x - 4, goodsCaptionEnd - goodsStart, { align: 'center' });
    if (!asPerBill) paragraph(value, x + 4, goodsCaptionEnd + 4, nextX - x - 8, packageEnd - goodsCaptionEnd - 8,
      { size: 11, min: 7, align: 'center', center: true });
  });
  if (asPerBill) entry('As Per Bill', 5, goodsCaptionEnd + 4, goodsEnd - 10, packageEnd - goodsCaptionEnd - 8,
    { size: 18, min: 16, align: 'center' });
  rule(goodsEnd, goodsStart, goodsEnd, bottomStart, .85);
  rule(chargesStart, goodsStart, chargesStart, formHeight, .92);
  label(asPerBill ? 'Description (Refer to Bill)' : 'Description (Said to Contain)', goodsEnd + 4, goodsStart, chargesStart - goodsEnd - 8,
    goodsCaptionEnd - goodsStart, { align: 'center' });
  if (!asPerBill) paragraph(goods.description, goodsEnd + 6, goodsCaptionEnd + 5, chargesStart - goodsEnd - 12,
    paymentStart - goodsCaptionEnd - 9, { size: 11.3, min: 6.1 });

  const detailSplit = 166;
  const lorryStart = 265;
  rule(0, 252, goodsEnd, 252);
  rule(0, lorryStart, goodsEnd, lorryStart);
  rule(detailSplit, packageEnd, detailSplit, 252);
  rule(detailSplit, lorryStart, detailSplit, bottomStart, .76);
  inline('Invoice No.', record.invoice, 4, packageEnd, detailSplit - 7, 13, 50);
  inline('Size', record.size, detailSplit + 4, packageEnd, goodsEnd - detailSplit - 7, 13, 24);
  inline('Invoice Value', cash(record.invoiceValue), 4, 252, goodsEnd - 8, 13, 63);
  inline('Service Tax Paid By', record.taxPaidBy, 4, lorryStart, detailSplit - 8, 13, 82);
  rule(0, paymentStart, goodsEnd, paymentStart);
  label('Lorry No.', detailSplit + 4, lorryStart, goodsEnd - detailSplit - 8, 13, { align: 'center' });
  paragraph(record.truck, detailSplit + 6, paymentStart + 3, goodsEnd - detailSplit - 12, bottomStart - paymentStart - 7,
    { size: 15, min: 7, align: 'center', center: true, bold: true });

  const payerChecks = [['Transport', 5, 284, 52], ['Consignor', 5, 300, 51], ['Consignee', 88, 292, 51]];
  payerChecks.forEach(([name, x, y, w]) => {
    label(name, x, y - 1, w - 2, 10);
    check(x + w, y, record.selection === name);
  });
  rule(0, 312, detailSplit, 312);
  rule(0, 330, detailSplit, 330);
  inline('TIN No.', record.tin, 4, 312, detailSplit - 8, 18, 38);
  inline(asPerBill ? 'E-Way Bill No.' : 'Way Bill No.', record.waybill, 4, 330, detailSplit - 8, 18, 54);

  const paymentW = chargesStart - goodsEnd;
  const paymentLabelW = 72;
  rule(goodsEnd, paymentStart, chargesStart, paymentStart, .86);
  label('MODE OF PAYMENT', goodsEnd + 4, paymentStart, paymentW - 8, 14, { size: 8.3, align: 'center' });
  rule(goodsEnd + paymentLabelW, paymentStart + 14, goodsEnd + paymentLabelW, bottomStart);
  modes.forEach((mode, i) => {
    const y = paymentStart + 14 + i * 14;
    rule(goodsEnd, y, chargesStart, y);
    label(i === 3 ? 'COD/DOD/Rs.' : mode, goodsEnd + 4, y, paymentLabelW - 8, 14);
    if (record.mode === mode) {
      check(goodsEnd + paymentLabelW + 5, y + 3.5, true);
      if (i === 3) entry(cash(record.codAmount), goodsEnd + paymentLabelW + 18, y, paymentW - paymentLabelW - 22, 14);
    }
  });

  const chargeW = formWidth - chargesStart;
  const heads = [80, 54, chargeW - 134];
  label('Insurance Company', chargesStart + 3, goodsStart, chargeW - 6, goodsCaptionEnd - goodsStart, { align: 'center' });
  entry(record.insuranceCompany, chargesStart + 4, 192, chargeW - 8, 13, { size: 9.1 });
  for (const y of [205, 217, 229, 242]) rule(chargesStart, y, formWidth, y);
  const policyW = 119;
  rule(chargesStart + policyW, 205, chargesStart + policyW, 217);
  inline('POLICY NO.', record.policyNumber, chargesStart + 4, 205, policyW - 7, 12, 43);
  inline('Date', dateLabel(record.insuranceDate), chargesStart + policyW + 3, 205, chargeW - policyW - 6, 12, 23);
  inline('INSURANCE VALUE', cash(record.insuranceValue), chargesStart + 4, 217, chargeW - 8, 12, 76);

  const amountsX = chargesStart + heads[0];
  const instructionsX = amountsX + heads[1];
  rule(amountsX, 229, amountsX, bottomStart);
  rule(instructionsX, 229, instructionsX, bottomStart);
  label('CHARGES', chargesStart + 4, 229, heads[0] - 8, 13);
  label(asPerBill ? 'AMOUNT' : 'FREIGHT', amountsX + 3, 229, heads[1] - 6, 13, { align: 'center' });
  label('INSTRUCTIONS', instructionsX + 3, 229, heads[2] - 6, 13, { align: 'center' });
  if (asPerBill) {
    const totalStart = 326;
    const captions = [...charges.map(([, name]) => name), 'S.TAX'];
    const rowHeight = (totalStart - 242) / captions.length;
    captions.forEach((caption, i) => {
      const y = 242 + i * rowHeight;
      if (i) rule(chargesStart, y, amountsX, y, .52);
      label(caption.toUpperCase(), chargesStart + 3, y, heads[0] - 6, rowHeight, { size: 7.15 });
    });
    paragraph('As\nPer\nBill', amountsX + 3, 246, heads[1] - 6, totalStart - 250,
      { size: 14, min: 12, align: 'center', center: true, guide: 22 });
    rule(chargesStart, totalStart, instructionsX, totalStart, .9);
    label('TOTAL', chargesStart + 3, totalStart, heads[0] - 6, bottomStart - totalStart, { size: 8, bold: true });
    entry(hasCharges ? amount.format(calculated.total / 100) : '', amountsX + 3, totalStart,
      heads[1] - 6, bottomStart - totalStart, { size: 9, min: 6.5, bold: true, align: 'right' });
  } else {
    const rows = [
      ...charges.map(([key, name]) => [name, cash(record[key]), false]),
      ['Total', hasCharges ? amount.format(calculated.subtotal / 100) : '', true],
      ['S.TAX', cash(record.tax), false],
      ['Grand Total', hasCharges ? amount.format(calculated.total / 100) : '', true],
    ];
    const rowHeight = (bottomStart - 242) / rows.length;
    rows.forEach(([caption, value, bold], i) => {
      const y = 242 + i * rowHeight;
      if (i) rule(chargesStart, y, instructionsX, y, bold ? .78 : .52);
      label(caption.toUpperCase(), chargesStart + 3, y, heads[0] - 6, rowHeight, { size: 7.15 });
      entry(value, amountsX + 3, y, heads[1] - 6, rowHeight, { size: 8.4, min: 5.9, bold, align: 'right' });
    });
  }
  paragraph(goods.instructions, instructionsX + 4, 245, heads[2] - 8, bottomStart - 249, { size: 8.1, min: 5.6 });

  const termsEnd = 137;
  const receiptStart = 382;
  const centerW = chargesStart - goodsEnd;
  rule(0, bottomStart, formWidth, bottomStart, 1);
  rule(termsEnd, bottomStart, termsEnd, formHeight, .85);
  rule(goodsEnd, bottomStart, goodsEnd, formHeight, .85);
  rule(goodsEnd, receiptStart, formWidth, receiptStart, .8);
  label('TERMS AND CONDITIONS', 5, bottomStart + 3, termsEnd - 10, 11);
  paragraph(company.terms, 5, bottomStart + 15, termsEnd - 10, formHeight - bottomStart - 33,
    { size: 8.25, min: 5.8, color: ink, handwritten: false });
  label('Consignee Signature', 5, formHeight - 13, 79, 11);
  rule(84, formHeight - 4, termsEnd - 5, formHeight - 4, .42, true);

  conditions.forEach(([key, caption], i) => {
    const y = bottomStart + 10 + 20 * i;
    check(termsEnd + 5, y + 3, record[key], 7);
    paragraph(caption.toUpperCase(), termsEnd + 16, y, goodsEnd - termsEnd - 20, 15,
      { size: 7, min: 5.8, bold: true, color: ink, center: true, handwritten: false });
  });

  label("Receiver's Signature & Stamp", goodsEnd + 5, bottomStart + 2, centerW - 10, 12, { align: 'center' });
  check(goodsEnd + 5, receiptStart + 8, record.goodCondition);
  label('Received Materials in Good Condition', goodsEnd + 16, receiptStart + 4, centerW - 21, 14);
  const receiptSplit = 103;
  inline('Name', record.receiver, goodsEnd + 5, receiptStart + 22, receiptSplit - 13, 17, 22, true);
  inline('Signature', '', goodsEnd + receiptSplit, receiptStart + 22, centerW - receiptSplit - 5, 17, 35, true);
  inline('Time', record.receivedTime, goodsEnd + 5, receiptStart + 41, receiptSplit - 13, 17, 22, true);
  inline('Date', dateLabel(record.receivedDate), goodsEnd + receiptSplit, receiptStart + 41, centerW - receiptSplit - 5, 17, 23, true);

  label('In Words:', chargesStart + 5, bottomStart + 2, chargeW - 10, 11);
  paragraph(hasCharges ? calculated.words : '', chargesStart + 5, bottomStart + 14, chargeW - 10,
    receiptStart - bottomStart - 16, { size: 8.6, min: 5.7 });
  label(company.name ? 'For ' + company.name : '', chargesStart + 5, receiptStart + 2, chargeW - 10, 12, { align: 'right' });
  ['Name', 'Date', 'Time'].forEach((caption, i) => {
    inline(caption, '', chargesStart + 5, receiptStart + 17 + 13 * i, 89, 11, 23, true);
  });
  placeImage(signature, chargesStart + chargeW * .51, receiptStart + 15, chargeW * .49 - 6, formHeight - receiptStart - 30);
  label('Sign. of Booking Staff', chargesStart + chargeW * .51, formHeight - 13, chargeW * .49 - 5, 11,
    { size: 7, align: 'center' });

  outline(0, headerStart, formWidth, formHeight - headerStart, 1.12);
  return canvas;
}

async function encodePage(canvas, quality) {
  const image = await new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('Could not render the PDF page.')), 'image/jpeg', quality);
  });
  return { image, width: canvas.width, height: canvas.height };
}

export async function makePdf(canvas) {
  return assemblePdf([await encodePage(canvas, .96)]);
}

export async function makeBiltyReport(records, onPage) {
  const pages = [];
  for (const record of records) {
    const canvas = await renderBilty(record, 2);
    try { pages.push(await encodePage(canvas, .86)); }
    finally { canvas.width = 0; canvas.height = 0; }
    onPage?.(pages.length);
  }
  return assemblePdf(pages);
}

function assemblePdf(pages) {
  if (!pages.length) throw Error('Select a range with saved bilties.');
  const encoder = new TextEncoder();
  const pageContent = 'q\n' + pageWidth + ' 0 0 ' + pageHeight + ' 0 0 cm\n/Sheet Do\nQ\n';
  const pageRefs = pages.map((_, i) => (4 + i * 2) + ' 0 R').join(' ');
  const objects = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [' + pageRefs + '] /Count ' + pages.length + ' >>'],
    ['<< /Length ' + pageContent.length + ' >>\nstream\n' + pageContent + 'endstream'],
  ];
  pages.forEach(({ image, width, height }, i) => {
    objects.push(['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageWidth + ' ' + pageHeight +
      '] /Resources << /XObject << /Sheet ' + (5 + i * 2) + ' 0 R >> >> /Contents 3 0 R >>']);
    objects.push(['<< /Type /XObject /Subtype /Image /Width ' + width + ' /Height ' + height +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + image.size + ' >>\nstream\n', image, '\nendstream']);
  });

  const parts = [encoder.encode('%PDF-1.4\n'), new Uint8Array([37, 226, 227, 207, 211, 10])];
  const offsets = [0];
  let size = parts.reduce((sum, part) => sum + part.byteLength, 0);
  function append(value) {
    const part = typeof value === 'string' ? encoder.encode(value) : value;
    parts.push(part);
    size += part.size ?? part.byteLength;
  }
  objects.forEach((object, index) => {
    offsets.push(size);
    append((index + 1) + ' 0 obj\n');
    object.forEach(append);
    append('\nendobj\n');
  });
  const start = size;
  append('xref\n0 ' + offsets.length + '\n0000000000 65535 f\r\n');
  offsets.slice(1).forEach(offset => append(String(offset).padStart(10, '0') + ' 00000 n\r\n'));
  append('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n');
  return new Blob(parts, { type: 'application/pdf' });
}
