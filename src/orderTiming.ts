import { ehMarketplace } from './types'

/**
 * Tempo de preparo do pedido — cópia de `lib/order-timing.ts` do app web (o
 * projeto duplica utilitário puro entre web e desktop).
 *
 * iFood: alvo = `external_payload.delivery.deliveryDateTime` (o iFood define).
 * 99Food: alvo = `external_payload.expected_cook_eta` — timestamp Unix EM
 *   SEGUNDOS do instante-alvo (confirmado contra pedidos reais — não é uma
 *   duração a somar em `created_at`, apesar do "Unit: second" da doc sugerir
 *   isso à primeira leitura). Cai para a meta genérica da loja se vier
 *   ausente/zerado (fica zerado até a loja confirmar o pedido).
 * Pedido próprio, e marketplace sem prazo: entrada na fila + minutos de aceitar
 *   + minutos de preparar (`prazoDaEtapa`; preparo zerado = sem contagem).
 * Terminal: congela; devolve o tempo total.
 * Pedido agendado (`scheduled_for`, canal próprio): tudo acima conta a partir
 *   de quando ele ENTRA NA FILA (`entraNaFilaEm`, o horário agendado menos
 *   `ANTECEDENCIA_DA_FILA_MIN`), não da criação — um pedido feito hoje para
 *   amanhã não nasce atrasado. Antes disso, sem contagem e sem cor.
 */

/**
 * Relógio do servidor menos o deste aparelho (ms), vindo de `onSaude`. Os
 * tempos de atraso usam a hora do servidor: um aparelho com o relógio errado
 * mostraria pedido atrasado que não está (ou o contrário).
 */
let diferencaRelogioMs = 0

export function definirDiferencaRelogio(ms: number): void {
  diferencaRelogioMs = Number.isFinite(ms) ? ms : 0
}

/** "Agora" corrigido pela hora do servidor. */
export function agoraServidor(): number {
  return Date.now() + diferencaRelogioMs
}

export interface TimingOrder {
  channel?: string | null
  status: string
  created_at: string
  updated_at: string
  external_payload?: Record<string, unknown> | null
  /** Pedido agendado do canal próprio. Nulo/ausente = o quanto antes. */
  scheduled_for?: string | null
}

// ── Pedido agendado na fila da cozinha ──
// Cópia do bloco equivalente de lib/order-timing.ts do web (sincronizado em
// 18/12/2026). As palavras (selo, comanda) ficam em agendamento.ts.

/**
 * Quanto antes do horário agendado o pedido entra na fila da cozinha — o
 * tempo de preparar e entregar. O mesmo valor do servidor: a listagem
 * /api/desktop/orders filtra por ele no banco.
 */
export const ANTECEDENCIA_DA_FILA_MIN = 45

/** Instante (ms) em que o agendado entra na fila. `null` se não é agendado. */
export function entraNaFilaEm(scheduledFor: string | null | undefined): number | null {
  if (!scheduledFor) return null
  const ms = Date.parse(scheduledFor)
  return Number.isFinite(ms) ? ms - ANTECEDENCIA_DA_FILA_MIN * 60000 : null
}

const STATUS_ANTES_DA_COZINHA = ['pending', 'awaiting_payment', 'paid']

/**
 * Agendado que ainda não chegou a hora de a cozinha começar. Pedido que a
 * equipe já começou (`preparing` em diante) não está mais esperando.
 */
export function aguardandoHorario(order: { status: string; scheduled_for?: string | null }, agora: number = agoraServidor()): boolean {
  const fila = entraNaFilaEm(order.scheduled_for)
  return fila !== null && STATUS_ANTES_DA_COZINHA.includes(order.status) && agora < fila
}

/**
 * Desde quando o pedido conta para a cozinha: a criação, ou — no agendado —
 * a entrada na fila, se for depois.
 */
export function inicioDaContagem(order: { created_at: string; scheduled_for?: string | null }): number {
  const criado = new Date(order.created_at).getTime()
  const fila = entraNaFilaEm(order.scheduled_for)
  return fila !== null && fila > criado ? fila : criado
}

