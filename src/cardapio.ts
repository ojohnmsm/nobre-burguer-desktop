import type { LojaLigada } from './electron-api'
import { quando } from './quando'

/**
 * O cardápio próprio (site e WhatsApp) parado à mão, nas palavras da tela. Não
 * fala de horário de funcionamento nem de iFood e 99Food, que têm chave própria.
 * Puro.
 */

type Chave = Pick<LojaLigada, 'cardapioLigado' | 'pausadaAte'>

/**
 * Fechado até alguém reabrir (`ate: null`) ou pausado com hora para voltar.
 * Nulo quando está ligado, e também quando o servidor não disse: sem saber, a
 * tela não acusa nada.
 */
export function cardapioParado(loja: Chave, agora: number): { ate: string | null } | null {
  if (loja.cardapioLigado === false) return { ate: null }
  const fim = loja.pausadaAte ? Date.parse(loja.pausadaAte) : NaN
  return Number.isFinite(fim) && fim > agora ? { ate: loja.pausadaAte } : null
}

/** "21:06"; em outro dia, "amanhã, 11:00" ou "26/12, 11:00". */
export function ateQuando(iso: string, agora: number): string {
  return quando(iso, agora).replace(/^hoje, /, '')
}

/** "às 23:10"; em outro dia, "amanhã às 00:10" ou "em 26/12 às 11:00". Para depois de um verbo. */
export function acabaQuando(iso: string, agora: number): string {
  const texto = ateQuando(iso, agora)
  if (!texto.includes(', ')) return `às ${texto}`
  return `${/^\d/.test(texto) ? 'em ' : ''}${texto.replace(', ', ' às ')}`
}

/** "fechado" ou "pausado até 21:06". */
export function comoEsta(parado: { ate: string | null }, agora: number): string {
  return parado.ate ? `pausado até ${ateQuando(parado.ate, agora)}` : 'fechado'
}

/** Lê os dois campos de GET /api/desktop/loja. Servidor antigo não os manda: fica nulo, "não sei". */
export function lerCardapio(resposta: { is_open_override?: unknown; pausada_ate?: unknown } | null): Chave {
  return {
    cardapioLigado: typeof resposta?.is_open_override === 'boolean' ? resposta.is_open_override : null,
    pausadaAte: typeof resposta?.pausada_ate === 'string' ? resposta.pausada_ate : null,
  }
}

/** Aviso do botão da barra. Com mais de uma loja, `loja` diz qual delas está parada. */
export function avisoDoCardapio(lojas: LojaLigada[], agora: number): { texto: string; loja: string | null } | null {
  const paradas = lojas.flatMap(loja => {
    const parado = cardapioParado(loja, agora)
    return parado ? [{ loja, parado }] : []
  })
  if (paradas.length === 0) return null
  if (paradas.length > 1) return { texto: 'Cardápio parado', loja: paradas.length === lojas.length ? `nas ${lojas.length} lojas` : `em ${paradas.length} lojas` }
  return { texto: `Cardápio ${comoEsta(paradas[0].parado, agora)}`, loja: lojas.length > 1 ? paradas[0].loja.storeName ?? 'Loja' : null }
}
