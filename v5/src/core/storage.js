// localStorage 래퍼. 모든 키는 'sb5:' 접두사. 저장 실패해도 게임은 계속.
const P = 'sb5:';
export const storage = {
  get(key, fallback = null) { try { const v = localStorage.getItem(P + key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(P + key, JSON.stringify(value)); return true; } catch (e) { console.warn('storage.set failed', key, e); return false; } },
  remove(key) { try { localStorage.removeItem(P + key); } catch {} },
  raw(key) { try { return localStorage.getItem(P + key); } catch { return null; } },
};