export interface PreparoInfo {
  terminal: boolean
  totalMin: number | null
  alvoISO: string | null
  restanteMin: number | null
  atrasado: boolean
}

function ifoodDeliveryDateTime(payload: Record<string, unknown> | null | undefined): string | null {
  if (!payload || typeof payload !== 'object') return null
  const delivery = (payload as { delivery?: { deliveryDateTime?: unknown } }).delivery
  const dt = delivery?.deliveryDateTime
  return typeof dt === 'string' && !Number.isNaN(Date.parse(dt)) ? dt : null
}

function numeroPositivo(valor: unknown): number | null {
  const numero = typeof valor === 'number' ? valor : typeof valor === 'string' ? Number(valor) : Number.NaN
  return Number.isFinite(numero) && numero > 0 ? numero : null
}

/**
 * `expected_cook_eta`/`expected_arrived_eta` da 99Food: timestamp Unix EM
 * SEGUNDOS do instante-alvo — não uma duração a somar em `created_at`. Fica
 * em 0 até a loja confirmar o pedido, então <= 0 é "sem alvo ainda".
 */
function timestampAlvo99Food(payload: Record<string, unknown> | null | undefined, campo: 'expected_cook_eta' | 'expected_arrived_eta'): number | null {
  if (!payload || typeof payload !== 'object') return null
  const segundos = numeroPositivo((payload as Record<string, unknown>)[campo])
  return segundos != null ? segundos * 1000 : null
}

/** Os limites de tempo da loja, em minutos. Zero ou ausente = não contar aquela etapa. */
export interface PrazosDaLoja {
  confirm_target_minutes?: number | null
  prep_target_minutes?: number | null
  ready_target_minutes?: number | null
}

/**
 * Prazo somado até o fim da etapa, a partir da entrada na fila. Preparar conta
 * também o tempo de aceitar, e sair conta os três: é a regra do painel, e a
 * cor e o relógio do cartão leem a mesma soma. Nulo = etapa sem prazo.
 * Cópia de `prazoDaEtapa` do app web (sincronizada em 23/12/2026).
 */
export function prazoDaEtapa(prazos: PrazosDaLoja, etapa: 'aceitar' | 'preparar' | 'sair'): number | null {
  const aceitar = Math.max(0, prazos.confirm_target_minutes ?? 0)
  const preparar = Math.max(0, prazos.prep_target_minutes ?? 0)
  const sair = Math.max(0, prazos.ready_target_minutes ?? 0)
  if (etapa === 'aceitar') return aceitar || null
  if (etapa === 'preparar') return preparar ? aceitar + preparar : null
  return sair ? aceitar + preparar + sair : null
}

export function preparoInfo(order: UrgenciaOrder, agora: number = agoraServidor()): PreparoInfo {
  const isTerminal = order.status === 'delivered' || order.status === 'cancelled'

  if (isTerminal) {
    const totalMin = Math.max(
      0,
      Math.round((new Date(order.updated_at).getTime() - new Date(order.created_at).getTime()) / 60000)
    )
    return { terminal: true, totalMin, alvoISO: null, restanteMin: null, atrasado: false }
  }

  // A contagem de PREPARO só vale enquanto o pedido está sendo preparado —
  // depois de "pronto" ela somava tempo de pronto + entrega e aparecia como
  // "atrasado" num pedido que já tinha saído.
  const emPreparo = ['pending', 'awaiting_payment', 'paid', 'preparing'].includes(order.status)
  if (!emPreparo || aguardandoHorario(order, agora)) {
    return { terminal: false, totalMin: null, alvoISO: null, restanteMin: null, atrasado: false }
  }

  let alvoISO: string | null = null
  const alvoMs99 = order.channel === '99food' ? timestampAlvo99Food(order.external_payload, 'expected_cook_eta') : null
  if (order.channel === 'ifood') alvoISO = ifoodDeliveryDateTime(order.external_payload)
  else if (alvoMs99 != null) alvoISO = new Date(alvoMs99).toISOString()
  // Sem prazo do marketplace, vale o da loja. Agendado conta da entrada na fila.
  const prazo = prazoDaEtapa(order, 'preparar')
  if (!alvoISO && prazo !== null) alvoISO = new Date(inicioDaContagem(order) + prazo * 60000).toISOString()

  if (!alvoISO) {
    return { terminal: false, totalMin: null, alvoISO: null, restanteMin: null, atrasado: false }
  }

  const restanteMin = Math.round((new Date(alvoISO).getTime() - agora) / 60000)
  return { terminal: false, totalMin: null, alvoISO, restanteMin, atrasado: restanteMin < 0 }
}

