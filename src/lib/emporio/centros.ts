/** C62: onde o centro aparece, o rótulo é "<código> <nome>" quando há código, e só o nome quando não há. */
export function rotuloDoCentro(c: { code_label: string | null; name: string }): string {
  return c.code_label ? `${c.code_label} ${c.name}` : c.name;
}

/** Onde a tela já mostrava "<número> <nome>": com código de texto vira o `rotuloDoCentro`; sem ele, fica o que sempre foi. */
export function rotuloComNumero(c: { code: number; code_label: string | null; name: string }): string {
  return c.code_label ? rotuloDoCentro(c) : `${c.code} ${c.name}`;
}
