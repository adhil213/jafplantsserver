import 'dotenv/config'
import { connectDB, disconnectDB } from '../db.js'
import { createSuperAdminAccount } from '../services/adminAuth.js'

const username = process.argv[2] || process.env.ADMIN_USERNAME

if (!username) {
  console.error('Usage: npm run auth:create-super -- <username>')
  process.exit(1)
}

let connected = false

try {
  await connectDB()
  connected = true

  const result = await createSuperAdminAccount({ username })
  console.log(`Super Admin created: ${result.staff.username}`)
  console.log(`Temporary password: ${result.temporaryPassword}`)
  console.log('Store this password now. It will not be shown again.')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  if (connected) await disconnectDB()
}
