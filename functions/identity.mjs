// 生产身份适配：平台可信用户 -> 应用 person/角色/户范围。
// 不读取任何客户端 role/person_id/household_ids 或身份头。
// 未验证 Gateway-only ingress 时 fail closed，不静默放行。

const IDENTITY_COLUMNS = 'user_id,person_id';
const PERSON_COLUMNS = 'id,display_name,role';
const SCOPE_COLUMNS = {
  assignments: 'id,household_id,person_id,angle',
  family_links: 'id,household_id,person_id',
};

const ROLE_VOLUNTEER = 'volunteer';
const ROLE_FAMILY = 'family';
const ADMIN_ROLES = new Set(['admin', 'grid']);

export function createPlatformActorResolver({
  db,
  requireUser,
  BackendError,
  ingressVerified = false,
}) {
  const fail = (code, status) => {
    throw new BackendError(code, status);
  };
  const rows = result => {
    if (result?.error) fail('identity_unavailable', 503);
    return result?.data ?? [];
  };

  async function scopedRows(table, personId) {
    const data = rows(await db
        .from(table)
        .select(SCOPE_COLUMNS[table])
        .eq('person_id', personId)
        .order('id', { ascending: true })
        .limit(1000));
    if (data.length >= 1000) fail('identity_scope_too_large', 503);
    return data;
  }

  return async ctx => {
    if (!ingressVerified) fail('ingress_unverified', 503);

    let user;
    try {
      user = await requireUser(ctx);
    } catch (error) {
      if (error?.code === 'login_required') fail('login_required', 401);
      if (error?.code === 'invalid_user_context') fail('invalid_user_context', 403);
      fail('identity_unavailable', 503);
    }
    // 官方 routes.mjs 示例的契约：requireUser(ctx).id。
    if (!user || typeof user.id !== 'string' || !user.id.trim()) {
      fail('login_required', 401);
    }

    const identity = rows(
      await db
        .from('identities')
        .select(IDENTITY_COLUMNS)
        .eq('user_id', user.id)
        .limit(1),
    );
    if (!identity.length) fail('identity_not_provisioned', 403);

    const personId = identity[0].person_id;
    const person = rows(
      await db.from('people').select(PERSON_COLUMNS).eq('id', personId).limit(1),
    );
    if (!person.length) fail('identity_not_provisioned', 403);

    const role = person[0].role;
    let householdIds = null;
    if (role === ROLE_VOLUNTEER) {
      householdIds = (await scopedRows('assignments', personId)).map(row => row.household_id);
    } else if (role === ROLE_FAMILY) {
      householdIds = (await scopedRows('family_links', personId)).map(row => row.household_id);
    } else if (!ADMIN_ROLES.has(role)) {
      fail('role_not_provisioned', 403);
    }

    if (householdIds) householdIds = [...new Set(householdIds)].sort();
    return {
      person_id: personId,
      display_name: person[0].display_name,
      role,
      household_ids: householdIds,
    };
  };
}
