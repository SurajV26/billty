import { isAndroid } from './model.js';

export function toDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('Could not read this file.'));
    reader.readAsDataURL(blob);
  });
}

export function download(blob, name) {
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}

export async function handlePdf(action, blob, name) {
  if (isAndroid) {
    const data = (await toDataURL(blob)).split(',')[1];
    const error = window.BiltyAndroid.pdf(action, name, data);
    if (error) throw Error(error);
    return '';
  }

  const file = new File([blob], name, { type: blob.type });
  if (action !== 'save' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return '';
    } catch (error) {
      if (error.name === 'AbortError') return '';
    }
  }
  download(blob, name);
  return action === 'save' ? 'PDF downloaded.' : 'PDF downloaded. Attach it in WhatsApp or your sharing app.';
}

export async function handleReport(action, blob, name) {
  if (!isAndroid) return handlePdf(action, blob, name);
  const bridge = window.BiltyAndroid;
  const startError = bridge.beginReport(name, blob.size);
  if (startError) throw Error(startError);
  try {
    const chunkSize = 192 * 1024;
    for (let offset = 0; offset < blob.size; offset += chunkSize) {
      const data = await toDataURL(blob.slice(offset, offset + chunkSize));
      const error = bridge.appendReport(data.split(',')[1]);
      if (error) throw Error(error);
    }
    const error = bridge.finishReport(action);
    if (error) throw Error(error);
    return '';
  } catch (error) {
    bridge.cancelReport();
    throw error;
  }
}

function signatureBounds(canvas) {
  const { width, height } = canvas;
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  let left = width;
  let right = 0;
  let top = height;
  let bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (pixels[i + 3] < 32 || Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 224) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right <= left || bottom <= top) return [0, 0, width, height];
  const padding = Math.max(3, Math.round((right - left) * .035));
  const x = Math.max(0, left - padding);
  const y = Math.max(0, top - padding);
  return [x, y, Math.min(width, right + padding + 1) - x, Math.min(height, bottom + padding + 1) - y];
}

export async function prepareCompanyImage(file, signature = false) {
  if (!file.type.startsWith('image/') || file.size > 20 * 1024 * 1024) throw Error('Choose an image smaller than 20 MB.');
  const url = URL.createObjectURL(file);
  try {
    const source = new Image();
    source.src = url;
    await source.decode();
    const longestSide = signature ? 960 : 480;
    const factor = Math.min(1, longestSide / Math.max(source.width, source.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(source.width * factor));
    canvas.height = Math.max(1, Math.round(source.height * factor));
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    if (!signature) return canvas.toDataURL('image/webp', .85);
    const [x, y, w, h] = signatureBounds(canvas);
    const scale = Math.min(1, 480 / Math.max(w, h));
    const result = document.createElement('canvas');
    result.width = Math.max(1, Math.round(w * scale));
    result.height = Math.max(1, Math.round(h * scale));
    result.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, result.width, result.height);
    return result.toDataURL('image/webp', .87);
  } catch {
    throw Error('Could not open this image. Try a PNG or JPG.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
