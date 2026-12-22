import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import test from 'node:test'

const codigo = await readFile(new URL('../pocketbase/hooks/lib/crm_venda.js', import.meta.url), 'utf8')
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
          type: { bomba: 'part', 'mao-de-obra': 'service', climatizador: 'product' }[parametros.id],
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

test('documento ausente ou inválido impede o fechamento', () => {
  for (const documento of ['', '111.111.111-11', '04.252.011/0001-00']) {
    assert.throws(() => validarVenda(bancada({ documento }).app, negociacao), /CPF ou CNPJ válido/)
  }
  assert.doesNotThrow(() => validarVenda(bancada({ documento: '04.252.011/0001-10', saldo: 5 }).app, negociacao))
})
