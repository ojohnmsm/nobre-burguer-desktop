/** O iFood e a 99Food na resposta de esgotar, do jeito que a tela usa. Servidor antigo não manda: fica nulo. Puro. */
export function lerMarketplaces(m?: { frase?: string | null; problema?: boolean } | null): { frase: string; problema: boolean } | null {
  return m?.frase ? { frase: m.frase, problema: m.problema === true } : null
}
