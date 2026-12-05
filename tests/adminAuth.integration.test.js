import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { AdminSession } from '../models/AdminSession.js'
import { AdminUser } from '../models/AdminUser.js'
import {
  authenticateAdmin,
  changeOwnPassword,
  createAdminSession,
  createStaffAccount,
  deleteStaffAccount,
  resetStaffPassword,
  resolveAdminSession,
  setStaffActive,
} from '../services/adminAuth.js'

const uri = process.env.TEST_MONGODB_URI
const enabled = Boolean(uri)

test('admin auth integration: staff lifecycle and sessions', { skip: !enabled }, async () => {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 })
  const username = `staff-${Date.now()}`
  const password = 'StrongPass123!'
  let userId = null

  try {
    const created = await createStaffAccount({ username, password })
    userId = created.staff.id

    assert.equal(created.staff.username, username)
    assert.equal(created.staff.role, 'staff')
    assert.equal(created.staff.isActive, true)
    assert.equal(created.temporaryPassword, null)
    assert.equal('passwordHash' in created.staff, false)
    assert.equal(await authenticateAdmin({ username, password: 'wrong-password' }), null)

    const authenticated = await authenticateAdmin({ username, password })
    assert.ok(authenticated)
    assert.equal(authenticated.username, username)

    const session = await createAdminSession(authenticated._id)
    const resolved = await resolveAdminSession(session.token)
    assert.ok(resolved)
    assert.equal(resolved.user.username, username)
    assert.equal(resolved.csrfToken, session.csrfToken)
    assert.equal(await resolveAdminSession('not-a-real-token'), null)

    const resetPassword = 'TypedReset123!'
    const reset = await resetStaffPassword(userId, resetPassword)
    assert.equal(reset.staff.username, username)
    assert.equal(await resolveAdminSession(session.token), null)
    assert.equal(await authenticateAdmin({ username, password }), null)

    const afterReset = await authenticateAdmin({ username, password: resetPassword })
    assert.ok(afterReset)
    const currentSession = await createAdminSession(afterReset._id)
    const otherSession = await createAdminSession(afterReset._id)

    const changedPassword = 'ChangedPass456!'
    const changed = await changeOwnPassword(userId, {
      currentPassword: resetPassword,
      newPassword: changedPassword,
      keepSessionId: currentSession._id,
    })
    assert.equal(changed.username, username)
    assert.equal(await resolveAdminSession(otherSession.token), null)
    assert.ok(await resolveAdminSession(currentSession.token))
    assert.equal(await authenticateAdmin({ username, password: resetPassword }), null)
    assert.ok(await authenticateAdmin({ username, password: changedPassword }))

    const inactive = await setStaffActive(userId, false)
    assert.equal(inactive.isActive, false)
    assert.equal(await resolveAdminSession(currentSession.token), null)
    assert.equal(await authenticateAdmin({ username, password: changedPassword }), null)

    const deleted = await deleteStaffAccount(userId)
    assert.equal(deleted.username, username)
    userId = null
    assert.equal(await AdminUser.exists({ username }), null)
  } finally {
    if (userId) await AdminSession.deleteMany({ user: userId })
    await AdminUser.deleteMany({ username })
    await mongoose.disconnect()
  }
})
