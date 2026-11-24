import { Link } from 'react-router-dom'
import { FileText, ExternalLink } from 'lucide-react'

/**
 * Texto do assistente com os caminhos internos transformados em BOTÃO.
 *
 * PROBLEMA (relatado pelo dono em 24/11/2026)
 *
 * O assistente entregava o relatório assim:
 *   "Link do relatório: /comercial/relatorio?id=pmuokjz3vxrbtdg"
 * Dois defeitos em um: (1) o caminho aparecia como TEXTO, não como link — a
 * pessoa tinha de copiar e colar; (2) vinha cheio de parâmetro técnico que ela
 * não entende e que só existe porque o agente inventa o id.
 *
 * O QUE ESTE COMPONENTE FAZ
 *
 * Varre o texto e, para cada caminho interno do app, desenha um BOTÃO de
 * verdade — clicável, com o nome do destino em português ("Abrir relatório",
 * "Abrir a OS"), e sem mostrar o caminho nem os parâmetros. O texto que sobra
 * aparece normalmente.
 *
 * Regra de desenho: um caminho NUNCA sai como texto cru para o usuário. Se o
 * destino tem nome conhecido, vira botão com o nome; se não tem, vira botão
 * genérico "Abrir". Copiar e colar não é coisa que se peça a um técnico em pé.
 */

/** Rótulo e ícone por destino. A ordem importa: a primeira regra que casar vale. */
const DESTINOS: Array<{ teste: RegExp; rotulo: string }> = [
  { teste: /^\/servicos\/[a-z0-9]+/i, rotulo: 'Abrir a OS' },
  { teste: /^\/servicos/, rotulo: 'Ver ordens de serviço' },
  { teste: /^\/(comercial\/)?relatorio/i, rotulo: 'Abrir relatório' },
  { teste: /^\/comercial\/negociacao\/[^/]+\/orcamento/i, rotulo: 'Abrir orçamento' },
  { teste: /^\/comercial\/negociacao\//i, rotulo: 'Abrir a negociação' },
  { teste: /^\/comercial\/funil/i, rotulo: 'Abrir o funil' },
  { teste: /^\/comercial\/tarefas/i, rotulo: 'Abrir tarefas' },
  { teste: /^\/comercial\/revendedores/i, rotulo: 'Abrir parceiros' },
  { teste: /^\/comercial\/agendar/i, rotulo: 'Agendar serviço' },
  { teste: /^\/comercial/i, rotulo: 'Abrir a agenda comercial' },
  { teste: /^\/clientes\/[a-z0-9]+/i, rotulo: 'Abrir a ficha do cliente' },
  { teste: /^\/clientes/i, rotulo: 'Ver clientes' },
  { teste: /^\/estoques/i, rotulo: 'Ver estoque' },
  { teste: /^\/catalogo/i, rotulo: 'Ver catálogo' },
  { teste: /^\/tecnicos/i, rotulo: 'Ver equipe' },
  { teste: /^\/equipamento\//i, rotulo: 'Abrir o equipamento' },
]

/**
 * Caminhos internos dentro do texto.
 *
 * Só pega caminho que começa com "/" e não é URL completa (o assistente às
 * vezes escreve https://... que já é clicável pelo navegador). Corta o
 * parâmetro `?` porque ele não interessa ao usuário — e o id que o agente
 * inventa quebrava a página antes; agora a rota resolve sem ele.
 */
const CAMINHO =
  /(?<![\w:/])\/(?:comercial|servicos|clientes|catalogo|estoques|tecnicos|equipamento|relatorio)(?:\/[A-Za-z0-9_-]+)*\/?(?:\?[A-Za-z0-9_=&%.-]*)?/g

function rotuloDe(caminho: string): string {
  const semParam = caminho.split('?')[0]
  for (const d of DESTINOS) {
    if (d.teste.test(semParam)) return d.rotulo
  }
  return 'Abrir'
}

/** Destino limpo: sem parâmetros inventados pelo agente. */
function destinoLimpo(caminho: string): string {
  const base = caminho.split('?')[0]
  // Relatório SEMPRE abre o mais recente: o id vindo do agente não é confiável.
  if (/^\/(comercial\/)?relatorio/i.test(base)) return '/relatorio'
  return base
}

export function TextoComLinks({ texto }: { texto: string }) {
  const partes: Array<{ tipo: 'texto' | 'link'; valor: string }> = []
  let ultimo = 0
  CAMINHO.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = CAMINHO.exec(texto)) !== null) {
    const bruto = m[0]
    // Caminho que já é pedaço de outro link (www, http) fica como texto.
    if (m.index > 0 && /[\w:/]/.test(texto[m.index - 1])) continue
    if (m.index > ultimo) {
      partes.push({ tipo: 'texto', valor: texto.slice(ultimo, m.index) })
    }
    partes.push({ tipo: 'link', valor: bruto })
    ultimo = m.index + bruto.length
  }
  if (ultimo < texto.length) {
    partes.push({ tipo: 'texto', valor: texto.slice(ultimo) })
  }

  if (!partes.some((p) => p.tipo === 'link')) {
    return <>{texto}</>
  }

  return (
    <>
      {partes.map((p, i) => {
        if (p.tipo === 'texto') return <span key={i}>{p.valor}</span>
        const externo = /^https?:/i.test(p.valor)
        if (externo) {
          return (
            <a
              key={i}
              href={p.valor}
              target="_blank"
              rel="noreferrer"
              className="text-[#81C64D] underline break-all"
            >
              {p.valor}
            </a>
          )
        }
        return (
          <Link
            key={i}
            to={destinoLimpo(p.valor)}
            className="my-1.5 flex w-full items-center justify-center gap-2 rounded-lg bg-[#81C64D] px-3 py-2.5 min-h-[40px] text-[13px] font-semibold text-[#121926] hover:bg-[#72b442] transition-colors"
          >
            <FileText className="w-4 h-4 shrink-0" />
            {rotuloDe(p.valor)}
            <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-60" />
          </Link>
        )
      })}
    </>
  )
}
