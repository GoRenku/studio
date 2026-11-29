export type FakeMembershipStatus = 'active' | 'inactive' | 'pending';

export interface FakeWorkosApi {
  origin: string;
  setMembership(userId: string, status: FakeMembershipStatus): void;
  failWith(status: number | null): void;
  close(): Promise<void>;
}

export function startFakeWorkosApi(options: {
  apiKey: string;
  organizationId: string;
  members?: string[];
  port?: number;
  keepProcessAlive?: boolean;
}): Promise<FakeWorkosApi>;
