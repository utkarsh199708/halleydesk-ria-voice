/* Account administration, for administrators only. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from './context.js';
import { actorOf, sendJson } from './context.js';
import { HttpRefusal } from './errors.js';
import type { StaffMember } from '../../core/types.people.js';

const ADMIN = { session: true, roles: ['admin' as const] };
const role = z.enum(['admin', 'desk', 'posp']);
const createBody = z.object({ email: z.string(), name: z.string(), role, password: z.string().max(1024).optional() }).strict();
const updateBody = z.object({ name: z.string().optional(), role: role.optional() }).strict();
const resetBody = z.object({ password: z.string().max(1024).optional() }).strict();
const linkBody = z.object({ memberId: z.string().min(1).max(64), email: z.string(), role: role.optional(), title: z.string().max(80).optional(), password: z.string().max(1024).optional() }).strict();

function body<T>(schema: z.ZodType<T>, v: unknown): T {
  const r = schema.safeParse(v ?? {});
  if (!r.success) throw r.error;
  return r.data;
}

export function registerUserRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { auth } = deps;

  app.get('/api/users', { config: ADMIN }, async (req, reply) =>
    sendJson(req, reply, 200, { ok: true, users: await auth.listUsers() }, 'users'));

  app.post('/api/users', { config: ADMIN }, async (req, reply) => {
    const b = body(createBody, req.body);
    const r = await auth.createUser(actorOf(req), b);
    // a generated first password is shown once, to the administrator who created the account
    return sendJson(req, reply, 201, { ok: true, user: r.user, ...(r.password ? { password: r.password } : {}) }, 'users.create');
  });

  /* A person already on the team without an account (a renewal owner first named in a list) gets one: the account
     is made under their name and their team record moves to it (team.linkAccount), in one transaction with one
     Activity entry. Their customers stay with them, because owners are kept by name. */
  app.post('/api/users/link', { config: ADMIN }, async (req, reply) => {
    const b = body(linkBody, req.body);
    const actor = actorOf(req);
    const member = await deps.runner.read((s) => s.get('teamMember', b.memberId)) as StaffMember | undefined;
    if (!member || !member.active) throw new HttpRefusal(404, 'not_found', 'That person is not on the team. Reload the Rules screen.');
    const users = await auth.listUsers();
    if (users.some((u) => u.id === member.id)) throw new HttpRefusal(409, 'conflict', member.name + ' already has an account.');
    /* an account made earlier for the same person (same email, same name, not on the team yet) is linked, not made twice */
    const existing = users.find((u) => u.email.toLowerCase() === b.email.trim().toLowerCase());
    if (existing) {
      const onTeam = await deps.runner.read((s) => s.get('teamMember', existing.id));
      if (onTeam || existing.disabled || existing.name.trim().toLowerCase() !== member.name.trim().toLowerCase()) {
        throw new HttpRefusal(409, 'conflict', 'That email address belongs to another account. Use the email address ' + member.name + ' will sign in with.');
      }
      await deps.runner.run('team.linkAccount', { memberId: member.id, accountId: existing.id, role: existing.role, ...(b.title ? { title: b.title } : {}) }, actor);
      return sendJson(req, reply, 200, { ok: true, user: existing, linked: true }, 'users.link');
    }
    const made = await deps.db.tx(async () => {
      const r = await auth.createUser(actor, { email: b.email, name: member.name, role: b.role ?? member.role, ...(b.password ? { password: b.password } : {}) }, { recorded: false });
      await deps.runner.run('team.linkAccount', { memberId: member.id, accountId: r.user.id, ...(b.role ? { role: b.role } : {}), ...(b.title ? { title: b.title } : {}) }, actor);
      return r;
    });
    // the command announced its change inside this transaction; pages that asked before the commit catch up now
    deps.bus.publish({ type: 'changed' });
    return sendJson(req, reply, 201, { ok: true, user: made.user, ...(made.password ? { password: made.password } : {}) }, 'users.link');
  });

  app.post<{ Params: { id: string } }>('/api/users/:id', { config: ADMIN }, async (req, reply) => {
    const b = body(updateBody, req.body);
    if (b.name === undefined && b.role === undefined) throw new HttpRefusal(400, 'bad_request', 'Give a new name or a new role.');
    return sendJson(req, reply, 200, { ok: true, user: await auth.updateUser(actorOf(req), req.params.id, b) }, 'users.update');
  });

  app.post<{ Params: { id: string } }>('/api/users/:id/disable', { config: ADMIN }, async (req, reply) =>
    sendJson(req, reply, 200, { ok: true, user: await auth.setDisabled(actorOf(req), req.params.id, true) }, 'users.disable'));

  app.post<{ Params: { id: string } }>('/api/users/:id/enable', { config: ADMIN }, async (req, reply) =>
    sendJson(req, reply, 200, { ok: true, user: await auth.setDisabled(actorOf(req), req.params.id, false) }, 'users.enable'));

  app.post<{ Params: { id: string } }>('/api/users/:id/password', { config: ADMIN }, async (req, reply) => {
    const b = body(resetBody, req.body);
    const r = await auth.resetPassword(actorOf(req), req.params.id, b.password);
    return sendJson(req, reply, 200, { ok: true, user: r.user, ...(r.password ? { password: r.password } : {}) }, 'users.reset');
  });
}
