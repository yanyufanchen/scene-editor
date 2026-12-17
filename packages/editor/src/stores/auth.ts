import { defineStore } from 'pinia';

const STORAGE_KEY = 'scene-editor:auth';
const DEFAULT_USER = 'admin';
const DEFAULT_PASSWORD = '123456';

interface AuthStorage {
  password: string | null;
  authed: boolean;
}

export interface LoginResult {
  ok: boolean;
  needSetup?: boolean;
  error?: string;
}

function readStorage(): AuthStorage {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthStorage) : { password: null, authed: false };
  } catch {
    return { password: null, authed: false };
  }
}

function writeStorage(value: AuthStorage): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
}

export const useAuthStore = defineStore('auth', {
  state: () => ({
    password: null as string | null,
    authed: false,
  }),
  getters: {
    username: () => DEFAULT_USER,
    needsSetup: (state) => state.password === null,
  },
  actions: {
    init() {
      const stored = readStorage();
      this.password = stored.password;
      this.authed = stored.authed;
    },
    login(username: string, password: string): LoginResult {
      if (username !== DEFAULT_USER) {
        return { ok: false, error: '用户名或密码错误' };
      }
      if (this.password === null) {
        if (password !== DEFAULT_PASSWORD) {
          return { ok: false, error: '用户名或密码错误' };
        }
        return { ok: true, needSetup: true };
      }
      if (password !== this.password) {
        return { ok: false, error: '用户名或密码错误' };
      }
      this.authed = true;
      writeStorage({ password: this.password, authed: true });
      return { ok: true };
    },
    setupPassword(password: string): LoginResult {
      if (password.length < 6) {
        return { ok: false, error: '密码长度至少 6 位' };
      }
      this.password = password;
      this.authed = true;
      writeStorage({ password, authed: true });
      return { ok: true };
    },
    logout() {
      this.authed = false;
      writeStorage({ password: this.password, authed: false });
    },
  },
});