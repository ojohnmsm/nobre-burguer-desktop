/**
 * Direção visual "Meia-parede", a mesma do painel do site
 * (nobre-burguer/docs/DIRECAO.md). As cores têm nome de coisa, não de função
 * solta: `placa` é a placa amarela de "espera você", `perigo` é só erro, atraso
 * e ação sem volta. Verde é marca, nunca "deu certo".
 * @type {import('tailwindcss').Config}
 */
module.exports = {
  content: ['./src/**/*.{html,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      // Monitor grande: Pronto e Saiu deixam de dividir a mesma coluna.
      screens: { '3xl': '1680px' },
      colors: {
        azulejo: '#F1F5F4',
        linha: '#D5DEDB',
        'linha-tabela': '#E6ECEA',
        campo: '#7C8A85',
        verde: { DEFAULT: '#0E5C49', escuro: '#0A4637' },
        grafite: { DEFAULT: '#17231F', medio: '#52615C' },
        placa: '#F6C930',
        perigo: { DEFAULT: '#C4281C', escuro: '#A01F15' },
      },
      fontFamily: {
        sans: ['"Sofia Sans"', '"Segoe UI"', 'system-ui', 'sans-serif'],
        display: ['"Sofia Sans Extra Condensed"', '"Arial Narrow"', '"Segoe UI"', 'sans-serif'],
      },
      // Lido a um metro da tela: nada abaixo de 1rem (16 px; 18 px no tablet).
      fontSize: {
        base: ['1rem', '1.35rem'],
        secao: ['1.25rem', '1.5rem'],
        numero: ['1.75rem', '1.75rem'],
        titulo: ['2.125rem', '2.25rem'],
        pedido: ['2.75rem', '2.4rem'],
      },
      fontWeight: { semibold: '700' },
      borderRadius: { DEFAULT: '4px' },
      boxShadow: { flutua: '0 12px 32px rgb(23 35 31 / .16), 0 2px 6px rgb(23 35 31 / .08)' },
      minHeight: { toque: '2.75rem' },
      transitionDuration: { DEFAULT: '120ms' },
    },
  },
  plugins: [],
}
