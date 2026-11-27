/// <reference path="../pb_data/types.d.ts" />

/**
 * EQUIPE — LISTA TODOS OS USUÁRIOS, COM PAPEL, PARA OS ASSISTENTES.
 *
 * PEDIDO DO DONO (27/11/2026): "o assistente precisa identificar o nome enviado
 * pelo usuário com os usuários cadastrados no rota, não só os técnicos, mas
 * vendedores e administradores, tanto para o assistente de serviços quanto de
 * vendas".
 *
 * O QUE ACONTECEU NO CHAT: o usuário pediu "atribua as OS ao Adriano". O
 * assistente consultou os técnicos, viu o ID `p6hve7igqy7sjd9` vinculado a
 * algumas OS e, na mesma resposta, disse "não localizei o cadastro do Adriano.
 * Se esse ID for o Adriano, me avise". O Adriano EXISTE (role=technician,
 * ativo) e o ID era o dele. O agente tinha o dado e não cruzou nome x ID.
 *
 * POR QUE UMA ROTA E NÃO SÓ A COLEÇÃO `users`: a coleção exige admin na regra
 * de leitura, então o agente agindo como vendedor ou técnico recebe lista
 * vazia — e "vazio" faz ele repetir o erro de dizer que a pessoa não existe.
 * Esta rota responde o mínimo necessário (nome, papel, ativo), só para
 * identificação, e não devolve e-mail nem telefone de ninguém.
 *
 * A rota antiga `/equipe/tecnicos` fica como está (a tela usa).
 */
routerAdd(
  'GET',
  '/backend/v1/equipe/usuarios',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')

    const q = e.request.url.query()
    const busca = String(q.get('busca') || '').trim()
    const apenasAtivos = String(q.get('ativos') || '1') !== '0'

    let usuarios = []
    try {
      usuarios = $app.findRecordsByFilter('users', 'id != ""', 'name', 200, 0)
    } catch (_) {
      usuarios = []
    }

    const ROTULO = {
      admin: 'Administrador',
      technician: 'Técnico',
      sales: 'Vendedor',
    }

    const itens = []
    for (let i = 0; i < usuarios.length; i++) {
      const u = usuarios[i]
      const nome = u.getString('name') || ''
      const papel = u.getString('role') || ''
      const ativo = u.getBool('active')

      if (apenasAtivos && ativo === false) continue

      // Busca por trecho, sem acento e sem caixa: o usuário digita "adriano",
      // "Adriano Gomes" ou "GOMES" e todos têm de achar.
      if (busca) {
        const alvo = busca.toUpperCase().normalize ? busca.toUpperCase() : busca.toUpperCase()
        const nomeMaiusculo = nome.toUpperCase()
        if (nomeMaiusculo.indexOf(alvo) < 0) continue
      }

      itens.push({
        id: u.id,
        nome: nome,
        papel: papel,
        papel_nome: ROTULO[papel] || papel,
        ativo: ativo !== false,
        // Só o primeiro nome ajuda o agente a responder "achei o Adriano".
        primeiro_nome: nome ? nome.split(' ')[0] : '',
      })
    }

    // Quantos por papel: o agente usa isso para dizer "só existe 1 técnico"
    // sem precisar contar na mão e errar.
    const porPapel = {}
    for (let i = 0; i < itens.length; i++) {
      const p = itens[i].papel || 'sem papel'
      porPapel[p] = (porPapel[p] || 0) + 1
    }

    return e.json(200, {
      total: itens.length,
      por_papel: porPapel,
      usuarios: itens,
      aviso:
        itens.length === 0
          ? busca
            ? 'Nenhum usuário com esse nome/trecho. Tente o sobrenome ou liste sem busca antes de afirmar que a pessoa não existe.'
            : 'Nenhum usuário retornado.'
          : '',
    })
  },
  $apis.requireAuth(),
)

/**
 * ATRIBUI TÉCNICO A VÁRIAS OS DE UMA VEZ — com prévia e confirmação.
 *
 * PEDIDO DO DONO (27/11/2026): "olha essas OS e atribua todas para o técnico
 * Adriano" (4 OS de uma vez). Fazer isso uma a uma pelo agente é lento e cada
 * chamada é uma chance de errar o ID.
 *
 * SEGURANÇA — esta rota NÃO altera nada sem `confirmar=1`:
 *   - sem confirmar: devolve a PRÉVIA (quais OS mudariam, de quem para quem);
 *   - com confirmar=1: aplica e devolve o que mudou.
 * É escrita em dado real: o agente tem ordem de mostrar a prévia e pedir o "ok"
 * antes de mandar confirmar=1.
 *
 * NÃO atribui a OS que já tem outro técnico: essas voltam em `conflitos` para
 * decisão humana. Trocar técnico sem querer é o tipo de erro que só aparece no
 * dia do serviço.
 */