export type NivelUrgencia = 'fresca' | 'aquecendo' | 'atrasada'

/** Com os limites por etapa da loja, carimbados na listagem. */
interface UrgenciaOrder extends TimingOrder, PrazosDaLoja {}

/**
 * Nível de urgência do pedido, para a COR do cartão (faixa lateral + fundo).
 * O prazo depende da ETAPA atual:
 *
 *   iFood         → sempre o horário prometido (`delivery.deliveryDateTime`), o
 *                   prazo único que o pedido inteiro corre, como no Gestor.
 *   Pedido próprio → soma dos limites das etapas ATÉ a atual, a partir de
 *                   `created_at` (no agendado, da entrada na fila) — "devia ter saído até confirmar + preparar +
 *                   aguardar minutos depois de entrar". Só depende de
 *                   `created_at`, então não escorrega com outros writes na linha.
 *
 *   atrasado                    → 'atrasada'   (vermelho)
 *   resta ≤ metade da janela    → 'aquecendo'  (amarelo)  — a regra do iFood
 *   resta  > metade da janela   → 'fresca'     (verde)
 *
 * `null` (cartão neutro) quando: terminal, já saiu para entrega, iFood sem
 * horário no payload, ou pedido próprio sem nenhum limite de etapa configurado.
 */
export function nivelUrgencia(order: UrgenciaOrder, agora: number = agoraServidor()): NivelUrgencia | null {
  if (order.status === 'delivered' || order.status === 'cancelled') return null
  if (order.status === 'out_for_delivery') return null
  // Pedido de marketplace: quando a cozinha marca "pronto", o resto é com o
  // marketplace (o motoboy dele, ou o do iFood). Não faz sentido pintar de
  // vermelho o que a cozinha já terminou e não controla — a urgência de
  // preparo para aqui.
  if (ehMarketplace(order.channel) && order.status === 'ready_to_pickup') return null
  // Agendado esperando a hora: sem cor até entrar na fila.
  if (aguardandoHorario(order, agora)) return null

  // Agendado: conta da entrada na fila, não da criação.
  const criadoMs = inicioDaContagem(order)
  let alvoMs: number | null = null

  if (order.channel === 'ifood') {
    const iso = ifoodDeliveryDateTime(order.external_payload)
    alvoMs = iso ? new Date(iso).getTime() : null
  } else if (order.channel === '99food') {
    alvoMs = timestampAlvo99Food(order.external_payload, 'expected_cook_eta')
  }
  if (alvoMs == null) {
    const prazo = prazoDaEtapa(order, order.status === 'ready_to_pickup' ? 'sair' : order.status === 'preparing' ? 'preparar' : 'aceitar')
    if (prazo !== null) alvoMs = criadoMs + prazo * 60000
  }

  if (alvoMs == null) return null

  const restanteMin = Math.round((alvoMs - agora) / 60000)
  if (restanteMin < 0) return 'atrasada'
  const janelaMin = (alvoMs - criadoMs) / 60000
  const metade = janelaMin > 0 ? janelaMin / 2 : 10
  return restanteMin <= metade ? 'aquecendo' : 'fresca'
}

interface FilaOrder extends UrgenciaOrder {
  acknowledged_at?: string | null
}

