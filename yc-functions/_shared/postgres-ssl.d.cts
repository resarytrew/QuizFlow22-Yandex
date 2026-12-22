export function postgresSsl(env: Readonly<Record<string, string | undefined>>):
  false | {
    rejectUnauthorized: true;
    ca: string;
    checkServerIdentity: typeof import('node:tls').checkServerIdentity;
  };
