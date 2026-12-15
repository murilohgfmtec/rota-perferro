/**
 * Orçamento em PDF — desenho profissional com a identidade da Perferro.
 *
 * TÉCNICA
 * Monta HTML e abre a impressão do navegador ("Salvar como PDF"), igual ao
 * relatório de OS. Assim o documento sai igual em celular e desktop, a logo e
 * as fotos vêm por URL e não há biblioteca de layout no bundle.
 *
 * O QUE MUDOU (pedido do dono, 19/11/2026: "muito feio e bagunçado")
 *  - cabeçalho com faixa da marca, título e número destacados;
 *  - dados do cliente e do orçamento em dois quadros, não em texto solto;
 *  - tabela com cabeçalho escuro, linhas zebradas e valores alinhados à
 *    direita (dinheiro alinhado à direita é o que permite comparar de olho);
 *  - total em quadro próprio, grande, com a cor da marca;
 *  - condições e observações em quadros separados, não em parágrafo corrido;
 *  - SEÇÃO DO PARCEIRO COMERCIAL: quando o orçamento é de revendedor, ele ganha
 *    um quadro próprio, com a logo e todos os dados dele — antes as duas logos
 *    ficavam lado a lado no topo e o cliente não sabia quem estava vendendo;
 *  - rodapé fixo com número do orçamento e página.
 *
 * REGRAS DO DOCUMENTO
 *  - o que não existe não aparece: campo vazio é omitido, nunca preenchido com
 *    traço ou valor inventado;
 *  - dinheiro sempre em real, com duas casas;
 *  - nada de texto gigante: o documento é para ser lido, não impressionar.
 */

import logoperferro from '@/assets/logos-da-perferro-silmples-verd-azul-1-ea0cb.png'
import type { DadosOrcamento } from '@/services/crm'