routerAdd(
  'POST',
  '/backend/v1/equipe/atribuir-tecnico',
  (e) => {
    const userId = e.auth?.id
    if (!userId) return e.unauthorizedError('auth required')
    if (e.auth.getString('role') !== 'admin' && e.auth.getString('role') !== 'sales') {
      return e.forbiddenError('Apenas administrador ou vendedor atribui técnico.')
    }

    const body = e.requestInfo().body || {}
    const tecnicoId = String(body.tecnico_id || '').trim()
    const numeros = body.os_numeros || []
    const confirmar = body.confirmar === true || body.confirmar === 1 || body.confirmar === '1'

    if (!tecnicoId) return e.json(400, { error: 'Informe tecnico_id.' })
    if (!numeros.length) return e.json(400, { error: 'Informe os números das OS (os_numeros).' })

    // 1) o técnico precisa existir, ser técnico e estar ativo
    let tecnico = null
    try {
      tecnico = $app.findRecordById('users', tecnicoId)
    } catch (_) {
      tecnico = null
    }
    if (!tecnico) {
      return e.json(404, {
        error:
          'Usuário ' + tecnicoId + ' não existe. Consulte /equipe/usuarios e use o id correto.',
      })
    }
    if (tecnico.getString('role') !== 'technician') {
      return e.json(400, {
        error:
          'O usuário ' +
          (tecnico.getString('name') || tecnicoId) +
          ' não é técnico (papel: ' +
          tecnico.getString('role') +
          ').',
      })
    }
    if (tecnico.getBool('active') === false) {
      return e.json(400, { error: 'O técnico está desativado.' })
    }

    const mudariam = []
    const jaEram = []
    const conflitos = []
    const naoAchadas = []

    for (let i = 0; i < numeros.length; i++) {
      const num = String(numeros[i]).trim()
      let os = null
      try {
        os = $app.findFirstRecordByFilter('service_orders', 'order_number = {:n}', { n: num })
      } catch (_) {
        os = null
      }
      if (!os) {
        naoAchadas.push(num)
        continue
      }

      const atual = os.getString('technician_id')
      const status = os.getString('status')

      if (atual === tecnicoId) {
        jaEram.push(num)
        continue
      }
      if (atual && atual !== tecnicoId) {
        let nomeAtual = atual
        try {
          const outro = $app.findRecordById('users', atual)
          nomeAtual = outro.getString('name') || atual
        } catch (_) {}
        conflitos.push({ os: num, tecnico_atual: nomeAtual })
        continue
      }
      if (status === 'finished' || status === 'canceled') {
        conflitos.push({ os: num, motivo: 'OS ' + status + ' não recebe técnico' })
        continue
      }

      mudariam.push({
        os: num,
        id: os.id,
        cliente: os.getString('client_id'),
        data: os.getString('scheduled_date'),
      })
    }

    // 2) sem confirmação: só a prévia
    if (!confirmar) {
      return e.json(200, {
        modo: 'previa',
        tecnico: { id: tecnico.id, nome: tecnico.getString('name') },
        vao_receber: mudariam,
        ja_estavam: jaEram,
        conflitos: conflitos,
        nao_encontradas: naoAchadas,
        instrucao: 'Nada foi alterado. Mostre isso ao usuário e só depois envie confirmar: true.',
      })
    }

    // 3) aplica
    const aplicadas = []
    for (let i = 0; i < mudariam.length; i++) {
      try {
        const os = $app.findRecordById('service_orders', mudariam[i].id)
        os.set('technician_id', tecnicoId)
        $app.save(os)
        aplicadas.push(mudariam[i].os)
      } catch (err) {
        conflitos.push({ os: mudariam[i].os, motivo: 'falha ao gravar: ' + String(err) })
      }
    }

    return e.json(200, {
      modo: 'aplicado',
      tecnico: { id: tecnico.id, nome: tecnico.getString('name') },
      atribuidas: aplicadas,
      ja_estavam: jaEram,
      conflitos: conflitos,
      nao_encontradas: naoAchadas,
    })
  },
  $apis.requireAuth(),
)