const PESO_URGENCIA: Record<NivelUrgencia, number> = { atrasada: 0, aquecendo: 1, fresca: 2 }

/**
 * Ordem dos cartões DENTRO de uma coluna do kanban — a fila que a cozinha
 * ataca de cima para baixo:
 *
 *   1. Urgência — atrasada → aquecendo → fresca → sem prazo.
 *   2. Mais velho primeiro.
 *
 * "Ninguém abriu ainda" NÃO entra na ordem: abrir o cartão marca o pedido
 * como visto, e com esse critério o cartão aberto trocava de lugar com o
 * vizinho no exato momento do clique. Pedido que espera aceite já tem bloco
 * próprio no topo da coluna (App.tsx), então o critério não fazia falta.
 *
 * A coluna "Concluído" (pedidos terminais) é a exceção: ali o que terminou por
 * último fica no topo, para conferir rápido o que acabou de sair.
 *
 * Comparador para o `.sort()` da lista já filtrada por coluna.
 */
export function compararFilaCozinha(a: FilaOrder, b: FilaOrder, agora: number = agoraServidor()): number {
  const termA = a.status === 'delivered' || a.status === 'cancelled'
  const termB = b.status === 'delivered' || b.status === 'cancelled'
  if (termA && termB) {
    return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  }

  const nA = nivelUrgencia(a, agora)
  const nB = nivelUrgencia(b, agora)
  const urgA = nA ? PESO_URGENCIA[nA] : 3
  const urgB = nB ? PESO_URGENCIA[nB] : 3
  if (urgA !== urgB) return urgA - urgB

  return inicioDaContagem(a) - inicioDaContagem(b)
}

const ICONE_VEICULO: Record<string, string> = {
  BICYCLE: '🚴', MOTORBIKE: '🏍️', MOTORCYCLE: '🏍️', CAR: '🚗', WALKER: '🚶', VAN: '🚐',
}

export function iconeVeiculo(v: string | null | undefined): string {
  return (v && ICONE_VEICULO[v.toUpperCase()]) || '📦'
}

export function labelEstagioEntregador(e: 'a_caminho' | 'na_loja' | 'coletou'): string {
  return e === 'na_loja' ? 'na loja' : e === 'coletou' ? 'coletou' : 'a caminho da loja'
}

/**
 * Texto do entregador no card — o que interessa é QUANTO FALTA, não o nome.
 */
export function textoEntregador(d: { estagio: 'a_caminho' | 'na_loja' | 'coletou'; pickupEtaMin?: number | null }): string {
  if (d.estagio === 'na_loja') return 'Entregador na loja'
  if (d.estagio === 'coletou') return 'Entregador saiu com o pedido'
  if (d.pickupEtaMin != null) return `Entregador chega em ${d.pickupEtaMin} min`
  return 'Entregador a caminho'
}

/**
 * Versão enxuta pro card FECHADO do Kanban — regra dos três segundos: só o
 * ícone (já indica "é o entregador") + até ~7 caracteres de texto. Sem
 * "Entregador" na frente, sem nome — isso fica pra quando abrir os detalhes
 * (`textoEntregador`, acima). Cópia do equivalente em lib/order-timing.ts.
 */
export function textoEntregadorCurto(d: { estagio: 'a_caminho' | 'na_loja' | 'coletou'; pickupEtaMin?: number | null }): string {
  if (d.estagio === 'na_loja') return 'na loja'
  if (d.estagio === 'coletou') return 'saiu'
  if (d.pickupEtaMin != null) return `${d.pickupEtaMin} min`
  return 'indo'
}

/**
 * Estágios do webhook `deliveryStatus` da 99Food (doc "Logistics Webhooks").
 * Nomenclatura deles: B = loja (origem), C = cliente (destino) — por isso
 * `rider_to_B_ETA` é o ETA até a LOJA, não até o cliente.
 */
const ESTAGIO_ENTREGA_99FOOD: Record<number, string> = {
  120: 'a caminho da loja',
  130: 'na loja',
  140: 'saiu com o pedido',
  150: 'chegou ao cliente',
  160: 'entregue',
  170: 'entrega cancelada',
  180: 'reatribuído a outro entregador',
  190: 'entrega abortada',
}

