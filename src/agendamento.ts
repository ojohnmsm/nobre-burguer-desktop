/**
 * Pedido agendado — as PALAVRAS (selo do cartão e linha da comanda). A regra
 * de quando o agendado entra na fila e desde quando ele conta mora em
 * `orderTiming.ts`, igual ao web (lib/order-timing.ts).
 *
 * Cópia enxuta de `lib/agendamento.ts` do app web (`rotuloCurtoAgendado`),
 * sincronizada em 18/12/2026. Arquivo PURO (sem React, sem Electron): é lido
 * pelo renderer, pelo processo principal (a comanda, via receiptLines.ts) e
 * pelo app Android.
 *
 * Fuso: America/Sao_Paulo, o mesmo do servidor. "Hoje" é o dia do calendário
 * da loja, não o do relógio do aparelho.
 */

const FUSO = 'America/Sao_Paulo'
const DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const DIA_DA_SEMANA: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

interface Partes {
  ano: number
  mes: number
  dia: number
  hora: number
  minuto: number
  diaDaSemana: number
}

let formatador: Intl.DateTimeFormat | null = null

function partesNoFuso(ms: number): Partes {
  formatador ??= new Intl.DateTimeFormat('en-US', {
    timeZone: FUSO,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
  })
  const p: Record<string, string> = {}
  for (const parte of formatador.formatToParts(new Date(ms))) p[parte.type] = parte.value
  return {
    ano: Number(p.year),
    mes: Number(p.month),
    dia: Number(p.day),
    hora: Number(p.hour) % 24,
    minuto: Number(p.minute),
    diaDaSemana: DIA_DA_SEMANA[p.weekday] ?? 0,
  }
}

function doisDigitos(n: number): string {
  return String(n).padStart(2, '0')
}

/** Dias do calendário da loja entre hoje e o dia do instante (0 = hoje). */
function diasAte(ms: number, agora: number): number {
  const a = partesNoFuso(agora)
  const b = partesNoFuso(ms)
  return Math.round((Date.UTC(b.ano, b.mes - 1, b.dia) - Date.UTC(a.ano, a.mes - 1, a.dia)) / 86_400_000)
}

/** Instante do agendamento, ou null se não é agendado (ou veio inválido). */
export function instanteAgendado(scheduledFor: unknown): number | null {
  if (typeof scheduledFor !== 'string' || !scheduledFor) return null
  const ms = Date.parse(scheduledFor)
  return Number.isFinite(ms) ? ms : null
}

/** "20:30", no relógio da loja. */
export function horaAgendada(ms: number): string {
  const p = partesNoFuso(ms)
  return `${doisDigitos(p.hora)}:${doisDigitos(p.minuto)}`
}

/** "Hoje", "Amanhã", "Ontem", "Sáb 21/12". */
function rotuloDoDia(ms: number, agora: number): string {
  const dias = diasAte(ms, agora)
  if (dias === 0) return 'Hoje'
  if (dias === 1) return 'Amanhã'
  if (dias === -1) return 'Ontem'
  const p = partesNoFuso(ms)
  return `${DIAS_CURTOS[p.diaDaSemana]} ${doisDigitos(p.dia)}/${doisDigitos(p.mes)}`
}

/** "Hoje 20:30", "Amanhã 12:00", "Sáb 21/12 19:30" — selo do cartão (como o do web). */
export function rotuloCurtoAgendado(iso: string, agora: number = Date.now()): string {
  const ms = instanteAgendado(iso)
  if (ms === null) return ''
  return `${rotuloDoDia(ms, agora)} ${horaAgendada(ms)}`
}

/**
 * O "quando" da comanda: só a hora se for hoje ("20:30"), senão o dia junto
 * ("AMANHA 20:30", "SAB 21/12 20:30"). Cabe numa linha de letra dobrada (16
 * colunas na bobina de 58 mm). Sem acento: a comanda passa por `ascii`.
 */
export function quandoNaComanda(iso: string, agora: number = Date.now()): string {
  const ms = instanteAgendado(iso)
  if (ms === null) return ''
  const hora = horaAgendada(ms)
  return diasAte(ms, agora) === 0 ? hora : `${rotuloDoDia(ms, agora)} ${hora}`.toUpperCase()
}

/**
 * Tira da observação a linha "AGENDADO PARA ..." que o servidor punha na
 * frente dela (app/api/desktop/orders, `notasComAgendamento`) enquanto o app
 * não lia `scheduled_for`. Agora o horário tem lugar próprio no cartão e na
 * comanda; sem isto ele sairia duas vezes. Só mexe quando o pedido é mesmo
 * agendado — a observação de um pedido comum fica como o cliente escreveu.
 */
export function observacaoSemAgendamento(notes: string | null | undefined, scheduledFor: unknown): string | null {
  if (!notes) return notes ?? null
  if (instanteAgendado(scheduledFor) === null) return notes
  const limpa = notes.replace(/^\s*AGENDADO PARA [^\n]*(\r?\n|$)/, '').trim()
  return limpa || null
}
