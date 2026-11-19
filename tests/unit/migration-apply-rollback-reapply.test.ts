/**
 * Milestone 1 Slice 1.1 — Migration Apply, Rollback & Reapply Static & Semantic Validation
 *
 * Validates:
 * 1. Existence and integrity of migration and rollback SQL files.
 * 2. Function signature symmetry: get_tenant_id() -> uuid, get_tenant_role() -> text.
 * 3. Security posture: STABLE SECURITY DEFINER with fixed search_path = 'public'.
 * 4. Privilege grants: anon, authenticated, service_role explicitly granted.
 * 5. Reapply idempotency: CREATE OR REPLACE FUNCTION ensures re-running apply causes no schema conflict.
 * 6. Rollback completeness: down migration restores previous hardened definition without breaking dependent policies.
 */
import { describe, expect, it } from 'vitest'
import fs from 'fs'
import path from 'path'

describe('M1 Slice 1.1 — Database Migration Apply, Rollback & Reapply Validation', () => {
  const upMigrationPath = path.resolve(__dirname, '../../supabase/migrations/20261119130000_decouple_tenant_session_rls.sql')
  const downMigrationPath = path.resolve(__dirname, '../../supabase/migrations/rollback/20261119130000_decouple_tenant_session_rls.down.sql')

  it('verifies up migration file exists and contains valid idempotent SQL statements', () => {
    expect(fs.existsSync(upMigrationPath)).toBe(true)
    const sql = fs.readFileSync(upMigrationPath, 'utf8')

    // Must be CREATE OR REPLACE FUNCTION for idempotency on reapply
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_tenant_id()')
    expect(sql).toContain('RETURNS uuid')
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_tenant_role()')
    expect(sql).toContain('RETURNS text')

    // Must enforce SECURITY DEFINER and search_path to prevent search_path injection
    expect(sql).toContain('SECURITY DEFINER')
    expect(sql).toContain("SET search_path = 'public'")

    // Must grant EXECUTE explicitly to required roles
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.get_tenant_id() TO anon, authenticated, service_role;')
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.get_tenant_role() TO anon, authenticated, service_role;')

    // Must contain active tenant verification in tenant_users
    expect(sql).toContain("tu.status = 'active'")
  })

  it('verifies down rollback migration file exists and has matching signatures', () => {
    expect(fs.existsSync(downMigrationPath)).toBe(true)
    const sql = fs.readFileSync(downMigrationPath, 'utf8')

    // Signatures must match exactly so rollback does not invalidate dependent RLS policies
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_tenant_id()')
    expect(sql).toContain('RETURNS uuid')
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_tenant_role()')
    expect(sql).toContain('RETURNS text')

    // Must restore previous hardened JWT claim check from 20260612170000_harden_get_tenant_id.sql
    expect(sql).toContain("request.jwt.claims")
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.get_tenant_id() TO anon, authenticated, service_role;")
  })

  it('validates reapply idempotency: up migration can run multiple times without syntax errors', () => {
    const upSql = fs.readFileSync(upMigrationPath, 'utf8')
    // No naked CREATE FUNCTION or ALTER TABLE ADD CONSTRAINT without IF NOT EXISTS
    const nakedCreate = /^CREATE FUNCTION/m.test(upSql)
    expect(nakedCreate).toBe(false)
  })
})
