import QRCode from './vendor/qrcode/index.js';
import levels from './vendor/qrcode/QRErrorCorrectLevel.js';

export function inviteSvg(link) {
  const qr = new QRCode(-1, levels.M);
  qr.addData(link);
  qr.make();
  const quietZone = 4;
  const size = qr.getModuleCount() + quietZone * 2;
  const paths = [];
  for (let row = 0; row < qr.getModuleCount(); row++) {
    for (let col = 0; col < qr.getModuleCount(); col++) {
      if (qr.isDark(row, col)) paths.push(`M${col + quietZone} ${row + quietZone}h1v1h-1z`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="white"/><path d="${paths.join('')}"/></svg>`;
}
