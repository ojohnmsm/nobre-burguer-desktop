/**
 * NOME DE CADA CANAL DE VENDA — cópia de `lib/canais.ts` do app web (a fonte
 * da verdade), sincronizada em 18/12/2026. Ao mudar um nome lá, mude aqui.
 *
 * O mesmo canal tinha nomes diferentes por tela: "Site" no card do pedido e na
 * comanda, "Cardápio próprio" em Configurações e no popup de pausa. Quem lia os
 * dois achava que eram canais diferentes. Agora o texto mora aqui e as telas
 * leem — inclusive a comanda, que o processo principal monta
 * (electron/receiptFormat.ts).
 *
 * Só rótulo: o valor gravado em `orders.channel` não muda (`web`, `balcao`...).
 * Sem as imagens do web: aqui os logos são importados pelo bundler
 * (components/pecas.tsx).
 *
 * Arquivo PURO (sem React, sem Electron): é lido pelo renderer, pelo processo
 * principal e pelo app Android.
 */

/** Valores de `orders.channel`. Mesmo conjunto de `OrderChannel` em types.ts. */
export type CanalDeVenda = 'web' | 'whatsapp' | 'balcao' | 'ifood' | '99food'

/** Família de cor do canal, usada no selo do card. O balcão divide a do cardápio próprio. */
export type TomCanal = 'ifood' | '99food' | 'whatsapp' | 'web'

export interface InfoCanal {
  /** Nome do canal em qualquer tela: card, comanda, filtro. */
  nome: string
  tom: TomCanal
  /** Pedido que vem pronto e pago do marketplace (preço não é nosso). */
  marketplace: boolean
}

export const CANAIS: Record<CanalDeVenda, InfoCanal> = {
  web: { nome: 'Cardápio próprio', tom: 'web', marketplace: false },
  whatsapp: { nome: 'WhatsApp', tom: 'whatsapp', marketplace: false },
  balcao: { nome: 'Balcão', tom: 'web', marketplace: false },
  ifood: { nome: 'iFood', tom: 'ifood', marketplace: true },
  '99food': { nome: '99Food', tom: '99food', marketplace: true },
}

export function ehCanal(valor: unknown): valor is CanalDeVenda {
  return typeof valor === 'string' && Object.prototype.hasOwnProperty.call(CANAIS, valor)
}

/**
 * Dados do canal. Valor desconhecido ou vazio cai no cardápio próprio — é o
 * que pedido antigo sem `channel` sempre foi (o padrão da coluna é `web`).
 */
export function canal(channel: string | null | undefined): InfoCanal {
  return ehCanal(channel) ? CANAIS[channel] : CANAIS.web
}

/** "o iFood", "a 99Food": o artigo que cada marketplace pede. */
export function marketplaceComArtigo(channel: string | null | undefined): { o: string; do: string; no: string; O: string } {
  if (channel === '99food') return { o: 'a 99Food', do: 'da 99Food', no: 'na 99Food', O: 'A 99Food' }
  const nome = channel === 'ifood' ? 'iFood' : 'marketplace'
  return { o: `o ${nome}`, do: `do ${nome}`, no: `no ${nome}`, O: `O ${nome}` }
}

export function nomeDoCanal(channel: string | null | undefined): string {
  return canal(channel).nome
}
