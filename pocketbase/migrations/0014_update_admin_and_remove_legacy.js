migrate(
  (app) => {
    const usersCol = app.findCollectionByNameOrId('users')
    const correctEmail = 'perferromanutencao@gmail.com'
    // Senha removida do codigo em 18/12/2026 (regra R-36): nao gravar senha real em migration.
    const adminPassword = '__SENHA_REMOVIDA_NAO_USAR__'

    // 1. Garantir que a conta de admin definitiva perferromanutencao@gmail.com exista
    // Se a conta já existe com 'perferromanutenção@gmail.com', atualizamos seu e-mail para perferromanutencao@gmail.com.
    // Se já existir com perferromanutencao@gmail.com, atualizamos seus dados e senha.
    let targetAdmin
    try {
      targetAdmin = app.findAuthRecordByEmail('users', correctEmail)
    } catch (_) {
      try {
        targetAdmin = app.findAuthRecordByEmail('users', 'perferromanutenção@gmail.com')
        targetAdmin.setEmail(correctEmail)
      } catch (_) {
        targetAdmin = new Record(usersCol)
        targetAdmin.setEmail(correctEmail)
      }
    }

    targetAdmin.setPassword(adminPassword)
    targetAdmin.setVerified(true)
    targetAdmin.set('name', 'Perferro Manutenção')
    targetAdmin.set('role', 'admin')
    targetAdmin.set('active', true)
    app.save(targetAdmin)

    // Se ainda restar uma conta duplicada com o e-mail acentuado perferromanutenção@gmail.com, removemos
    try {
      const accentedAdmin = app.findAuthRecordByEmail('users', 'perferromanutenção@gmail.com')
      if (accentedAdmin && accentedAdmin.id !== targetAdmin.id) {
        app.delete(accentedAdmin)
      }
    } catch (_) {}

    // 2. Apagar a conta administrativa antiga de teste 'contato@climatizadoresperferro.com.br'
    try {
      const legacyAdmin = app.findAuthRecordByEmail(
        'users',
        'contato@climatizadoresperferro.com.br',
      )
      if (legacyAdmin && legacyAdmin.id !== targetAdmin.id) {
        app.delete(legacyAdmin)
      }
    } catch (_) {}
  },
  (app) => {
    // down (idempotente)
  },
)
