/**
 * Client-side 1080x1920 story share card renderer using <canvas> (F11).
 * Works offline and costs the server $0.
 */
export interface ShareCardSpec {
  headline: string;
  subtitle: string;
  statLabel: string;
  statValue: string;
  footer?: string;
}

export async function renderShareCard(spec: ShareCardSpec): Promise<Blob> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => undefined);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // Night palette vertical gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 1920);
  grad.addColorStop(0, '#0B0F20');
  grad.addColorStop(1, '#161E3B');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1080, 1920);

  // Accent lamp bar
  ctx.fillStyle = '#F2BE4A';
  ctx.fillRect(108, 420, 140, 14);

  ctx.fillStyle = '#F2BE4A';
  ctx.font = '700 34px "Instrument Sans", system-ui, sans-serif';
  ctx.fillText('GAINING OUR LIFE BACK', 108, 360);

  ctx.fillStyle = '#E6E9F4';
  ctx.font = '800 108px "Archivo", system-ui, sans-serif';
  ctx.fillText(spec.headline.slice(0, 22), 108, 600);

  ctx.fillStyle = '#A7B0C9';
  ctx.font = '500 44px "Instrument Sans", system-ui, sans-serif';
  ctx.fillText(spec.subtitle.slice(0, 42), 108, 690);

  // Stat callout block
  ctx.fillStyle = '#131A33';
  ctx.fillRect(108, 860, 864, 300);
  ctx.fillStyle = '#F2BE4A';
  ctx.font = '800 112px "Archivo", system-ui, sans-serif';
  ctx.fillText(spec.statValue.slice(0, 16), 160, 1020);
  ctx.fillStyle = '#A7B0C9';
  ctx.font = '500 36px "Instrument Sans", system-ui, sans-serif';
  ctx.fillText(spec.statLabel.slice(0, 36), 160, 1095);

  ctx.fillStyle = '#6B7494';
  ctx.font = '500 32px "Instrument Sans", system-ui, sans-serif';
  ctx.fillText(spec.footer || 'Screen recovery, one lap at a time', 108, 1740);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode share card PNG.'));
    }, 'image/png');
  });
}

export async function shareOrDownloadCard(blob: Blob, filename = 'lifeback-milestone.png'): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], filename, { type: 'image/png' });
  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: 'LifeBack Milestone' });
    return 'shared';
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return 'downloaded';
}
