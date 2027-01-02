import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import test from 'node:test'

const codigo = await readFile(new URL('../scripts/crm-venda.cjs', import.meta.url), 'utf8')
const modulo = { exports: {} }
runInNewContext(codigo, { module: modulo, BadRequestError: Error })
const { validarVenda, lerOrcamento } = modulo.exports

const registro = (campos) => ({
  id: campos.id,
  get: (campo) => campos[campo],
  getString: (campo) => String(campos[campo] ?? ''),
})

const negociacao = registro({ id: 'venda-qa', empresa_id: 'empresa-qa', client_id: 'cliente-qa' })
const itens = [
  { catalog_item_id: 'bomba', descricao: 'Bomba', quantidade: 2 },
  { catalog_item_id: 'bomba', descricao: 'Bomba', quantidade: 3 },
  { catalog_item_id: 'mao-de-obra', descricao: 'Troca de bomba', quantidade: 1 },
]

function bancada({ linhas = itens, saldo = 4, documento = '529.982.247-25' } = {}) {
  const estoqueConsultado = []
  const app = {
    findRecordsByFilter(colecao, filtro, ordenacao, limite, _offset, parametros) {
      if (colecao === 'clients') return [registro({ document: documento })]
      if (colecao === 'crm_propostas') {
        assert.equal(ordenacao, '-versao,-criado_em')
        assert.equal(limite, 1)
        return [registro({ itens: JSON.stringify(linhas) })]
      }
      if (colecao === 'catalog_items') {
        return [registro({
          id: parametros.id,
          type: { bomba: 'part', 'mao-de-obra': 'service', climatizador: 'product', insumo: 'product', filtro: 'product' }[parametros.id],
          ...(parametros.id === 'filtro' ? { name: 'Filtro para climatizador', code: 'CP1500-FILTRO' } : {}),
        })]
      }
      if (colecao === 'stock_items') {
        assert.match(filtro, /stock_type = "team"/)
        estoqueConsultado.push(parametros.id)
        return [registro({ quantity: saldo })]
      }
      assert.fail('Consulta inesperada a ' + colecao)
    },
  }
  return { app, estoqueConsultado }
}

test('soma linhas repetidas no estoque geral e aponta o item que falta', () => {
  const { app, estoqueConsultado } = bancada()
  assert.throws(() => validarVenda(app, negociacao), /Bomba \(necessário 5, disponível 4\)/)
  assert.deepEqual(estoqueConsultado, ['bomba'])
  assert.doesNotThrow(() => validarVenda(bancada({ saldo: 5 }).app, negociacao))
})

test('serviço e equipamento são classificados pelo catálogo e não consultam saldo de peças', () => {
  const { app, estoqueConsultado } = bancada({
    linhas: [itens[2], { catalog_item_id: 'climatizador', descricao: 'CP1500', quantidade: 1 }],
  })
  validarVenda(app, negociacao)
  assert.equal(lerOrcamento(app, negociacao).map(({ tipo }) => tipo).join(','), 'service,product')
  assert.deepEqual(estoqueConsultado, [])
})

test('produto genérico exige saldo geral e não é identificado como equipamento', () => {
  const linhas = [{ catalog_item_id: 'insumo', descricao: 'Galão de limpeza', quantidade: 3 }]
  const { app, estoqueConsultado } = bancada({ linhas, saldo: 1 })
  assert.throws(() => validarVenda(app, negociacao), /Galão de limpeza \(necessário 3, disponível 1\)/)
  assert.deepEqual(estoqueConsultado, ['insumo'])
})

test('código que menciona o modelo do climatizador não transforma um filtro em equipamento', () => {
  const linhas = [{ catalog_item_id: 'filtro', descricao: 'Filtro para climatizador', quantidade: 2 }]
  const { app, estoqueConsultado } = bancada({ linhas, saldo: 0 })
  assert.equal(lerOrcamento(app, negociacao)[0].instalavel, false)
  assert.throws(() => validarVenda(app, negociacao), /Filtro para climatizador \(necessário 2, disponível 0\)/)
  assert.deepEqual(estoqueConsultado, ['filtro'])
})

test('documento ausente ou inválido impede o fechamento', () => {
  for (const documento of ['', '111.111.111-11', '04.252.011/0001-00']) {
    assert.throws(() => validarVenda(bancada({ documento }).app, negociacao), /CPF ou CNPJ válido/)
  }
  assert.doesNotThrow(() => validarVenda(bancada({ documento: '04.252.011/0001-10', saldo: 5 }).app, negociacao))
})
