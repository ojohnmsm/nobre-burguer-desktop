/**
 * Data e hora como a loja fala: "hoje, 19:42", "ontem, 22:10", "25/11, 19:42".
 * Sempre no relógio de São Paulo. Puro. Cópia de `lib/quando.ts` do app web
 * (sincronizada em 23/12/2026), mais `paradoDesde`, dos avisos deste app.
 */
const FUSO = 'America/Sao_Paulo'

const FORMATADOR = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

function partes(ms: number) {
  const p = FORMATADOR.formatToParts(new Date(ms))
  const de = (tipo: string) => p.find(x => x.type === tipo)?.value ?? ''
  return { dia: `${de('day')}/${de('month')}`, ano: de('year'), hora: `${de('hour')}:${de('minute')}` }
}

export function horaDe(ms: number): string {
  return partes(ms).hora
}

export function quando(iso: string, agora: number = Date.now()): string {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const alvo = partes(ms)
  const hoje = partes(agora)
  const ontem = partes(agora - 86_400_000)
  const amanha = partes(agora + 86_400_000)
  if (alvo.dia === hoje.dia && alvo.ano === hoje.ano) return `hoje, ${alvo.hora}`
  if (alvo.dia === ontem.dia && alvo.ano === ontem.ano) return `ontem, ${alvo.hora}`
  if (alvo.dia === amanha.dia && alvo.ano === amanha.ano) return `amanhã, ${alvo.hora}`
  return `${alvo.dia}${alvo.ano === hoje.ano ? '' : `/${alvo.ano}`}, ${alvo.hora}`
}

/**
 * Desde quando algo parou, para um aviso: "desde 19:42", "desde ontem às 22:10"
 * e, de dois dias em diante, só o dia ("desde 25/11"): a hora já não ajuda.
 */
export function paradoDesde(ms: number, agora: number = Date.now()): string {
  const texto = quando(new Date(ms).toISOString(), agora)
  if (texto.startsWith('hoje, ')) return `desde ${texto.slice(6)}`
  if (texto.startsWith('ontem, ')) return `desde ontem às ${texto.slice(7)}`
  return `desde ${texto.split(', ')[0]}`
}

/** 0 → "agora", 7 → "7 min", 75 → "1h15", 3000 → "2 dias". */
export function textoEspera(minutos: number): string {
  if (minutos < 1) return 'agora'
  if (minutos < 60) return `${minutos} min`
  if (minutos >= 48 * 60) return `${Math.floor(minutos / 1440)} dias`
  const resto = minutos % 60
  return `${Math.floor(minutos / 60)}h${resto > 0 ? String(resto).padStart(2, '0') : ''}`
}
