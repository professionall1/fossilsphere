import { createHmac, timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'
import process from 'node:process'

const COOKIE_NAME = 'professionall_admin_session'
const SESSION_TTL_SECONDS = 60 * 60 * 8

function getAdminKey() {
  return process.env.ADMIN_KEY
}

function sign(value, key) {
  return createHmac('sha256', key).update(value).digest('base64url')
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

function hasValidSession(req, key) {
  const cookieHeader = req.headers.cookie || ''
  const cookie = cookieHeader.split(';').map(part => part.trim()).find(part => part.startsWith(`${COOKIE_NAME}=`))
  if (!cookie) return false

  const value = cookie.slice(COOKIE_NAME.length + 1)
  const [expiresAt, signature] = value.split('.')
  if (!expiresAt || !signature || !/^\d+$/.test(expiresAt) || Number(expiresAt) <= Math.floor(Date.now() / 1000)) {
    return false
  }

  return safeEqual(signature, sign(expiresAt, key))
}

function setSessionCookie(res, value, maxAge) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`)
}

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const key = getAdminKey()
  if (!key) {
    return res.status(500).json({ error: 'Admin authentication is not configured' })
  }

  if (req.method === 'GET') {
    return res.status(200).json({ authenticated: hasValidSession(req, key) })
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const { action, password } = req.body || {}

  if (action === 'logout') {
    setSessionCookie(res, '', 0)
    return res.status(200).json({ authenticated: false })
  }

  if (action !== 'login' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Invalid request' })
  }

  if (!safeEqual(password, key)) {
    return res.status(401).json({ error: 'Incorrect password' })
  }

  const expiresAt = String(Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS)
  const session = `${expiresAt}.${sign(expiresAt, key)}`
  setSessionCookie(res, session, SESSION_TTL_SECONDS)
  return res.status(200).json({ authenticated: true })
}
