import type { Conserto } from '@/services/consertos'
import logoPerferroAsset from '@/assets/logos-da-perferro-silmples-verd-azul-1-ea0cb.png'

/**
 * RELATÓRIO DE CONSERTO EM PDF (16/12/2026).
 *
 * RELATO DO DONO: "O relatório de OS de consertos não vira PDF igual o relatório
 * de OS de campo."
 *
 * POR QUE NÃO EXISTIA: a ordem de conserto nasceu com a ficha na tela e as
 * fotos, mas sem documento. O relatório de campo tem rota própria
 * (`/servicos/:id/relatorio`) que imprime pelo navegador; o conserto não tinha
 * nem a rota nem o HTML. Fechar a ordem sem papel é o tipo de falha que só
 * aparece no balcão, com o cliente na frente.
 *
 * POR QUE O MESMO CAMINHO DO RELATÓRIO DE CAMPO (tela + window.print()):
 *  - o PDF sai pelo gerador do próprio aparelho, sem biblioteca pesada;
 *  - no celular o "Salvar como PDF" já existe no menu de impressão;
 *  - reaproveita a folha de estilo (`reportStyles.ts`), então a marca é a mesma.
 * A alternativa (gerar o arquivo no servidor) exigiria dependência nova e não
 * resolveria o caso sem internet.
 *
 * O QUE ESTE DOCUMENTO TEM, e por quê:
 *  - DADOS DO CLIENTE e do aparelho: identifica de quem é a peça que ficou na
 *    bancada.
 *  - O QUE O CLIENTE RELATOU x O QUE O TÉCNICO ENCONTROU: os dois lado a lado.
 *    É a separação que resolve discussão sobre o defeito — foi o dono quem pediu
 *    esses dois campos separados.
 *  - FOTOS ANTES e DEPOIS: é o que prova o estado do aparelho.
 *  - VALOR: o orçamento que o cliente aprovou.
 *  - ASSINATURA do cliente e do técnico na entrega.
 */
export interface ConsertoReportData {
  conserto: Conserto
  /**
   * Fotos por nome de arquivo, já em `data:` URI. É o que faz a foto sair no
   * PDF sem depender do servidor (mesmo padrão do relatório de campo).
   */
  fotos?: Record<string, string>
  /** URL da foto, quando não houver a versão local. */
  urlFoto?: (arquivo: string, campo: 'fotos_antes' | 'fotos_depois') => string
  /**
   * EMPRESA QUE EMITE O DOCUMENTO (dono, 18/12/2026).
   *
   * PEDIDO: "os orçamentos tanto de negociações de vendas quanto de concertos já
   * sai com os dados da empresa selecionada corretamente".
   *
   * O relatório de conserto escrevia "Perferro Climatizadores" e a logo da
   * Perferro FIXOS no código — um conserto aberto na GF MT saía com o CNPJ
   * errado no papel entregue ao cliente. Agora a emitente vem de quem chama,
   * igual ao orçamento de venda.
   */
  emitente?: {
    nome?: string
    cnpj?: string
    linha2?: string
    telefone?: string
  }
}

function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function moeda(v: number): string {
  return (v || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
  })
}

/** Data ISO (YYYY-MM-DD) em dd/mm/aaaa. Texto vazio vira travessão. */
function dataBr(iso: string): string {
  if (!iso || iso.length < 10) return '—'
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
}

export const NOME_ETAPA_CONSERTO: Record<string, string> = {
  em_avaliacao: 'Em avaliação',
  avaliacao_finalizada: 'Avaliação finalizada',
  pronto_retirada: 'Pronto para retirada',
  concerto_finalizado: 'Concerto finalizado',
  sem_concerto: 'Sem conserto',
}

/**
 * O corpo do relatório, no formato que `reportStyles.ts` espera: tudo dentro de
 * `.rpt-scope`, usando as classes `box`, `section-title` e `header-bar`.
 *
 * Escrever HTML à mão é adequado aqui porque é documento de impressão, não
 * interface — não tem estado, evento nem re-render.
 */
