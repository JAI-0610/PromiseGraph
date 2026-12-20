import { Amplify } from 'aws-amplify';
import {
  confirmSignUp,
  fetchAuthSession,
  getCurrentUser,
  signIn,
  signOut,
  signUp,
  resendSignUpCode,
} from 'aws-amplify/auth';

const userPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID as string | undefined;
const userPoolClientId = import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined;

/** Cognito is enabled only when both ids are configured; otherwise the app runs in local dev mode. */
export const cognitoEnabled = Boolean(userPoolId && userPoolClientId);

if (cognitoEnabled) {
  Amplify.configure({ Auth: { Cognito: { userPoolId: userPoolId!, userPoolClientId: userPoolClientId!, loginWith: { email: true } } } });
}

const LOCAL_USER_KEY = 'promisegraph_local_user';
const LOCAL_SIGNED_OUT_KEY = 'promisegraph_local_signed_out';

export interface AuthAccount {
  username: string;
  email?: string;
  name?: string;
}

function readLocalUser(): { email?: string; name?: string } | null {
  try {
    const raw = localStorage.getItem(LOCAL_USER_KEY);
    return raw ? (JSON.parse(raw) as { email?: string; name?: string }) : null;
  } catch {
    return null;
  }
}

function writeLocalUser(data: { email?: string; name?: string }) {
  try {
    localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(data));
    localStorage.removeItem(LOCAL_SIGNED_OUT_KEY);
  } catch {
    /* ignore storage quota errors */
  }
}

export function getAuthAccountHint(): { email?: string; name?: string } {
  return readLocalUser() ?? {};
}

export async function getIdToken(): Promise<string | null> {
  if (!cognitoEnabled) return null;
  try {
    const session = await fetchAuthSession();
    return session.tokens?.idToken?.toString() ?? null;
  } catch {
    return null;
  }
}

export async function currentUser(): Promise<AuthAccount | null> {
  if (!cognitoEnabled) {
    try {
      if (localStorage.getItem(LOCAL_SIGNED_OUT_KEY) === '1') return null;
    } catch {
      /* ignore */
    }
    const local = readLocalUser();
    return { username: local?.email ?? 'local', email: local?.email, name: local?.name };
  }
  try {
    const u = await getCurrentUser();
    const email = u.signInDetails?.loginId;
    return { username: email ?? u.username, email };
  } catch {
    return null;
  }
}

export const auth = {
  async signIn(email: string, password: string) {
    const cleanEmail = email.trim();
    if (!cognitoEnabled) {
      if (!cleanEmail || !password) throw new Error('Email and password are required');
      const existing = readLocalUser();
      writeLocalUser({
        email: cleanEmail,
        name: existing?.email === cleanEmail ? existing.name : undefined,
      });
      return 'DONE' as const;
    }
    const r = await signIn({ username: cleanEmail, password });
    return r.nextStep.signInStep;
  },
  async signUp(email: string, password: string, name: string) {
    const cleanEmail = email.trim();
    const cleanName = name.trim();
    if (!cognitoEnabled) {
      if (!cleanName || !cleanEmail || password.length < 8) {
        throw new Error('Name, email, and an 8+ character password are required');
      }
      writeLocalUser({ email: cleanEmail, name: cleanName });
      return 'DONE' as const;
    }
    writeLocalUser({ email: cleanEmail, name: cleanName });
    const r = await signUp({
      username: cleanEmail,
      password,
      options: { userAttributes: { email: cleanEmail, name: cleanName } },
    });
    return r.nextStep.signUpStep;
  },
  async confirm(email: string, code: string) {
    if (!cognitoEnabled) return;
    await confirmSignUp({ username: email.trim(), confirmationCode: code.trim() });
  },
  async resend(email: string) {
    if (!cognitoEnabled) return;
    await resendSignUpCode({ username: email.trim() });
  },
  async signOut() {
    if (cognitoEnabled) {
      await signOut();
      return;
    }
    try {
      localStorage.setItem(LOCAL_SIGNED_OUT_KEY, '1');
    } catch {
      /* ignore */
    }
  },
};