/**
 * "Quem entrega" um pedido 99Food, a partir de `delivery_type`
 * (0=retirada pelo cliente, 1=entregador da 99Food, 2=entregador da loja) e,
 * só quando é a 99Food quem entrega, o nome + estágio ao vivo do entregador
 * (`_entrega_ao_vivo_99food`, gravado pelo servidor a partir do webhook
 * `deliveryStatus` — ver lib/opendelivery/transport.ts no app web).
 */
export function textoEntrega99Food(order: TimingOrder, agora: number = agoraServidor()): string | null {
  if (order.channel !== '99food') return null
  if (order.status === 'delivered' || order.status === 'cancelled') return null
  const payload = order.external_payload
  if (!payload || typeof payload !== 'object') return null
  const deliveryType = (payload as { delivery_type?: unknown }).delivery_type

  if (deliveryType === 0 || deliveryType === '0') return 'Retirada pelo cliente'
  if (deliveryType === 2 || deliveryType === '2') return 'Entrega pela loja'
  if (deliveryType !== 1 && deliveryType !== '1') return null

  const aoVivo = (payload as { _entrega_ao_vivo_99food?: unknown })._entrega_ao_vivo_99food
  const dados = aoVivo && typeof aoVivo === 'object' ? aoVivo as Record<string, unknown> : null
  const nome = dados && typeof dados.riderName === 'string' ? nomeLegivel(dados.riderName) : null
  const quem = nome ? `Entregador ${nome}` : 'Entregador da 99Food'
  const estagio = dados ? numeroPositivo(dados.deliveryStatus) : null

  if (estagio != null && estagio !== 120) {
    return `${quem} · ${ESTAGIO_ENTREGA_99FOOD[estagio] ?? 'a caminho'}`
  }

  const etaVivoSeg = estagio === 120 ? numeroPositivo(dados?.riderToBEtaEpochSec) : null
  const etaInicialSeg = numeroPositivo((payload as { expected_arrived_eta?: unknown }).expected_arrived_eta)
  const segundosEta = etaVivoSeg ?? etaInicialSeg
  const etaMin = segundosEta != null ? Math.round((segundosEta * 1000 - agora) / 60000) : null

  if (etaMin != null && etaMin > 0) {
    return estagio === 120 ? `${quem} · chega na loja em ${etaMin} min` : `${quem} · chega em ${etaMin} min`
  }
  return estagio === 120 ? `${quem} a caminho da loja` : `${quem} a caminho`
}

/**
 * Versão enxuta pro card FECHADO do Kanban — mesma regra dos três segundos
 * de `textoEntregadorCurto`. Sem nome, e sem "retirada"/"entrega pela loja":
 * o card já tem o selo RETIRADA/ENTREGA pra essa distinção; aqui só importa
 * quem está de fato a caminho pela 99Food. Cópia do equivalente em
 * lib/order-timing.ts (sem o fallback de `fulfillment_mode` que só existe lá
 * — este arquivo já não checava isso em `textoEntrega99Food`, então manter a
 * mesma base aqui evita as duas funções discordarem sobre quando há
 * entregador da 99Food).
 */
