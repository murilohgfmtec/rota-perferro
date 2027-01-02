import { readFile, writeFile, readdir } from 'node:fs/promises'

// Skip Cloud executa cada callback separadamente. A fonte comum fica fora
// dos hooks e as funções usadas são copiadas para dentro do callback.
const fonte = await readFile(new URL('./crm-venda.cjs', import.meta.url), 'utf8')
const funcoes = new Map(
  Array.from(fonte.matchAll(/^function (\w+)\([\s\S]*?^}/gm), ([codigo, nome]) => [nome, codigo]),
)
const dependencias = {
  consultarEnvioBling: ['chaveEnvioBling'],
  podeEnviarBling: ['consultarEnvioBling', 'registrarErroEnvioBling'],
  reservarEnvioBling: ['consultarEnvioBling', 'chaveEnvioBling'],
  enviarPedidoBlingProtegido: ['reservarEnvioBling', 'registrarErroEnvioBling'],
  estadoPedidoBling: ['consultarEnvioBling'],
  lerOrcamento: ['orcamentoAtual', 'catalogoDoItem', 'classificarPorTexto', 'equipamentoInstalavel'],
  validarVenda: ['lerOrcamento', 'documentoValido'],
  prepararFechamento: ['contextoFechamento'],
  contextoFechamento: ['orcamentoAtual'],
}
const hooks = new URL('../pocketbase/hooks/', import.meta.url)
const verificar = process.argv.includes('--check')
let total = 0
for (const arquivo of await readdir(hooks)) {
  if (!arquivo.endsWith('.js')) continue
  const url = new URL(arquivo, hooks)
  const original = await readFile(url, 'utf8')
  const codigo = original.replaceAll('\r\n', '\n')
  const atualizado = codigo.replace(
    /^( +)\/\/ CRM inline: ([\w, ]+)\n[\s\S]*?^\1\/\/ Fim CRM inline/gm,
    (_, espacos, lista) => {
      total++
      const nomes = new Set()
      const adicionar = (nome) => {
        if (nomes.has(nome)) return
        if (!funcoes.has(nome)) throw new Error('Função CRM desconhecida: ' + nome)
        nomes.add(nome)
        for (const dependencia of dependencias[nome] || []) adicionar(dependencia)
      }
      lista
        .split(',')
        .map((nome) => nome.trim())
        .forEach(adicionar)
      const corpo = [...nomes]
        .map((nome) => funcoes.get(nome).replaceAll('\r\n', '\n'))
        .join('\n\n')
        .split('\n')
        .map((linha) => (linha ? espacos + linha : ''))
        .join('\n')
      return (
        espacos + '// CRM inline: ' + lista + '\n' + corpo + '\n' + espacos + '// Fim CRM inline'
      )
    },
  )
  if (atualizado === codigo) continue
  if (verificar) throw new Error('Bloco CRM desatualizado em ' + arquivo)
  await writeFile(url, atualizado)
}
if (total !== 15) throw new Error('Quantidade inesperada de blocos CRM: ' + total)
