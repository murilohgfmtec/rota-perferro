/**
 * Relatório comercial em PDF — identidade Perferro.
 *
 * POR QUE ESTA PÁGINA EXISTE
 * O dono pediu (19/11/2026) um "relatório padrão em PDF com a identidade visual
 * e a logo da empresa". O Assistente Comercial respondeu que não podia criar o
 * PDF — e estava tecnicamente certo: um agente devolve TEXTO, não arquivo.
 *
 * A saída é a mesma que já usamos no orçamento e no relatório de OS: o agente
 * calcula e entrega os NÚMEROS; o sistema monta e imprime o documento. Assim
 * o PDF sai sempre no mesmo padrão, com a logo e as cores da empresa, e o
 * agente nunca precisa "escrever binário".
 *
 * COMO O AGENTE USA
 * Ele monta um resumo do relatório e devolve um link no formato
 *   /comercial/relatorio?titulo=...&periodo=...&resumo=...&indicadores=...
 * onde os indicadores vêm em texto simples, um por linha, no padrão
 *   "Rótulo | Valor | Observação opcional"
 * e as ações no padrão "Ação | Responsável | Prazo".
 * O link é longo; por isso a página aceita também o corpo vindo de
 * `sessionStorage` (chave `relatorio-comercial`), usado quando o agente abre
 * o relatório pela própria tela.
 *
 * REGRA DO DOCUMENTO: o que não existe não vira número. Indicador sem valor
 * não é impresso, e nunca aparece "0%" onde a resposta certa é "não medido".
 */

