/** `true` quando algum campo difere do valor de quando o formulário abriu. */
export function isFormDirty<T extends object>(initial: T, current: T): boolean {
  const a = initial as Record<string, unknown>;
  const b = current as Record<string, unknown>;
  return Object.keys({ ...a, ...b }).some((key) => String(a[key] ?? "").trim() !== String(b[key] ?? "").trim());
}