export function textoEntrega99FoodCurto(order: TimingOrder, agora: number = agoraServidor()): string | null {
  if (order.channel !== '99food') return null
  if (order.status === 'delivered' || order.status === 'cancelled') return null
  const payload = order.external_payload
  if (!payload || typeof payload !== 'object') return null
  const deliveryType = (payload as { delivery_type?: unknown }).delivery_type
  if (deliveryType !== 1 && deliveryType !== '1') return null

  const aoVivo = (payload as { _entrega_ao_vivo_99food?: unknown })._entrega_ao_vivo_99food
  const dados = aoVivo && typeof aoVivo === 'object' ? aoVivo as Record<string, unknown> : null
  const estagio = dados ? numeroPositivo(dados.deliveryStatus) : null

  if (estagio === 130) return 'na loja'
  if (estagio === 140) return 'saiu'
  if (estagio === 150) return 'chegou'
  // 160 (entregue) não chega aqui — status já vira delivered. 170-190
  // (cancelada/reatribuído/abortado) são raros e cabem melhor no detalhe.
  if (estagio != null && estagio > 150) return null

  const etaVivoSeg = estagio === 120 ? numeroPositivo(dados?.riderToBEtaEpochSec) : null
  const etaInicialSeg = numeroPositivo((payload as { expected_arrived_eta?: unknown }).expected_arrived_eta)
  const segundosEta = etaVivoSeg ?? etaInicialSeg
  const etaMin = segundosEta != null ? Math.round((segundosEta * 1000 - agora) / 60000) : null

  if (etaMin != null && etaMin > 0) return `${etaMin} min`
  return 'indo'
}

export function horaLocal(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  })
}

// ── Entregador de marketplace, num formato só ─────────────────────────────
//
// iFood e 99Food descrevem o entregador cada um do seu jeito (eventos ADR/AAO/
// CLT + GPS num, webhook `deliveryStatus` noutro). A cozinha só quer saber
// três coisas: ele já chegou? quanto falta? leva mais algum pedido junto?
// `entregadorDoPedido` traduz os dois para essa resposta, e o cartão, o som
// de chegada e o agrupamento por corrida leem só ela.

export type EstagioChegada = 'a_caminho' | 'chegando' | 'na_loja' | 'coletou'

export interface EntregadorInfo {
  fonte: 'ifood' | '99food'
  estagio: EstagioChegada
  nome: string | null
  /** Minutos até chegar na loja (só em a_caminho). */
  chegaEmMin: number | null
  /** Hora prevista de chegada (ISO), para "chega 19:42". */
  chegaAs: string | null
  /** Minutos desde que chegou na loja (só em na_loja). */
  naLojaHaMin: number | null
  /** Chave da corrida — pedidos com a mesma chave saem com o mesmo entregador. */
  rotaChave: string | null
}

interface PedidoComEntregador extends TimingOrder {
  ifood_driver?: {
    estagio: 'a_caminho' | 'na_loja' | 'coletou'
    nome: string | null
    pickupEtaMin?: number | null
    pickupEtaEm?: string | null
    chegouEm?: string | null
    rotaId?: string | null
  } | null
}

function minutosAte(alvoMs: number, agora: number): number {
  return Math.round((alvoMs - agora) / 60000)
}

