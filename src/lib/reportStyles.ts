/**
 * Folha de estilo do relatório da OS, ESCOPADA em `.rpt-scope`.
 *
 * É a mesma aparência do PDF que saía na janela impressa (era o <style> dentro
 * de src/lib/pdfReport.ts), apenas com cada seletor prefixado para não vazar no
 * app. Fonte única da aparência: mudar aqui muda a tela /servicos/:id/relatorio
 * e o PDF ao mesmo tempo.
 *
 * Regras de impressão:
 * - `.rpt-no-print` some no papel (barras de ação da tela);
 * - `.rpt-page` / `.rpt-shell` / `.rpt-card` perdem fundo escuro, sombra e
 *   largura máxima, sobrando só o "papel" do relatório.
 */
export const REPORT_PRINT_CSS = `
.rpt-scope {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  color: #0f172a;
  background: #ffffff;
  line-height: 1.5;
  padding: 24px;
}
.rpt-scope .header-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 4px solid #81C64D;
  margin-bottom: 20px;
  background: #314366;
  color: #ffffff;
  padding: 14px 20px;
  border-radius: 8px;
  gap: 16px;
}
.rpt-scope .logo-box {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background: #ffffff;
  padding: 8px 14px;
  border-radius: 8px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
}
.rpt-scope .logo-box img {
  display: block;
  height: auto;
  max-height: 54px;
  max-width: 180px;
  object-fit: contain;
  object-position: center;
}
.rpt-scope .accent-pill {
  background: #81C64D;
  color: #121926;
  font-weight: 800;
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 9999px;
  display: inline-block;
  letter-spacing: 0.05em;
}
.rpt-scope .box {
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 14px 16px;
  margin-bottom: 16px;
  background: #f8fafc;
}
.rpt-scope .equipment-section-box {
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 14px 16px;
  margin-bottom: 18px;
  background: #ffffff;
}
.rpt-scope .equipment-header-banner {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  border-bottom: 2px solid #81C64D;
  padding-bottom: 10px;
  margin-bottom: 10px;
}
.rpt-scope .section-title {
  font-size: 13px;
  font-weight: 700;
  color: #314366;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-bottom: 10px;
  border-bottom: 2px solid #81C64D;
  padding-bottom: 4px;
  display: inline-block;
}
.rpt-scope table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  overflow: hidden;
}
.rpt-scope th {
  background: #f1f5f9;
  text-align: left;
  padding: 8px 10px;
  color: #475569;
  font-weight: 600;
  border-bottom: 2px solid #cbd5e1;
}
.rpt-scope .status-badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 9999px;
  font-weight: 700;
  font-size: 10px;
}
.rpt-scope .status-conforme {
  background: #dcfce7;
  color: #166534;
}
.rpt-scope .status-nao-conforme {
  background: #fee2e2;
  color: #991b1b;
}
.rpt-scope .status-na {
  background: #f1f5f9;
  color: #64748b;
}

@media print {
  /* Barras de ação da tela não podem sair no PDF */
  .rpt-no-print {
    display: none !important;
  }

  /* A casca da tela (fundo escuro, sombra, largura) desaparece; sobra o papel */
  .rpt-page,
  .rpt-shell,
  .rpt-card {
    background: #ffffff !important;
    padding: 0 !important;
    margin: 0 !important;
    max-width: none !important;
    box-shadow: none !important;
    border: none !important;
    border-radius: 0 !important;
    overflow: visible !important;
  }
  .rpt-scope {
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
    padding: 0 !important;
  }
  .rpt-scope .equipment-section-box {
    page-break-inside: avoid;
    margin-bottom: 24px;
  }
  .rpt-scope .box {
    page-break-inside: avoid;
  }
}
`