function esc(s: string | null | undefined): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function moeda(v: number): string {
  return (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function dataBR(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso)
  if (isNaN(d.getTime())) return iso
  return d.toLocaleDateString('pt-BR')
}

/**
 * URL absoluta: o HTML do PDF abre em outra janela e precisa do host.
 *
 * BUG (relatado pelo dono em 19/11/2026: "está sem a logo da Perferro"): a
 * janela do PDF é criada por `window.open('', '_blank')`, então o documento
 * nasce em `about:blank`. Nesse documento, caminho RELATIVO não resolve: a
 * logo importada pelo Vite chega como `/assets/logos-...png` e o navegador
 * procura em `about:blank/assets/...`, que não existe. A imagem some sem erro
 * nenhum na tela.
 *
 * Agora:
 *  - `/assets/...` e qualquer caminho iniciado por `/` recebem a ORIGEM da
 *    página (é onde o bundle vive);
 *  - `/api/...` e `/backend/...` recebem o host do backend (o PocketBase fica
 *    fora deste domínio em produção);
 *  - o resto continua intocado.
 */
function absoluta(url: string): string {
  if (!url) return ''
  if (/^https?:\/\//i.test(url) || url.startsWith('data:')) return url

  const origem = typeof window !== 'undefined' ? window.location.origin : ''
  const backend = import.meta.env.VITE_POCKETBASE_URL || ''

  if (url.startsWith('/api/') || url.startsWith('/backend/')) {
    return (backend || origem) + url
  }
  if (url.startsWith('/')) {
    return origem + url
  }
  return url
}

/** Logo da Perferro em URL absoluta — sempre presente no documento. */
function logoPerferroAbsoluta(): string {
  const origem = typeof window !== 'undefined' ? window.location.origin : ''
  if (/^https?:\/\//i.test(logoperferro)) return logoperferro
  if (logoperferro.startsWith('data:')) return logoperferro
  return origem + (logoperferro.startsWith('/') ? logoperferro : '/' + logoperferro)
}

// Identidade da Perferro.
const AZUL = '#121926'
const AZUL_CLARO = '#314366'
const VERDE = '#81C64D'
const CINZA = '#64748b'
const CINZA_LINHA = '#e2e8f0'
const CINZA_FUNDO = '#f8fafc'

/** Bloco de rótulo + valor; não renderiza nada quando o valor é vazio. */
function campo(rotulo: string, valor: string | null | undefined): string {
  if (!valor || !String(valor).trim()) return ''
  return `<div style="margin-bottom:5px">
    <div style="font-size:7pt;color:${CINZA};text-transform:uppercase;letter-spacing:.6px">${esc(rotulo)}</div>
    <div style="font-size:9.5pt;color:#1a2233">${esc(valor)}</div>
  </div>`
}

/** Título de seção: régua curta na cor da marca e texto curto. */
function tituloSecao(texto: string): string {
  return `<div style="display:flex;align-items:center;gap:7px;margin:0 0 8px">
    <span style="display:inline-block;width:4px;height:15px;background:${VERDE};border-radius:2px"></span>
    <span style="font-size:10.5pt;font-weight:700;color:${AZUL};letter-spacing:.2px">${esc(texto)}</span>
  </div>`
}

/**
 * DADOS DA EMITENTE — 02/12/2026.
 *
 * PROBLEMA: o PDF imprimia só a logo. O cliente recebia um orçamento sem o
 * CNPJ da Perferro, sem endereço e sem telefone — e a Tina, para resolver isso,
 * montou um PDF por fora com os dados digitados à mão. O dono proibiu esse
 * contorno: o documento tem de sair do sistema.
 *
 * Agora estes dados vêm da coleção `empresa` (migration 0079). O campo é
 * opcional no tipo para não quebrar chamada antiga: sem ele, o cabeçalho segue
 * como antes, só com a logo. Com ele, sai completo.
 */
export type DadosEmitente = {
  razao_social?: string
  nome_fantasia?: string
  cnpj?: string
  inscricao_estadual?: string
  endereco?: string
  numero?: string
  complemento?: string
  bairro?: string
  cidade?: string
  uf?: string
  cep?: string
  telefone?: string
  whatsapp?: string
  email?: string
  site?: string
  logo?: string
  rodape_orcamento?: string
}

export function gerarHtmlOrcamento(d: DadosOrcamento & { emitente?: DadosEmitente }): string {
  const rev = d.proposta.modo === 'revendedor' && d.revendedor ? d.revendedor : null
  const geradoEm = new Date().toLocaleDateString('pt-BR')
  const emp = d.emitente || {}

  /**
   * Linha de identificação da emitente, montada só com o que existe.
   *
   * Regra do próprio documento (está no topo deste arquivo): o que não existe
   * não aparece. Então nada de "CNPJ: —" quando o campo estiver vazio; a peça
   * some e o resto fica alinhado.
   */
  const pedacosEmitente: string[] = []
  if (emp.cnpj) pedacosEmitente.push('CNPJ ' + emp.cnpj)
  const linhaEndereco = [emp.endereco, emp.numero, emp.complemento]
    .filter(function (x) {
      return x && String(x).trim()
    })
    .join(', ')
  const cidadeUf = [emp.cidade, emp.uf].filter(Boolean).join('/')
  const cepTxt = emp.cep ? 'CEP ' + emp.cep : ''
  const enderecoCompleto = [
    linhaEndereco,
    emp.bairro,
    [cidadeUf, cepTxt].filter(Boolean).join(' - '),
  ]
    .filter(function (x) {
      return x && String(x).trim()
    })
    .join(' · ')
  if (enderecoCompleto) pedacosEmitente.push(enderecoCompleto)
  const contatoEmitente = [emp.telefone, emp.whatsapp, emp.email, emp.site]
    .filter(function (x) {
      return x && String(x).trim()
    })
    .join(' · ')
  if (contatoEmitente) pedacosEmitente.push(contatoEmitente)

  // ---------------------------------------------------------------- itens
  const linhasItens = d.itens
    .map((it, i) => {
      const fundo = i % 2 === 1 ? `background:${CINZA_FUNDO};` : ''
      return `<tr style="${fundo}">
        <td style="padding:7px 6px;text-align:center;color:${CINZA};font-size:8.5pt;vertical-align:top">${i + 1}</td>
        <td style="padding:7px 6px;vertical-align:top">
          <!-- MODELO em destaque: é o que o cliente confere contra a nota. -->
          <div style="font-size:10pt;font-weight:700;color:#1a2233">${esc(it.descricao)}</div>
          ${/* Descrição comercial do cadastro, como texto de apoio — pedido do dono. */ ''}
          ${it.descricao_completa ? `<div style="font-size:8pt;color:${AZUL_CLARO};margin-top:2px;line-height:1.4">${esc(it.descricao_completa)}</div>` : ''}
          ${it.especificacoes ? `<div style="font-size:7.8pt;color:${CINZA};margin-top:3px;line-height:1.4;white-space:pre-line">${esc(it.especificacoes)}</div>` : ''}
          ${it.observacao ? `<div style="font-size:8pt;color:${AZUL_CLARO};margin-top:2px;font-style:italic">${esc(it.observacao)}</div>` : ''}
        </td>
        <td style="padding:7px 6px;text-align:center;font-size:9.5pt;vertical-align:top">${it.quantidade}</td>
        <td style="padding:7px 6px;text-align:right;font-size:9.5pt;vertical-align:top;white-space:nowrap">${moeda(it.valor_unitario)}</td>
        <td style="padding:7px 6px;text-align:right;font-size:9.5pt;font-weight:600;vertical-align:top;white-space:nowrap">${moeda(it.total)}</td>
      </tr>`
    })
    .join('')

  /**
   * PÁGINA DE FOTOS — agora com TODAS as fotos do cadastro.
   *
   * O dono apontou em 02/12/2026: "você adicionou apenas uma do duto e não do
   * equipamento, a Tina adicionou três puxadas do site, gostaria que fosse as
   * três". O cadastro do CP1500 já tinha as três; este bloco usava só a
   * primeira e as outras duas nunca chegavam ao papel.
   *
   * LAYOUT: o primeiro aparelho ocupa a linha inteira com as suas fotos lado a
   * lado (é o equipamento principal da proposta); os demais ficam em dois
   * cartões por linha. Foto grande demais empurra especificação para a página
   * seguinte e o cliente lê a ficha sem saber de que aparelho ela é.
   */
  const itensComFoto = d.itens.filter(function (it) {
    return (it.fotos && it.fotos.length) || it.foto
  })
  const fotosDe = function (it: any) {
    if (it.fotos && it.fotos.length) return it.fotos
    return it.foto ? [it.foto] : []
  }
  /**
   * FOTO + FICHA JUNTO DO REPRESENTANTE — pedido do dono em 02/12/2026:
   * "coloque a terceira página que é a foto e especificação do aparelho na
   * segunda página logo após os dados do representante".
   *
   * ANTES: a galeria abria sempre numa página nova (`page-break-before:always`)
   * e, num orçamento curto, sobrava uma folha só com a foto — o cliente
   * recebia o documento com uma página quase vazia no meio.
   *
   * AGORA: sem quebra forçada. Ela entra logo abaixo do fecho (onde ficam os
   * dados de quem atende) e flui na mesma página quando cabe. Se não couber,
   * o navegador quebra sozinho, sem folha em branco.
   */
  const galeria = itensComFoto.length
    ? `<div style="margin-top:14px;page-break-inside:avoid">
      ${tituloSecao('Equipamento deste orçamento')}
      ${itensComFoto
        .map(function (it, indice) {
          const lista = fotosDe(it)
          const larguraFoto = lista.length > 1 ? Math.floor(100 / Math.min(lista.length, 3)) : 100
          return `<div style="margin-bottom:12px;border:1px solid ${CINZA_LINHA};border-radius:8px;overflow:hidden;page-break-inside:avoid">
            <div style="display:flex;flex-wrap:wrap;gap:6px;padding:8px;background:${CINZA_FUNDO}">
              ${lista
                .map(function (url) {
                  return `<div style="width:${larguraFoto}%;min-width:${larguraFoto}%;height:${
                    indice === 0 ? 190 : 150
                  }px;display:flex;align-items:center;justify-content:center;background:#ffffff;border:1px solid ${CINZA_LINHA};border-radius:6px">
                    <img src="${absoluta(url)}" style="max-width:100%;max-height:100%;object-fit:contain" />
                  </div>`
                })
                .join('')}
            </div>
            <div style="padding:8px 10px;border-top:1px solid ${CINZA_LINHA}">
              <div style="font-size:10.5pt;font-weight:700;color:${AZUL};line-height:1.25">${esc(it.descricao)}</div>
              ${it.descricao_completa ? `<div style="font-size:8pt;color:${AZUL_CLARO};margin-top:3px;line-height:1.4">${esc(it.descricao_completa)}</div>` : ''}
              ${it.especificacoes ? `<div style="font-size:7.8pt;color:${CINZA};margin-top:4px;line-height:1.4;white-space:pre-line">${esc(it.especificacoes)}</div>` : ''}
            </div>
          </div>`
        })
        .join('')}
    </div>`
    : ''

  /**
   * PRANCHA DO PROJETO — abaixo das observações, acima do fecho.
   *
   * PEDIDO DO DONO (09/12/2026): "Coloque essa foto de como ficaria os
   * equipamentos no imóvel. Abaixo do campo observações, logo acima do
   * atenciosamente."
   *
   * Então a PRANCHA DO PROJETO (a primeira imagem anexada à proposta) sai da
   * página de anexos do fim do documento e passa a aparecer aqui, entre as
   * observações e o fecho. Ela fica grande, de largura cheia, porque é a
   * ilustração que vende o serviço — e `page-break-inside:avoid` mantém a
   * imagem inteira na mesma folha do fecho quando cabe.
   *
   * Só a primeira imagem entra aqui: se o dono anexar mais de uma, as demais
   * continuam na página de anexos, para o documento não virar álbum.
   */
  const anexosImagem = d.anexos.filter((a) => /\.(jpe?g|png|webp)$/i.test(a.nome))
  const anexosDoc = d.anexos.filter((a) => !/\.(jpe?g|png|webp)$/i.test(a.nome))
  const pranchaProjeto = anexosImagem[0]
  const anexosImagemRestantes = anexosImagem.slice(1)

  const secaoProjeto = pranchaProjeto
    ? `<div style="margin-top:14px;page-break-inside:avoid">
      <div style="border:1px solid ${CINZA_LINHA};border-radius:8px;overflow:hidden">
        <div style="background:${CINZA_FUNDO};border-bottom:1px solid ${CINZA_LINHA};padding:6px 10px;font-size:7.5pt;color:${AZUL};font-weight:700;text-transform:uppercase;letter-spacing:.7px">Como ficam os equipamentos no imóvel</div>
        <img src="${absoluta(pranchaProjeto.url)}" style="display:block;width:100%;max-height:430px;object-fit:contain;background:#ffffff" />
      </div>
    </div>`
    : ''

  // --------------------------------------------------- página de anexos
  const paginaAnexos =
    anexosImagemRestantes.length || anexosDoc.length
      ? `<div style="page-break-before:always">
      ${anexosImagemRestantes.length ? tituloSecao('Anexos') : tituloSecao('Documentos anexados')}
      ${anexosImagemRestantes
        .map(
          (a) => `<div style="margin-bottom:12px;page-break-inside:avoid">
          <img src="${absoluta(a.url)}" style="width:100%;max-height:470px;object-fit:contain;border:1px solid ${CINZA_LINHA};border-radius:8px" />
          <div style="font-size:7.5pt;color:${CINZA};margin-top:4px">${esc(a.nome)}</div>
        </div>`,
        )
        .join('')}
      ${
        anexosDoc.length
          ? `<div style="font-size:8.5pt;color:${CINZA};margin-top:8px">Documentos anexados: ${anexosDoc.map((a) => esc(a.nome)).join(' · ')}</div>`
          : ''
      }
    </div>`
      : ''

  // --------------------------------------- SEÇÃO DO PARCEIRO COMERCIAL
  // Pedido do dono: o revendedor precisa de seção PRÓPRIA, com a logo e as
  // informações dele. Antes as duas logos ficavam lado a lado no cabeçalho e,
  // no fim, o cliente não sabia de quem era a proposta — se da Perferro ou da
  // loja que vendeu. Aqui fica explícito: quem emite, quem entrega o
  // equipamento e quem atende.
  const secaoParceiro = rev
    ? `<div style="margin-top:14px;border:1px solid ${CINZA_LINHA};border-radius:10px;overflow:hidden;page-break-inside:avoid">
      <div style="background:${AZUL};padding:7px 12px;display:flex;align-items:center;justify-content:space-between">
        <span style="font-size:8.5pt;font-weight:700;color:#ffffff;text-transform:uppercase;letter-spacing:.8px">Parceiro comercial</span>
        <span style="font-size:7.5pt;color:#cbd5e1">Quem atende este orçamento</span>
      </div>
      <div style="padding:11px 12px;display:flex;gap:14px;align-items:flex-start">
        <div style="width:112px;flex-shrink:0;text-align:center">
          ${
            rev.logo
              ? `<img src="${absoluta(rev.logo)}" style="max-width:112px;max-height:56px;object-fit:contain" />`
              : `<div style="height:52px;display:flex;align-items:center;justify-content:center;border:1px dashed ${CINZA_LINHA};border-radius:6px;font-size:7pt;color:${CINZA}">sem logo</div>`
          }
        </div>
        <div style="flex:1;min-width:0">
          <div style="font-size:11pt;font-weight:700;color:${AZUL};margin-bottom:2px">${esc(rev.nome)}</div>
          ${rev.razao_social && rev.razao_social !== rev.nome ? `<div style="font-size:8pt;color:${CINZA};margin-bottom:5px">${esc(rev.razao_social)}</div>` : ''}
          <div style="display:flex;flex-wrap:wrap;gap:0 18px">
            <div style="min-width:118px">${campo('CNPJ', rev.cnpj)}</div>
            <div style="min-width:118px">${campo('Telefone', rev.telefone)}</div>
            <div style="min-width:150px">${campo('E-mail', rev.email)}</div>
            <div style="min-width:118px">${campo('Cidade', rev.cidade)}</div>
          </div>
        </div>
      </div>
      ${
        d.representante.nome
          ? `<div style="border-top:1px solid ${CINZA_LINHA};background:${CINZA_FUNDO};padding:8px 12px">
          <span style="font-size:7pt;color:${CINZA};text-transform:uppercase;letter-spacing:.6px">Atendimento</span>
          <div style="font-size:9pt;color:#1a2233;margin-top:1px">
            <strong>${esc(d.representante.nome)}</strong>
            ${d.representante.telefone ? ` · ${esc(d.representante.telefone)}` : ''}
            ${d.representante.email ? ` · ${esc(d.representante.email)}` : ''}
          </div>
        </div>`
          : ''
      }
    </div>`
    : ''

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>Orçamento ${esc(d.proposta.numero)} — ${esc(d.cliente.nome)}</title>
<style>
  @page { size: A4; margin: 12mm 12mm 16mm 12mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body {
    font-family: -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    color: #1a2233; margin: 0; font-size: 9.5pt; line-height: 1.4;
  }
  table { border-collapse: collapse; width: 100%; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  .rodape {
    position: fixed; bottom: 0; left: 0; right: 0;
    border-top: 1px solid ${CINZA_LINHA};
    padding-top: 4px; font-size: 7pt; color: ${CINZA};
    display: flex; justify-content: space-between; align-items: center;
  }
  @media print { .rodape { position: fixed; } }
</style>
</head>
<body>

<!-- ======================= CABEÇALHO =======================
     Faixa da marca no topo e, abaixo, a logo à esquerda com o título do
     documento e o número à direita. O número é o que o cliente cita ao
     ligar, então tem peso visual alto. -->
<div style="height:5px;background:linear-gradient(90deg, ${VERDE} 0%, ${VERDE} 42%, ${AZUL} 42%, ${AZUL} 100%);border-radius:2px"></div>

<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:12px 0 10px;border-bottom:1px solid ${CINZA_LINHA}">
  <div style="display:flex;align-items:center;gap:10px">
    <!-- onerror desenha o nome caso a imagem falhe: um orçamento NUNCA pode
         sair sem identificar a Perferro, e imagem quebrada imprime um espaço
         em branco sem avisar ninguém. -->
    <img
      src="${logoPerferroAbsoluta()}"
      style="height:42px;width:auto"
      alt="Perferro Climatizadores"
      onerror="this.style.display='none';this.nextElementSibling.style.display='block'"
    />
    <div style="display:none;line-height:1.1">
      <div style="font-size:15pt;font-weight:800;color:${AZUL};letter-spacing:-.3px">PERFERRO</div>
      <div style="font-size:7.5pt;color:${CINZA};letter-spacing:2.2px;text-transform:uppercase">Climatizadores</div>
    </div>
  </div>
  <div style="text-align:right">
    <div style="font-size:7.5pt;color:${CINZA};letter-spacing:1.6px;text-transform:uppercase">Proposta comercial</div>
    <div style="font-size:17pt;font-weight:800;color:${AZUL};line-height:1.15;letter-spacing:-.3px">${esc(d.proposta.numero)}</div>
    <div style="font-size:7.5pt;color:${CINZA}">Emitido em ${esc(geradoEm)}</div>
  </div>
</div>

${
  /**
   * IDENTIFICAÇÃO COMPLETA DA EMITENTE — 02/12/2026.
   *
   * Antes saía só a logo. O cliente recebia um orçamento sem CNPJ da Perferro:
   * documento comercial sem emitente identificado não serve para o comprador
   * abrir ordem de compra, e foi por isso que o bloco existe.
   *
   * Só aparece quando há dado: orçamento gerado sem a coleção preenchida sai
   * exatamente como antes, sem linha vazia.
   */
  pedacosEmitente.length
    ? `<div style="margin-top:7px;padding-bottom:8px;border-bottom:1px solid ${CINZA_LINHA};font-size:7.8pt;color:${CINZA};line-height:1.45">
      <span style="color:${AZUL};font-weight:700">${esc(emp.razao_social || emp.nome_fantasia || '')}</span>
      ${emp.razao_social && emp.nome_fantasia ? ` · ${esc(emp.nome_fantasia)}` : ''}
      <br/>
      ${pedacosEmitente.map((p) => esc(p)).join(' &nbsp;·&nbsp; ')}
      ${emp.inscricao_estadual ? ` &nbsp;·&nbsp; IE ${esc(emp.inscricao_estadual)}` : ''}
    </div>`
    : ''
}

<!-- ==================== CLIENTE E CONDIÇÕES DO DOCUMENTO ==================== -->
<div style="display:flex;gap:10px;margin-top:12px">
  <div style="flex:1.55;border:1px solid ${CINZA_LINHA};border-radius:8px;padding:10px 11px">
    <div style="font-size:7pt;color:${VERDE};font-weight:700;text-transform:uppercase;letter-spacing:.9px;margin-bottom:5px">Cliente</div>
    <div style="font-size:12pt;font-weight:700;color:${AZUL};line-height:1.2">${esc(d.cliente.nome || 'Cliente não informado')}</div>
    ${d.cliente.documento ? `<div style="font-size:8.5pt;color:${CINZA};margin-top:2px">${esc(d.cliente.documento)}</div>` : ''}
    ${d.cliente.endereco ? `<div style="font-size:8.5pt;color:${CINZA};margin-top:3px;line-height:1.35">${esc(d.cliente.endereco)}</div>` : ''}
    <div style="font-size:8.5pt;color:${CINZA};line-height:1.35">
      ${[d.cliente.cidade, d.cliente.telefone, d.cliente.email]
        .filter(Boolean)
        .map((x) => esc(x as string))
        .join(' · ')}
    </div>
    <!--
      CONTATO DA PESSOA NESTE ORÇAMENTO (dono, 15/12/2026).

      Regra do dono, literal: "Essa informação deve aparecer no orçamento, se
      não for preenchido, não deve mostrar nada disso no orçamento."

      Por isso o bloco INTEIRO some quando nome e telefone estão vazios: nada
      de linha em branco, nada de "Contato: —". E se só o telefone foi
      digitado, sai só o telefone — não invento nome que ninguém informou.
    -->
    ${
      d.contato && (d.contato.nome || d.contato.telefone)
        ? `<div style="margin-top:7px;padding-top:6px;border-top:1px dashed ${CINZA_LINHA}">
        <div style="font-size:7pt;color:${VERDE};font-weight:700;text-transform:uppercase;letter-spacing:.9px">Contato</div>
        ${
          d.contato.nome
            ? `<div style="font-size:9.5pt;font-weight:600;color:${AZUL};line-height:1.3">${esc(d.contato.nome)}</div>`
            : ''
        }
        ${
          d.contato.telefone
            ? `<div style="font-size:8.5pt;color:${CINZA};line-height:1.35">${esc(d.contato.telefone)}</div>`
            : ''
        }
      </div>`
        : ''
    }
  </div>
  <div style="flex:1;border:1px solid ${CINZA_LINHA};border-radius:8px;padding:10px 11px;background:${CINZA_FUNDO}">
    <div style="font-size:7pt;color:${VERDE};font-weight:700;text-transform:uppercase;letter-spacing:.9px;margin-bottom:5px">Este orçamento</div>
    ${campo('Número', d.proposta.numero)}
    ${campo('Referente a', d.negociacao.titulo)}
    ${campo('Emitido em', geradoEm)}
    ${
      d.proposta.validade
        ? `<div style="margin-top:4px;padding:4px 7px;background:#fffbeb;border:1px solid #fde68a;border-radius:5px">
        <span style="font-size:7pt;color:#92400e;text-transform:uppercase;letter-spacing:.5px">Válido até</span>
        <div style="font-size:9.5pt;font-weight:700;color:#92400e">${esc(dataBR(d.proposta.validade))}</div>
      </div>`
        : ''
    }
  </div>
</div>

<!-- ========================== ITENS ========================== -->
<div style="margin-top:14px">
  ${tituloSecao(d.negociacao.titulo || 'Itens do orçamento')}
  <table>
    <thead>
      <tr style="background:${AZUL};color:#ffffff">
        <th style="width:26px;padding:7px 6px;font-size:7.5pt;font-weight:600;text-align:center;letter-spacing:.4px">#</th>
        <th style="padding:7px 6px;font-size:7.5pt;font-weight:600;text-align:left;letter-spacing:.4px">DESCRIÇÃO</th>
        <th style="width:38px;padding:7px 6px;font-size:7.5pt;font-weight:600;text-align:center;letter-spacing:.4px">QTD</th>
        <th style="width:88px;padding:7px 6px;font-size:7.5pt;font-weight:600;text-align:right;letter-spacing:.4px">UNITÁRIO</th>
        <th style="width:92px;padding:7px 6px;font-size:7.5pt;font-weight:600;text-align:right;letter-spacing:.4px">TOTAL</th>
      </tr>
    </thead>
    <tbody style="border-left:1px solid ${CINZA_LINHA};border-right:1px solid ${CINZA_LINHA}">
      ${linhasItens}
    </tbody>
  </table>
</div>

<!-- ========================== TOTAL ========================== -->
<div style="display:flex;justify-content:flex-end;margin-top:2px">
  <div style="width:272px;border:1px solid ${CINZA_LINHA};border-top:2px solid ${AZUL};border-radius:0 0 8px 8px;padding:9px 12px;background:${AZUL}">
    <div style="display:flex;justify-content:space-between;align-items:baseline">
      <span style="font-size:8pt;color:#cbd5e1;text-transform:uppercase;letter-spacing:.8px">Valor total</span>
      <span style="font-size:15pt;font-weight:800;color:#ffffff;letter-spacing:-.2px">${moeda(d.proposta.total)}</span>
    </div>
  </div>
</div>

<!-- ==================== CONDIÇÕES E OBSERVAÇÕES ==================== -->
${
  d.proposta.condicoes
    ? `<div style="margin-top:13px;border:1px solid ${CINZA_LINHA};border-left:3px solid ${VERDE};border-radius:6px;padding:9px 11px;page-break-inside:avoid">
      <div style="font-size:7.5pt;color:${AZUL};font-weight:700;text-transform:uppercase;letter-spacing:.7px;margin-bottom:4px">Condições de pagamento</div>
      <div style="font-size:9pt;color:#1a2233;white-space:pre-wrap;line-height:1.5">${esc(d.proposta.condicoes)}</div>
    </div>`
    : ''
}

${
  d.proposta.observacoes
    ? `<div style="margin-top:8px;border:1px solid ${CINZA_LINHA};border-radius:6px;padding:9px 11px;page-break-inside:avoid">
      <div style="font-size:7.5pt;color:${AZUL};font-weight:700;text-transform:uppercase;letter-spacing:.7px;margin-bottom:4px">Observações</div>
      <div style="font-size:9pt;color:#1a2233;white-space:pre-wrap;line-height:1.5">${esc(d.proposta.observacoes)}</div>
    </div>`
    : ''
}

<!-- ==================== PRANCHA DO PROJETO ==================== -->
${secaoProjeto}

<!-- ==================== FECHO ==================== -->
<!--
  PEDIDO DO DONO (27/11/2026): "Coloca 'Atenciosamente' como saudação somente."
  Ou seja: sem o texto "Olá! Sou fulano, da Perferro..." — só o fecho formal,
  assinado por quem atende.

  Isso também resolve uma falta que existia: o bloco de ATENDIMENTO fica dentro
  da seção do parceiro comercial, que só é montada quando há revendedor. Num
  orçamento interno (sem parceiro) o representante não aparecia em lugar nenhum
  do PDF. Aqui ele aparece sempre que estiver preenchido, com ou sem parceiro.
-->
${
  d.representante.nome
    ? `<div style="margin-top:16px;page-break-inside:avoid">
      <div style="font-size:9.5pt;color:#1a2233">Atenciosamente,</div>
      <div style="font-size:10.5pt;font-weight:700;color:${AZUL};margin-top:8px">${esc(d.representante.nome)}</div>
      ${
        d.representante.telefone || d.representante.email
          ? `<div style="font-size:8.5pt;color:${CINZA};margin-top:1px">${[
              d.representante.telefone,
              d.representante.email,
            ]
              .filter(Boolean)
              .map((x) => esc(x as string))
              .join(' · ')}</div>`
          : ''
      }
      <div style="font-size:8pt;color:${CINZA};margin-top:1px">Perferro Climatizadores</div>
    </div>`
    : ''
}

${galeria}

${secaoParceiro}

${paginaAnexos}

<!-- ========================== RODAPÉ ==========================
     Fixo: repete em toda página impressa. Traz quem emite (Perferro ou
     parceiro) e o número do orçamento, para uma folha solta não perder a
     identificação. -->
<div class="rodape">
  <span>
    ${rev ? `${esc(rev.nome)}${rev.telefone ? ' · ' + esc(rev.telefone) : ''} · ` : ''}Perferro Climatizadores
  </span>
  <span>Orçamento ${esc(d.proposta.numero)}</span>
</div>

</body>
</html>`
}

/** Abre o orçamento em nova janela para imprimir ou salvar em PDF. */
export function abrirOrcamentoPdf(d: DadosOrcamento): void {
  const html = gerarHtmlOrcamento(d)
  const janela = window.open('', '_blank')
  if (!janela) {
    alert('O navegador bloqueou a janela do orçamento. Permita pop-ups para este site.')
    return
  }
  janela.document.open()
  janela.document.write(html)
  janela.document.close()
  // Espera imagens (logos e fotos) antes de abrir a impressão.
  setTimeout(() => {
    janela.focus()
    janela.print()
  }, 900)
}
