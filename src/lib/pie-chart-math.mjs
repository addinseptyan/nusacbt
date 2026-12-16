// Menghitung irisan pie SVG (viewBox 0 0 100 100, pusat 50,50, jari-jari 50).
// Nilai nol tidak digambar. Satu irisan 100% digambar sebagai lingkaran penuh.
export function buildPieSlices(items) {
  const usable = items.filter((item) => Number.isFinite(item.value) && item.value > 0);
  const total = usable.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) return [];
  let start = -Math.PI / 2;
  return usable.map((item) => {
    const fraction = item.value / total;
    const percent = Math.round(fraction * 1000) / 10;
    if (usable.length === 1) {
      return { label: item.label, value: item.value, color: item.color, percent, full: true, path: null };
    }
    const end = start + fraction * Math.PI * 2;
    const large = fraction > 0.5 ? 1 : 0;
    const x1 = 50 + 50 * Math.cos(start);
    const y1 = 50 + 50 * Math.sin(start);
    const x2 = 50 + 50 * Math.cos(end);
    const y2 = 50 + 50 * Math.sin(end);
    const path = `M50 50 L${x1.toFixed(3)} ${y1.toFixed(3)} A50 50 0 ${large} 1 ${x2.toFixed(3)} ${y2.toFixed(3)} Z`;
    start = end;
    return { label: item.label, value: item.value, color: item.color, percent, full: false, path };
  });
}