export function buildConsertoReportHtml(data: ConsertoReportData): string {
  const { conserto: c, fotos = {}, urlFoto, emitente } = data
  const esc = escapeHtml

  /**
   * EMITENTE DO PAPEL (dono, 18/12/2026).
   *
   * O cabeçalho e o rodapé escreviam "Perferro Climatizadores" FIXO: um conserto
   * aberto na GF saía com o nome da outra empresa no papel entregue ao cliente.
   *
   * Aqui a emitente vem de quem chama (`emitente`), igual ao orçamento de venda.
   * O padrão "Perferro" fica só como rede de segurança para chamada antiga que
   * ainda não passe o dado — e some no primeiro build. As três empresas têm o
   * MESMO nome fantasia, então o CNPJ é o que de fato identifica: por isso ele
   * vai na linha de baixo, sempre que existir.
   */
  const nomeEmitente = emitente?.nome || 'Perferro Climatizadores'
  const linhaEmitente = [emitente?.cnpj ? `CNPJ ${emitente.cnpj}` : '', emitente?.linha2]
    .filter(Boolean)
    .join(' · ')
  const urlDe = (arquivo: string, campo: 'fotos_antes' | 'fotos_depois'): string => {
    const local = fotos[arquivo]
    if (local) return local
    return urlFoto ? urlFoto(arquivo, campo) : ''
  }

  /**
   * Grade de fotos, três por linha. Foto que não resolve (`src` vazio) é
   * DESCARTADA em vez de virar quadrado quebrado no documento do cliente.
   */
  const gradeFotos = (arquivos: string[], campo: 'fotos_antes' | 'fotos_depois'): string => {
    const validas = arquivos.map((a) => ({ nome: a, src: urlDe(a, campo) })).filter((f) => f.src)
    if (validas.length === 0) return ''
    return `
      <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 8px;">
        ${validas
          .map(
            (f) => `
          <div style="border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; background: #fff;">
            <img src="${esc(f.src)}" alt="" style="display: block; width: 100%; height: 118px; object-fit: cover;" />
          </div>`,
          )
          .join('')}
      </div>`
  }

  /**
   * BLOCO DE TEXTO CONDICIONAL.
   * Campo vazio não vira seção com travessão: some. Um relatório cheio de "—"
   * parece inacabado para quem recebe.
   */
  const blocoTexto = (titulo: string, texto: string): string => {
    if (!texto || !String(texto).trim()) return ''
    return `
      <div class="box" style="page-break-inside: avoid;">
        <div class="section-title">${esc(titulo)}</div>
        <div style="font-size: 12px; color: #334155; white-space: pre-wrap;">${esc(texto)}</div>
      </div>`
  }

  const semConserto = c.status === 'sem_concerto'
  const valor = semConserto ? 0 : c.valor || 0
  const totalAntes = (c.fotos_antes || []).length
  const totalDepois = (c.fotos_depois || []).length

  return `
  <div class="header-bar">
    <div class="logo-box">
      <img src="${esc(logoPerferroAsset)}" alt="${esc(nomeEmitente)}" />
    </div>
    <div style="flex: 1;">
      <h1 style="margin: 0; font-size: 18px; font-weight: 800; letter-spacing: -0.02em;">${esc(nomeEmitente)}</h1>
      ${
        linhaEmitente
          ? `<p style="margin: 1px 0 0; font-size: 10px; opacity: 0.9;">${esc(linhaEmitente)}</p>`
          : ''
      }
      <p style="margin: 3px 0 0; font-size: 11px; opacity: 0.9;">Relatório de Conserto — Bancada de Eletrônica</p>
    </div>
    <div style="text-align: right;">
      <div class="accent-pill">${esc(c.numero)}</div>
      <div style="font-size: 11px; margin-top: 4px; opacity: 0.85;">Entrada: ${esc(dataBr(c.entrada_em))}</div>
    </div>
  </div>

  <!-- Cliente e equipamento -->
  <div class="box" style="page-break-inside: avoid;">
    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px;">
      <div>
        <div class="section-title">Cliente</div>
        <div style="font-size: 14px; font-weight: 700; color: #0f172a;">${esc(c.cliente || 'Não informado')}</div>
        ${c.cliente_telefone ? `<div style="font-size: 11px; color: #64748b;">Tel: ${esc(c.cliente_telefone)}</div>` : ''}
      </div>
      <div>
        <div class="section-title">Equipamento</div>
        <div style="font-size: 13px; font-weight: 700; color: #314366;">${esc(c.equipamento || '—')}</div>
        <div style="font-size: 11px; color: #475569; margin-top: 2px;">
          ${c.marca_modelo ? `<strong>Marca/Modelo:</strong> ${esc(c.marca_modelo)}<br/>` : ''}
          ${c.numero_serie ? `<strong>Nº de série:</strong> ${esc(c.numero_serie)}<br/>` : ''}
          <strong>Situação:</strong> ${esc(NOME_ETAPA_CONSERTO[c.status] || c.status)}
        </div>
      </div>
    </div>
  </div>

  <!-- O QUE O CLIENTE DISSE x O QUE O TÉCNICO ENCONTROU -->
  <div class="box" style="page-break-inside: avoid;">
    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px;">
      <div>
        <div class="section-title">Problema relatado pelo cliente</div>
        <div style="font-size: 12px; color: #334155; white-space: pre-wrap;">${esc(c.problema_cliente || '—')}</div>
      </div>
      <div>
        <div class="section-title">Como o técnico recebeu</div>
        <div style="font-size: 12px; color: #334155; white-space: pre-wrap;">${esc(c.relato_recebimento || '—')}</div>
      </div>
    </div>
  </div>

  ${blocoTexto('Problema identificado', c.diagnostico)}
  ${blocoTexto('Serviços realizados', c.servicos_realizados)}
  ${blocoTexto('Peças utilizadas', c.pecas_utilizadas)}

  ${
    totalAntes > 0
      ? `<div class="box" style="page-break-inside: avoid;">
    <div class="section-title">Fotos — antes do conserto</div>
    ${gradeFotos(c.fotos_antes || [], 'fotos_antes')}
  </div>`
      : ''
  }

  ${
    totalDepois > 0
      ? `<div class="box" style="page-break-inside: avoid;">
    <div class="section-title">Fotos — depois do conserto</div>
    ${gradeFotos(c.fotos_depois || [], 'fotos_depois')}
  </div>`
      : ''
  }

  ${
    semConserto
      ? `<div class="box" style="page-break-inside: avoid; background: #fef2f2; border-color: #fecaca;">
    <div class="section-title" style="color: #991b1b; border-color: #991b1b;">Motivo de não ter conserto</div>
    <div style="font-size: 12px; color: #7f1d1d; white-space: pre-wrap;">${esc(c.motivo_sem_concerto || '—')}</div>
  </div>`
      : ''
  }

  <!-- Valor -->
  <div class="box" style="page-break-inside: avoid; background: #314366; border-color: #314366;">
    <div style="display: flex; align-items: center; justify-content: space-between; gap: 16px;">
      <div>
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #c7d2e0; font-weight: 700;">
          ${semConserto ? 'Serviço' : 'Valor do conserto'}
        </div>
        <div style="font-size: 11px; color: #c7d2e0; margin-top: 2px;">
          ${
            semConserto
              ? 'Aparelho devolvido sem conserto — sem cobrança.'
              : `Avaliado em ${esc(dataBr(c.avaliado_em))}`
          }
        </div>
      </div>
      <div style="font-size: 22px; font-weight: 800; color: #ffffff; white-space: nowrap;">
        ${esc(moeda(valor))}
      </div>
    </div>
  </div>

  <!-- Assinaturas -->
  <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 20px; page-break-inside: avoid;">
    <div style="border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; text-align: center;">
      <div style="height: 50px; display: flex; align-items: flex-end; justify-content: center;">
        <div style="border-bottom: 1px solid #475569; width: 80%; height: 1px;"></div>
      </div>
      <div style="font-size: 11px; color: #475569; margin-top: 6px; font-weight: 600;">${esc(c.cliente || 'Cliente')}</div>
      <div style="font-size: 10px; color: #94a3b8;">Retirada do equipamento</div>
    </div>
    <div style="border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; text-align: center;">
      <div style="height: 50px; display: flex; align-items: flex-end; justify-content: center;">
        <div style="border-bottom: 1px solid #475569; width: 80%; height: 1px;"></div>
      </div>
      <div style="font-size: 11px; color: #475569; margin-top: 6px; font-weight: 600;">${esc(c.tecnico || 'Técnico responsável')}</div>
      <div style="font-size: 10px; color: #94a3b8;">Responsável pelo conserto</div>
    </div>
  </div>

  <!-- Rodapé -->
  <div style="margin-top: 18px; border-top: 1px solid #e2e8f0; padding-top: 8px; font-size: 10px; color: #94a3b8; display: flex; justify-content: space-between; gap: 12px;">
    <span>${esc(nomeEmitente)} — relatório de conserto ${esc(c.numero)}</span>
    <span>${esc(dataBr(c.entrada_em) ? `Entrada ${dataBr(c.entrada_em)}` : '')}${
      c.entregue_em ? ` · Entrega ${esc(dataBr(c.entregue_em))}` : ''
    }</span>
  </div>
  `
}
