import { create } from 'zustand';

export interface Toast { id: number; text: string; tone: 'info' | 'error' | 'success'; action?: { label: string; run: () => void } }
interface ToastStore { items: Toast[]; push: (t: Omit<Toast, 'id'>, ms?: number) => void; remove: (id: number) => void }
let next = 1;
export const useToast = create<ToastStore>((set, get) => ({
  items: [],
  push: (t, ms = 4500) => {
    const id = next++;
    set({ items: [...get().items.slice(-3), { ...t, id }] });
    setTimeout(() => get().remove(id), ms);
  },
  remove: (id) => set({ items: get().items.filter((t) => t.id !== id) }),
}));
export const toast = {
  info: (text: string) => useToast.getState().push({ text, tone: 'info' }),
  error: (text: string) => useToast.getState().push({ text, tone: 'error' }),
  success: (text: string) => useToast.getState().push({ text, tone: 'success' }),
};
