import mongoose from 'mongoose'

export async function connectDB() {
  const uri = process.env.MONGODB_URI
  if (!uri) throw new Error('Missing MONGODB_URI')

  mongoose.set('strictQuery', true)
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 })
  return mongoose.connection
}

export async function disconnectDB() {
  await mongoose.disconnect()
}

export function isDbReady() {
  return mongoose.connection.readyState === 1
}
