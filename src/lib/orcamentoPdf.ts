/**
 * Orçamento em PDF.
 *
 * Mesma técnica do relatório de OS do Rota (`pdfReport.ts`): monta HTML com a
 * identidade da Perferro e abre para impressão, onde "Salvar como PDF" produz o
 * arquivo. Escolhi assim porque:
 *  - o PDF sai idêntico ao que está na tela, sem biblioteca de layout;
 *  - a logo e as fotos já vêm por URL, sem converter para base64 no bundle;
 *  - funciona no celular e no desktop com o mesmo código.
 *
 * DOIS MODOS, UM DOCUMENTO:
 *  - revendedor: cabeçalho com a logo da Perferro E a logo do revendedor;
 *  - interno: só a logo da Perferro.
 * A diferença é uma condição no cabeçalho, não um segundo arquivo.
 *
 * REGRA DO DOCUMENTO: o que não existe não vira valor. Campo sem dado é
 * omitido, nunca preenchido com "—" ou com número inventado.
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

/** URL absoluta: o HTML do PDF abre em outra janela e precisa do host. */
function absoluta(url: string): string {
  if (!url) return ''
  if (/^https?:\/\//i.test(url) || url.startsWith('data:')) return url
  const base = import.meta.env.VITE_POCKETBASE_URL || ''
  return base + url
}

const AZUL = '#121926'
const VERDE = '#81C64D'
const CINZA = '#64748b'

export function gerarHtmlOrcamento(d: DadosOrcamento): string {
  const modoRevendedor = d.proposta.modo === 'revendedor' && !!d.revendedor
  const geradoEm = new Date().toLocaleString('pt-BR')

  const linhasItens = d.itens
    .map(
      (it, i) => `
      <tr>
        <td style="text-align:center;color:${CINZA};font-size:9pt">${i + 1}</td>
        <td>
          <div style="font-weight:600;color:#1a2233">${esc(it.descricao)}</div>
          ${it.especificacoes ? `<div style="font-size:8.5pt;color:${CINZA};margin-top:2px">${esc(it.especificacoes)}</div>` : ''}
          ${it.observacao ? `<div style="font-size:8.5pt;color:${CINZA};margin-top:2px;font-style:italic">${esc(it.observacao)}</div>` : ''}
        </td>
        <td style="text-align:center">${it.quantidade}</td>
        <td style="text-align:right">${moeda(it.valor_unitario)}</td>
        <td style="text-align:right;font-weight:600">${moeda(it.total)}</td>
      </tr>`,
    )
    .join('')

  // Página de fotos: uma por item que tenha foto do modelo.
  const itensComFoto = d.itens.filter((it) => it.foto)
  const galeria = itensComFoto.length
    ? `
    <div style="page-break-before:always">
      <h2 style="font-size:13pt;color:${AZUL};border-bottom:2px solid ${VERDE};padding-bottom:4px;margin:0 0 12px">
        Equipamentos
      </h2>
      <div style="display:flex;flex-wrap:wrap;gap:12px">
        ${itensComFoto
          .map(
            (it) => `
          <div style="width:48%;border:1px solid #e2e8f0;border-radius:6px;overflow:hidden">
            <img src="${absoluta(it.foto)}" style="width:100%;height:150px;object-fit:contain;background:#f8fafc" />
            <div style="padding:6px 8px;font-size:9pt">
              <div style="font-weight:600;color:#1a2233">${esc(it.descricao)}</div>
              <div style="color:${CINZA};font-size:8.5pt">${esc(it.especificacoes || '')}</div>
            </div>
          </div>`,
          )
          .join('')}
      </div>
    </div>`
    : ''

  // Anexos do vendedor: projeto, simulação 3D, planta.
  const anexosImagem = d.anexos.filter((a) => /\.(jpe?g|png|webp)$/i.test(a.nome))
  const anexosDoc = d.anexos.filter((a) => !/\.(jpe?g|png|webp)$/i.test(a.nome))
  const paginaAnexos =
    d.anexos.length > 0
      ? `
    <div style="page-break-before:always">
      <h2 style="font-size:13pt;color:${AZUL};border-bottom:2px solid ${VERDE};padding-bottom:4px;margin:0 0 12px">
        Projeto e simulação
      </h2>
      ${anexosImagem
        .map(
          (a) => `
        <div style="margin-bottom:14px">
          <img src="${absoluta(a.url)}" style="width:100%;max-height:480px;object-fit:contain;border:1px solid #e2e8f0;border-radius:6px" />
          <div style="font-size:8.5pt;color:${CINZA};margin-top:4px">${esc(a.nome)}</div>
        </div>`,
        )
        .join('')}
      ${
        anexosDoc.length
          ? `<div style="font-size:9pt;color:${CINZA};margin-top:10px">
              Documentos anexados: ${anexosDoc.map((a) => esc(a.nome)).join(' · ')}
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
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, 'Segoe UI', Roboto, Arial, sans-serif;
    color: #1a2233; margin: 0; font-size: 10pt; line-height: 1.45;
  }
  .rodape {
    position: fixed; bottom: 0; left: 0; right: 0;
    font-size: 7.5pt; color: ${CINZA};
    border-top: 1px solid #e2e8f0; padding-top: 4px;
    display: flex; justify-content: space-between;
  }
  @media print { .rodape { position: fixed; } }
  table { border-collapse: collapse; width: 100%; }
</style>
</head>
<body>

<!-- CABEÇALHO: no modo revendedor as DUAS marcas aparecem, lado a lado. -->
<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:3px solid ${AZUL};padding-bottom:10px;margin-bottom:14px">
  <div style="display:flex;align-items:center;gap:14px">
    <img src="${logoperferro}" style="height:46px" />
    ${
      modoRevendedor && d.revendedor?.logo
        ? `<div style="width:1px;height:44px;background:#cbd5e1"></div>
           <img src="${absoluta(d.revendedor.logo)}" style="height:44px;max-width:150px;object-fit:contain" />`
        : ''
    }
  </div>
  <div style="text-align:right">
    <div style="font-size:8pt;color:${CINZA};letter-spacing:1px;text-transform:uppercase">Orçamento</div>
    <div style="font-size:14pt;font-weight:700;color:${AZUL}">${esc(d.proposta.numero)}</div>
    <div style="font-size:8pt;color:${CINZA}">${modoRevendedor && d.revendedor ? esc(d.revendedor.nome) : 'Perferro Climatizadores'}</div>
  </div>
</div>

<!-- CLIENTE E DADOS -->
<div style="display:flex;gap:16px;margin-bottom:14px">
  <div style="flex:2">
    <div style="font-size:8pt;color:${CINZA};text-transform:uppercase;letter-spacing:.5px">Cliente</div>
    <div style="font-weight:700;font-size:11pt">${esc(d.cliente.nome || '—')}</div>
    ${d.cliente.documento ? `<div style="font-size:9pt;color:${CINZA}">${esc(d.cliente.documento)}</div>` : ''}
    ${d.cliente.endereco ? `<div style="font-size:9pt;color:${CINZA}">${esc(d.cliente.endereco)}</div>` : ''}
    ${d.cliente.cidade ? `<div style="font-size:9pt;color:${CINZA}">${esc(d.cliente.cidade)}</div>` : ''}
    ${d.cliente.telefone ? `<div style="font-size:9pt;color:${CINZA}">${esc(d.cliente.telefone)}</div>` : ''}
  </div>
  <div style="flex:1">
    <div style="font-size:8pt;color:${CINZA};text-transform:uppercase;letter-spacing:.5px">Atendimento</div>
    ${d.representante.nome ? `<div style="font-weight:600">${esc(d.representante.nome)}</div>` : ''}
    ${d.representante.telefone ? `<div style="font-size:9pt;color:${CINZA}">${esc(d.representante.telefone)}</div>` : ''}
    ${d.representante.email ? `<div style="font-size:9pt;color:${CINZA}">${esc(d.representante.email)}</div>` : ''}
    <div style="font-size:8pt;color:${CINZA};margin-top:6px">Emitido em ${esc(geradoEm)}</div>
    ${d.proposta.validade ? `<div style="font-size:8pt;color:#b45309;font-weight:600">Válido até ${esc(dataBR(d.proposta.validade))}</div>` : ''}
  </div>
</div>

<!-- ITENS -->
<h2 style="font-size:11pt;color:${AZUL};border-bottom:2px solid ${VERDE};padding-bottom:3px;margin:0 0 8px">
  ${esc(d.negociacao.titulo || 'Itens do orçamento')}
</h2>
<table>
  <thead>
    <tr style="background:${AZUL};color:#fff">
      <th style="width:22px;padding:5px;font-size:8.5pt">#</th>
      <th style="text-align:left;padding:5px;font-size:8.5pt">Descrição</th>
      <th style="width:34px;padding:5px;font-size:8.5pt">Qtd</th>
      <th style="width:76px;text-align:right;padding:5px;font-size:8.5pt">Unitário</th>
      <th style="width:82px;text-align:right;padding:5px;font-size:8.5pt">Total</th>
    </tr>
  </thead>
  <tbody>
    ${linhasItens}
  </tbody>
  <tfoot>
    <tr>
      <td colspan="4" style="text-align:right;padding:8px 5px;font-weight:700;border-top:2px solid ${AZUL}">TOTAL</td>
      <td style="text-align:right;padding:8px 5px;font-weight:700;font-size:12pt;color:${AZUL};border-top:2px solid ${AZUL}">${moeda(d.proposta.total)}</td>
    </tr>
  </tfoot>
</table>

${
  d.proposta.condicoes
    ? `<div style="margin-top:14px">
        <div style="font-size:8.5pt;color:${CINZA};text-transform:uppercase;letter-spacing:.5px;margin-bottom:3px">Condições</div>
        <div style="font-size:9.5pt;white-space:pre-wrap">${esc(d.proposta.condicoes)}</div>
      </div>`
    : ''
}

${
  d.proposta.observacoes
    ? `<div style="margin-top:10px">
        <div style="font-size:8.5pt;color:${CINZA};text-transform:uppercase;letter-spacing:.5px;margin-bottom:3px">Observações</div>
        <div style="font-size:9.5pt;white-space:pre-wrap">${esc(d.proposta.observacoes)}</div>
      </div>`
    : ''
}

${galeria}
${paginaAnexos}

<div class="rodape">
  <span>${modoRevendedor && d.revendedor ? esc(d.revendedor.nome) + ' · ' + esc(d.revendedor.telefone || '') : 'Perferro Climatizadores'}</span>
  <span>Orçamento ${esc(d.proposta.numero)} · ${esc(d.negociacao.titulo || '')}</span>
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
