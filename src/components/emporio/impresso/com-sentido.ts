/** As outras linhas do bloco sempre tiram dinheiro da gaveta. Estornos e Outros podem somar, então o rótulo diz o sentido. */
export function comSentido(rotulo: string, valor: number): string {
  if (valor === 0) return rotulo;
  return `${rotulo} (${valor > 0 ? "entrou" : "saiu"})`;
}
