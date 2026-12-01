import { createSignal } from "solid-js";

const [message, setMessage] = createSignal<{ text: string; id: number } | null>(null);
export { message as toastMessage };

let t: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, ms = 2400) {
  clearTimeout(t);
  setMessage({ text, id: Date.now() });
  t = setTimeout(() => setMessage(null), ms);
}
