migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')

    // Allow authenticated users to view/list technicians and admin
    users.listRule = "@request.auth.id != ''"
    users.viewRule = "@request.auth.id != ''"
    users.createRule = "@request.auth.id != ''"
    users.updateRule = "@request.auth.id != ''"
    users.deleteRule = "@request.auth.id != ''"

    if (!users.fields.getByName('role')) {
      users.fields.add(
        new SelectField({
          name: 'role',
          required: false,
          values: ['admin', 'technician'],
          maxSelect: 1,
        }),
      )
    }

    if (!users.fields.getByName('vehicle')) {
      users.fields.add(
        new TextField({
          name: 'vehicle',
          required: false,
        }),
      )
    }

    if (!users.fields.getByName('phone')) {
      users.fields.add(
        new TextField({
          name: 'phone',
          required: false,
        }),
      )
    }

    app.save(users)
  },
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    const roleField = users.fields.getByName('role')
    if (roleField) users.fields.removeByName('role')
    const vehicleField = users.fields.getByName('vehicle')
    if (vehicleField) users.fields.removeByName('vehicle')
    const phoneField = users.fields.getByName('phone')
    if (phoneField) users.fields.removeByName('phone')
    app.save(users)
  },
)
