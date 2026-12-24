// Gezeichnete Bilder einer wachsenden Koralle, nur für die Demo.
import { addDays } from './calc.js';
import { t } from './i18n.js';

function coral(size) {
  const c = document.createElement('canvas');
  c.width = 900; c.height = 700;
  const g = c.getContext('2d');
  const water = g.createLinearGradient(0, 0, 0, 700);
  water.addColorStop(0, '#1c6fb5'); water.addColorStop(1, '#082845');
  g.fillStyle = water; g.fillRect(0, 0, 900, 700);
  g.fillStyle = '#4a4152';
  g.beginPath(); g.ellipse(450, 690, 380, 130, 0, 0, 7); g.fill();
  g.lineCap = 'round';
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const branch = (x, y, angle, length, width, depth) => {
    const nx = x + Math.cos(angle) * length;
    const ny = y + Math.sin(angle) * length;
    g.strokeStyle = depth ? '#c65fa0' : '#f3c1e2';
    g.lineWidth = width;
    g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
    // Zufall immer gleich oft ziehen, damit dieselbe Koralle wächst
    const turns = [-0.55, 0, 0.5].map((a) => a + (rnd() - 0.5) * 0.35);
    if (depth) for (const turn of turns) branch(nx, ny, angle + turn, length * 0.74, width * 0.68, depth - 1);
  };
  for (const angle of [-2.3, -1.57, -0.85]) branch(450, 575, angle, 120 * size, 44 * size, 4);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
}

export async function addDemoPhotos(photos, owner, today) {
  const steps = [[190, 0.45, t`Frisch eingesetzt`], [120, 0.62, ''], [60, 0.8, ''], [6, 1, t`Neue Spitzen`]];
  for (const [back, size, text] of steps) await photos.add(await coral(size), { owner, date: addDays(today, -back), text });
}
