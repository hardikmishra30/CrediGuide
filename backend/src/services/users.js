import { clerkClient } from '@clerk/express'
import { getPool } from '../config/db.js'

const lookup = 'SELECT id, account_status FROM public.users WHERE clerk_user_id = $1'
const insert = `
  INSERT INTO public.users (clerk_user_id, full_name, email)
  VALUES ($1, $2, $3)
  ON CONFLICT (clerk_user_id) DO NOTHING
  RETURNING id, account_status`

export async function resolveUser(clerkUserId, db = getPool(), getProfile = id => clerkClient.users.getUser(id)) {
  const identity = [clerkUserId]
  const existing = await db.query(lookup, identity)
  if (existing.rows.length) return existing.rows[0]

  let profile
  try {
    profile = await getProfile(clerkUserId)
  } catch {
    // Profile details are optional; identity was established by requireSession.
  }
  const fullName = [profile?.firstName, profile?.lastName]
    .map(part => part?.trim()).filter(Boolean).join(' ') || null
  const primaryEmail = profile?.emailAddresses?.find(address =>
    address.id === profile.primaryEmailAddressId && address.verification?.status === 'verified')
  const created = await db.query(insert, [clerkUserId, fullName, primaryEmail?.emailAddress?.trim() || null])
  if (created.rows.length) return created.rows[0]

  // A separate statement gets a fresh snapshot after a concurrent insert commits.
  const winner = await db.query(lookup, identity)
  if (!winner.rows.length) throw new Error('Local user unavailable')
  return winner.rows[0]
}