export function entregadorDoPedido(order: PedidoComEntregador, agora: number = agoraServidor()): EntregadorInfo | null {
  if (order.status === 'delivered' || order.status === 'cancelled') return null

  const d = order.ifood_driver
  if (order.channel === 'ifood' && d) {
    const base = { fonte: 'ifood' as const, nome: nomeLegivel(d.nome), rotaChave: d.rotaId ? `ifood:${d.rotaId}` : null }
    if (d.estagio === 'coletou') return { ...base, estagio: 'coletou', chegaEmMin: null, chegaAs: null, naLojaHaMin: null }
    if (d.estagio === 'na_loja') {
      const desde = d.chegouEm ? Date.parse(d.chegouEm) : Number.NaN
      return { ...base, estagio: 'na_loja', chegaEmMin: null, chegaAs: null, naLojaHaMin: Number.isFinite(desde) ? Math.max(0, Math.floor((agora - desde) / 60000)) : null }
    }
    // Instante previsto (servidor novo) conta para baixo sozinho; sem ele, a
    // foto em minutos do servidor antigo.
    const alvo = d.pickupEtaEm ? Date.parse(d.pickupEtaEm) : Number.NaN
    const chegaEmMin = Number.isFinite(alvo) ? minutosAte(alvo, agora) : (d.pickupEtaMin ?? null)
    return {
      ...base,
      estagio: chegaEmMin != null && chegaEmMin <= 1 ? 'chegando' : 'a_caminho',
      chegaEmMin: chegaEmMin != null ? Math.max(0, chegaEmMin) : null,
      chegaAs: Number.isFinite(alvo) ? new Date(alvo).toISOString() : null,
      naLojaHaMin: null,
    }
  }

  if (order.channel === '99food') {
    const payload = order.external_payload
    if (!payload || typeof payload !== 'object') return null
    const deliveryType = (payload as { delivery_type?: unknown }).delivery_type
    if (deliveryType !== 1 && deliveryType !== '1') return null
    const aoVivo = (payload as { _entrega_ao_vivo_99food?: unknown })._entrega_ao_vivo_99food
    const dados = aoVivo && typeof aoVivo === 'object' ? aoVivo as Record<string, unknown> : null
    if (!dados) return null // ainda sem entregador escalado
    const estagio = numeroPositivo(dados.deliveryStatus)
    const nome = typeof dados.riderName === 'string' && dados.riderName.trim() ? nomeCurto(dados.riderName) : null
    const telefone = typeof dados.riderPhone === 'string' && dados.riderPhone.trim() ? dados.riderPhone.trim() : null
    const base = { fonte: '99food' as const, nome, rotaChave: telefone && estagio != null && estagio <= 130 ? `99food:${telefone}` : null }
    if (estagio == null || estagio >= 170) return null
    if (estagio >= 140) return { ...base, estagio: 'coletou', chegaEmMin: null, chegaAs: null, naLojaHaMin: null }
    if (estagio === 130) {
      const desde = numeroPositivo(dados.naLojaDesdeEpochSec)
      return { ...base, estagio: 'na_loja', chegaEmMin: null, chegaAs: null, naLojaHaMin: desde != null ? Math.max(0, Math.floor((agora - desde * 1000) / 60000)) : null }
    }
    const etaSeg = numeroPositivo(dados.riderToBEtaEpochSec)
    const chegaEmMin = etaSeg != null ? minutosAte(etaSeg * 1000, agora) : null
    return {
      ...base,
      estagio: chegaEmMin != null && chegaEmMin <= 1 ? 'chegando' : 'a_caminho',
      chegaEmMin: chegaEmMin != null ? Math.max(0, chegaEmMin) : null,
      chegaAs: etaSeg != null ? new Date(etaSeg * 1000).toISOString() : null,
      naLojaHaMin: null,
    }
  }
  return null
}

/** As plataformas mandam "CAUA DE SOUZA": na tela, "Caua de Souza". */
export function nomeLegivel(nome: string | null): string | null {
  const limpo = nome?.trim().replace(/\s+/g, ' ')
  if (!limpo) return null
  return limpo.split(' ')
    .map((p, i) => (i > 0 && /^(de|da|do|das|dos|e)$/i.test(p) ? p.toLowerCase() : p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()))
    .join(' ')
}

/** "CAUA DE SOUZA DE OLIVEIRA" → "Caua S." — o portal mostra assim, e cabe no cartão. */
function nomeCurto(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean)
  const cap = (p: string) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()
  if (partes.length <= 1) return cap(partes[0] ?? nome)
  const ultima = partes.filter((p) => !['de', 'da', 'do', 'dos', 'das', 'e'].includes(p.toLowerCase())).slice(1)[0]
  return ultima ? `${cap(partes[0])} ${ultima.charAt(0).toUpperCase()}.` : cap(partes[0])
}

/** Frase do entregador para a faixa do cartão. */
export function fraseEntregador(e: EntregadorInfo): string {
  if (e.estagio === 'na_loja') return e.naLojaHaMin != null && e.naLojaHaMin >= 1 ? `Entregador na loja há ${e.naLojaHaMin} min` : 'Entregador chegou na loja'
  if (e.estagio === 'chegando') return 'Entregador chegando'
  if (e.estagio === 'coletou') return 'Entregador saiu com o pedido'
  if (e.chegaEmMin != null) return `Entregador chega em ${e.chegaEmMin} min`
  return 'Entregador a caminho'
}
