/** Measurement table export (CSV with «;» and a decimal comma — opens in Excel with RU locale). */
export function toCsv(header: readonly string[], rows: readonly (readonly number[])[]): string {
  const esc = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const num = (n: number) =>
    Number.isFinite(n) ? String(Number(n.toPrecision(10))).replace('.', ',') : '';
  return [header.map(esc).join(';'), ...rows.map((r) => r.map(num).join(';'))].join('\n') + '\n';
}