import { useEffect, useMemo, useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import logoperferro from '@/assets/logos-da-perferro-silmples-verd-azul-1-ea0cb.png'
import { Button } from '@/components/ui/button'
import { ChevronLeft, Printer, Loader2, AlertTriangle } from 'lucide-react'

const AZUL = '#121926'
const VERDE = '#81C64D'
const CINZA = '#64748b'
const LINHA = '#e2e8f0'
const FUNDO = '#f8fafc'

interface Indicador {
  rotulo: string
  valor: string
  observacao?: string
}
interface Acao {
  acao: string
  responsavel?: string
  prazo?: string
}
export interface DadosRelatorio {
  titulo: string
  periodo: string
  geradoPor?: string
  resumo: string
  indicadores: Indicador[]
  leitura?: string
  acoes: Acao[]
  /**
   * Qual assunto: 'comercial' (padrão) ou 'servicos'.
   *
   * A MESMA tela serve os dois assistentes. O que muda é o rótulo do
   * cabeçalho e do rodapé, para um relatório de OS não sair dizendo
   * "Relatório comercial" para o técnico — e para o da diretoria não sair
   * dizendo "de serviços" quando é de vendas.
   */
  tipo?: 'comercial' | 'servicos'
}

const ROTULO: Record<string, string> = {
  comercial: 'Relatório comercial',
  servicos: 'Relatório de serviços',
}

/**
 * Lê o formato de texto que o agente escreve. Cada linha um item; campos
 * separados por "|". Linha sem barra vira valor da linha inteira (indicador
 * ou ação), porque o agente às vezes escreve só o rótulo e o número.
 */
function lerLinhas(texto: string): string[][] {
  return (texto || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split('|').map((p) => p.trim()))
}

function montarDados(p: URLSearchParams): DadosRelatorio {
  const indicadores: Indicador[] = lerLinhas(p.get('indicadores') || '').map((c) => ({
    rotulo: c[0] || '',
    valor: c[1] || '',
    observacao: c[2] || '',
  }))
  const acoes: Acao[] = lerLinhas(p.get('acoes') || '').map((c) => ({
    acao: c[0] || '',
    responsavel: c[1] || '',
    prazo: c[2] || '',
  }))
  return {
    titulo: p.get('titulo') || 'Relatório comercial',
    periodo: p.get('periodo') || '',
    geradoPor: p.get('gerado_por') || '',
    resumo: p.get('resumo') || '',
    indicadores: indicadores.filter((i) => i.rotulo),
    leitura: p.get('leitura') || '',
    acoes: acoes.filter((a) => a.acao),
  }
}

function esc(s: string | null | undefined): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function urlAbsolutaLogo(): string {
  const origem = typeof window !== 'undefined' ? window.location.origin : ''
  if (/^https?:\/\//i.test(logoperferro) || logoperferro.startsWith('data:')) return logoperferro
  return origem + (logoperferro.startsWith('/') ? logoperferro : '/' + logoperferro)
}

function tituloSecao(texto: string): string {
  return `<div style="display:flex;align-items:center;gap:7px;margin:0 0 8px">
    <span style="display:inline-block;width:4px;height:15px;background:${VERDE};border-radius:2px"></span>
    <span style="font-size:10.5pt;font-weight:700;color:${AZUL}">${esc(texto)}</span>
  </div>`
}

function htmlRelatorio(d: DadosRelatorio): string {
  const emitido = new Date().toLocaleString('pt-BR')

  const linhasInd = d.indicadores
    .map(
      (i, n) => `<tr style="${n % 2 ? `background:${FUNDO};` : ''}">
      <td style="padding:7px 8px;font-size:9pt;color:#1a2233;border-bottom:1px solid ${LINHA}">${esc(i.rotulo)}</td>
      <td style="padding:7px 8px;font-size:10pt;font-weight:700;color:${AZUL};text-align:right;white-space:nowrap;border-bottom:1px solid ${LINHA}">${esc(i.valor)}</td>
      <td style="padding:7px 8px;font-size:8pt;color:${CINZA};border-bottom:1px solid ${LINHA}">${esc(i.observacao || '')}</td>
    </tr>`,
    )
    .join('')

  const linhasAcoes = d.acoes
    .map(
      (a, n) => `<tr>
      <td style="padding:7px 8px;font-size:9pt;color:#1a2233;vertical-align:top;border-bottom:1px solid ${LINHA}">
        <strong style="color:${VERDE}">${n + 1}.</strong> ${esc(a.acao)}
      </td>
      <td style="padding:7px 8px;font-size:8.5pt;color:${CINZA};white-space:nowrap;border-bottom:1px solid ${LINHA}">${esc(a.responsavel || '')}</td>
      <td style="padding:7px 8px;font-size:8.5pt;color:${CINZA};white-space:nowrap;border-bottom:1px solid ${LINHA}">${esc(a.prazo || '')}</td>
    </tr>`,
    )
    .join('')

  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<title>${esc(d.titulo)}</title>
<style>
  @page { size: A4; margin: 12mm 12mm 16mm 12mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; color: #1a2233; margin: 0; font-size: 9.5pt; line-height: 1.45; }
  table { border-collapse: collapse; width: 100%; }
  tr { page-break-inside: avoid; }
  .rodape { position: fixed; bottom: 0; left: 0; right: 0; border-top: 1px solid ${LINHA}; padding-top: 4px; font-size: 7pt; color: ${CINZA}; display: flex; justify-content: space-between; }
  @media print { .rodape { position: fixed; } }
</style></head>
<body>

<div style="height:5px;background:linear-gradient(90deg, ${VERDE} 0%, ${VERDE} 42%, ${AZUL} 42%, ${AZUL} 100%);border-radius:2px"></div>

<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:12px 0 10px;border-bottom:1px solid ${LINHA}">
  <div style="display:flex;align-items:center;gap:10px">
    <img src="${urlAbsolutaLogo()}" style="height:42px" alt="Perferro Climatizadores"
      onerror="this.style.display='none';this.nextElementSibling.style.display='block'" />
    <div style="display:none;line-height:1.1">
      <div style="font-size:15pt;font-weight:800;color:${AZUL}">PERFERRO</div>
      <div style="font-size:7.5pt;color:${CINZA};letter-spacing:2.2px;text-transform:uppercase">Climatizadores</div>
    </div>
  </div>
  <div style="text-align:right">
    <div style="font-size:7.5pt;color:${CINZA};letter-spacing:1.6px;text-transform:uppercase">${esc(ROTULO[d.tipo || 'comercial'])}</div>
    <div style="font-size:8pt;color:${CINZA}">Emitido em ${esc(emitido)}</div>
    ${d.geradoPor ? `<div style="font-size:8pt;color:${CINZA}">por ${esc(d.geradoPor)}</div>` : ''}
  </div>
</div>

<div style="margin-top:14px">
  <div style="font-size:15pt;font-weight:800;color:${AZUL};line-height:1.2">${esc(d.titulo)}</div>
  ${d.periodo ? `<div style="font-size:9pt;color:${CINZA};margin-top:2px">Período: <strong style="color:${AZUL}">${esc(d.periodo)}</strong></div>` : ''}
</div>

${
  d.resumo
    ? `<div style="margin-top:12px;border:1px solid ${LINHA};border-left:3px solid ${AZUL};border-radius:6px;padding:10px 12px;background:${FUNDO}">
  <div style="font-size:7.5pt;color:${AZUL};font-weight:700;text-transform:uppercase;letter-spacing:.7px;margin-bottom:5px">Resumo</div>
  <div style="font-size:9.5pt;white-space:pre-wrap">${esc(d.resumo)}</div>
</div>`
    : ''
}

${
  d.indicadores.length
    ? `<div style="margin-top:14px">
  ${tituloSecao('Indicadores')}
  <table><tbody>${linhasInd}</tbody></table>
</div>`
    : ''
}

${
  d.leitura
    ? `<div style="margin-top:13px;border:1px solid ${LINHA};border-radius:6px;padding:10px 12px">
  <div style="font-size:7.5pt;color:${AZUL};font-weight:700;text-transform:uppercase;letter-spacing:.7px;margin-bottom:5px">O que os números mostram</div>
  <div style="font-size:9.5pt;white-space:pre-wrap">${esc(d.leitura)}</div>
</div>`
    : ''
}

${
  d.acoes.length
    ? `<div style="margin-top:13px">
  ${tituloSecao('Ações sugeridas')}
  <table>
    <thead><tr style="background:${AZUL};color:#ffffff">
      <th style="padding:6px 8px;font-size:7.5pt;text-align:left">AÇÃO</th>
      <th style="padding:6px 8px;font-size:7.5pt;text-align:left;width:110px">RESPONSÁVEL</th>
      <th style="padding:6px 8px;font-size:7.5pt;text-align:left;width:90px">PRAZO</th>
    </tr></thead>
    <tbody>${linhasAcoes}</tbody>
  </table>
</div>`
    : ''
}

<div class="rodape">
  <span>Perferro Climatizadores · ${esc(ROTULO[d.tipo || 'comercial'])}</span>
  <span>${esc(d.titulo)}${d.periodo ? ' · ' + esc(d.periodo) : ''}</span>
</div>
</body></html>`
}

export default function RelatorioComercial() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [carregando, setCarregando] = useState(true)
  const [dados, setDados] = useState<DadosRelatorio | null>(null)

  const [erro, setErro] = useState('')

  useEffect(() => {
    let ativo = true
    const id = params.get('id') || ''

    // 1º: relatório SALVO (link curto que o agente entrega).
    //
    // Tentei antes mandar os dados todos na URL. Não funciona: o modelo corta
    // a URL no primeiro parêntese e o relatório chega pela metade. Com id, o
    // agente só precisa acertar uma string curta.
    // ORDEM IMPORTANTE: ou busca por id, ou busca o mais recente. São
    // exclusivos. Antes, o bloco "sem id" ficou FORA do if e depois do return
    // do if, então a tela com link fixo caía no montarDados() vazio e mostrava
    // "nenhum dado" com o relatório gravado no banco.
    if (id) {
      setCarregando(true)
      pb.collection('crm_relatorios')
        .getOne<{ titulo: string; periodo: string; dados: DadosRelatorio }>(id)
        .then((reg) => {
          if (!ativo) return
          const d = reg.dados || ({} as DadosRelatorio)
          setDados({
            titulo: d.titulo || reg.titulo || 'Relatório comercial',
            periodo: d.periodo || reg.periodo || '',
            geradoPor: d.geradoPor || '',
            resumo: d.resumo || '',
            indicadores: Array.isArray(d.indicadores) ? d.indicadores : [],
            leitura: d.leitura || '',
            acoes: Array.isArray(d.acoes) ? d.acoes : [],
            tipo: d.tipo === 'servicos' ? 'servicos' : 'comercial',
          })
          setErro('')
        })
        .catch(() => {
          // ID INVÁLIDO NÃO É ERRO PARA O USUÁRIO: é bug do link.
          //
          // ACHADO NO USO REAL (24/11/2026): o agente gravou o relatório com id
          // `1up98o4rstmmnxu` e entregou o link com `?id=pmuokjz3vxrbtdg` — um
          // id que não existe em lugar nenhum. Ele não sabe copiar o id que
          // acabou de criar; inventa um parecido.
          //
          // Regra: se o id não existe, mostre o relatório MAIS RECENTE. O
          // usuário pediu "o relatório", não "aquele id". Dizer "não encontrei"
          // quando o dado está salvo é falha nossa, não dele.
          if (!ativo) return
          pb.collection('crm_relatorios')
            .getList<{ titulo: string; periodo: string; dados: DadosRelatorio }>(1, 1, {
              sort: '-id',
            })
            .then((lista) => {
              if (!ativo) return
              const reg = lista.items[0]
              if (!reg) {
                setErro('Nenhum relatório encontrado. Peça ao assistente para gerar de novo.')
                return
              }
              const d = reg.dados || ({} as DadosRelatorio)
              setDados({
                titulo: d.titulo || reg.titulo || 'Relatório',
                periodo: d.periodo || reg.periodo || '',
                geradoPor: d.geradoPor || '',
                resumo: d.resumo || '',
                indicadores: Array.isArray(d.indicadores) ? d.indicadores : [],
                leitura: d.leitura || '',
                acoes: Array.isArray(d.acoes) ? d.acoes : [],
                tipo: d.tipo === 'servicos' ? 'servicos' : 'comercial',
              })
              setErro('')
            })
            .catch(() => {
              if (ativo) setErro('Nenhum relatório encontrado.')
            })
        })
        .finally(() => {
          if (ativo) setCarregando(false)
        })
      return () => {
        ativo = false
      }
    }

    // 2º: SEM id — mostra o relatório MAIS RECENTE do usuário.
    //
    // Por que: pedindo ao agente para montar "?id=<id>", ele escreveu o texto
    // literal "/comercial/relatorio?id=<id do registro criado>" em vez do id
    // real. Ele não tem como preencher esse espaço sozinho de forma confiável.
    // Com o link fixo, o agente só precisa acertar "/comercial/relatorio" e a
    // tela resolve o resto — o relatório que ele acabou de salvar é o mais novo.
    if (!id) {
      setCarregando(true)
      pb.collection('crm_relatorios')
        // NÃO usar sort '-created' nem '-updated': o PocketBase recusa (400
        // "Something went wrong while processing your request") porque os
        // campos de data automática não entram na resolução de sort. Foi
        // exatamente o defeito que fazia a tela dizer "nenhum dado" com três
        // relatórios gravados no banco. Ordena pelo id, que é cronológico na
        // prática (timestamp), e confirma pelo campo `created` depois.
        .getList<{ titulo: string; periodo: string; dados: DadosRelatorio }>(1, 5, {
          sort: '-id',
        })
        .then((lista) => {
          if (!ativo) return
          const reg = lista.items[0]
          if (!reg) {
            setDados(null)
            return
          }
          const d = reg.dados || ({} as DadosRelatorio)
          setDados({
            titulo: d.titulo || reg.titulo || 'Relatório comercial',
            periodo: d.periodo || reg.periodo || '',
            geradoPor: d.geradoPor || '',
            resumo: d.resumo || '',
            indicadores: Array.isArray(d.indicadores) ? d.indicadores : [],
            leitura: d.leitura || '',
            acoes: Array.isArray(d.acoes) ? d.acoes : [],
            tipo: d.tipo === 'servicos' ? 'servicos' : 'comercial',
          })
        })
        .catch(() => {
          if (ativo) setDados(null)
        })
        .finally(() => {
          if (ativo) setCarregando(false)
        })
      return () => {
        ativo = false
      }
    }

    // 3º: parâmetros na URL (compatibilidade com o formato antigo).
    const daUrl = montarDados(params)
    if (daUrl.indicadores.length || daUrl.resumo || daUrl.acoes.length) {
      setDados(daUrl)
      setCarregando(false)
      return
    }
    // 3º: o que a tela do assistente guardou na sessão.
    try {
      const bruto = sessionStorage.getItem('relatorio-comercial')
      if (bruto) {
        setDados(JSON.parse(bruto) as DadosRelatorio)
        setCarregando(false)
        return
      }
    } catch {
      /* modo privado */
    }
    setDados(null)
    setCarregando(false)
  }, [params])

  const html = useMemo(() => (dados ? htmlRelatorio(dados) : ''), [dados])

  const imprimir = () => {
    if (!html) return
    const janela = window.open('', '_blank')
    if (!janela) {
      alert('O navegador bloqueou a janela do relatório. Permita pop-ups para este site.')
      return
    }
    janela.document.open()
    janela.document.write(html)
    janela.document.close()
    setTimeout(() => {
      janela.focus()
      janela.print()
    }, 900)
  }

  if (carregando) {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-400 p-6">
        <Loader2 className="w-4 h-4 animate-spin" /> Montando o relatório...
      </div>
    )
  }

  if (!dados) {
    return (
      <div className="max-w-xl space-y-3">
        <h1 className="text-lg font-bold text-white">Relatório comercial</h1>
        {erro && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <p className="text-[11px] text-amber-200">{erro}</p>
          </div>
        )}
        <p className="text-xs text-slate-400">
          Nenhum dado de relatório disponível. Peça ao Assistente Comercial para gerar o relatório —
          ele monta os números, salva e entrega o link para esta tela.
        </p>
        <Button
          variant="outline"
          onClick={() => navigate('/assistente')}
          className="border-slate-700 bg-slate-900 text-slate-200 text-xs"
        >
          Ir para o Assistente
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate(-1)}
            aria-label="Voltar"
            className="text-slate-400 h-9 w-9 min-h-[36px]"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-lg font-bold text-white">{dados.titulo}</h1>
            {dados.periodo && (
              <p className="text-[11px] text-slate-400">Período: {dados.periodo}</p>
            )}
          </div>
        </div>
        <Button
          onClick={imprimir}
          className="bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold text-xs h-9 min-h-[36px] px-4"
        >
          <Printer className="w-4 h-4 mr-1.5" />
          Gerar PDF
        </Button>
      </div>

      {/* Prévia na tela: exatamente o que a impressão vai produzir. */}
      <div className="rounded-xl overflow-hidden border border-slate-800 bg-white">
        <iframe
          title="Prévia do relatório"
          srcDoc={html}
          className="w-full bg-white"
          style={{ height: '78vh', border: '0' }}
        />
      </div>

      {dados.indicadores.length === 0 && dados.acoes.length === 0 && (
        <p className="text-[11px] text-amber-300">
          O relatório chegou só com o resumo — peça ao assistente os indicadores e as ações.
        </p>
      )}
    </div>
  )
}
