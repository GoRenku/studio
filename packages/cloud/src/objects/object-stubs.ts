import type { AccountObject } from '../account-object/account-object.js';
import type { ProjectObject } from '../project-object/project-object.js';

/** The account's AccountObject, named by the account id. */
export function accountObjectOf(env: Pick<Env, 'ACCOUNT_OBJECT'>, accountId: string): DurableObjectStub<AccountObject> {
  return env.ACCOUNT_OBJECT.getByName(accountId);
}

/** A Project's ProjectObject, named `<accountId>/<projectId>`. */
export function projectObjectOf(env: Pick<Env, 'PROJECT_OBJECT'>, project: { accountId: string; projectId: string }): DurableObjectStub<ProjectObject> {
  return env.PROJECT_OBJECT.getByName(`${project.accountId}/${project.projectId}`);
}
