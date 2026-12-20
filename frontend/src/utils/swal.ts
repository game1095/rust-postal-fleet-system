export type SwalIcon = "success" | "error" | "warning" | "info" | "question";

export interface SwalOptions {
  icon?: SwalIcon;
  eyebrow?: string;
  title: string;
  text?: string;
  /** Optional monospace technical detail block (e.g. contract number, route code, IP) */
  detail?: string;
  confirmButtonText?: string;
  cancelButtonText?: string;
  showCancelButton?: boolean;
  /** Uses Thailand Post Red (#C8102E) confirm button for destructive or critical actions */
  danger?: boolean;
  /** Auto-close after milliseconds (optional) */
  timer?: number;
}

export interface SwalResult {
  isConfirmed: boolean;
  isDismissed: boolean;
}

export interface SwalToastOptions {
  icon?: Exclude<SwalIcon, "question">;
  title: string;
  text?: string;
  durationMs?: number;
}

export interface ActiveSwalDialog {
  id: number;
  options: SwalOptions;
  resolve: (result: SwalResult) => void;
}

export interface ActiveSwalToast {
  id: number;
  icon: Exclude<SwalIcon, "question">;
  title: string;
  text?: string;
  durationMs: number;
}

type DialogListener = (dialog: ActiveSwalDialog | null) => void;
type ToastListener = (toasts: ActiveSwalToast[]) => void;

let seq = 1;
let currentDialog: ActiveSwalDialog | null = null;
const dialogQueue: ActiveSwalDialog[] = [];
let toasts: ActiveSwalToast[] = [];

const dialogListeners = new Set<DialogListener>();
const toastListeners = new Set<ToastListener>();

function emitDialog() {
  for (const listener of dialogListeners) {
    listener(currentDialog);
  }
}

function emitToasts() {
  const snapshot = [...toasts];
  for (const listener of toastListeners) {
    listener(snapshot);
  }
}

export function subscribeSwalDialog(listener: DialogListener): () => void {
  dialogListeners.add(listener);
  listener(currentDialog);
  return () => {
    dialogListeners.delete(listener);
  };
}

export function subscribeSwalToasts(listener: ToastListener): () => void {
  toastListeners.add(listener);
  listener([...toasts]);
  return () => {
    toastListeners.delete(listener);
  };
}

export function resolveActiveSwal(result: SwalResult): void {
  if (!currentDialog) return;
  const finished = currentDialog;
  currentDialog = dialogQueue.shift() ?? null;
  emitDialog();
  finished.resolve(result);
}

export function dismissSwalToast(id: number): void {
  toasts = toasts.filter((t) => t.id !== id);
  emitToasts();
}

function fire(options: SwalOptions): Promise<SwalResult> {
  return new Promise<SwalResult>((resolve) => {
    const item: ActiveSwalDialog = {
      id: seq++,
      options,
      resolve,
    };
    if (!currentDialog) {
      currentDialog = item;
      emitDialog();
    } else {
      dialogQueue.push(item);
    }
  });
}

function toast(options: SwalToastOptions): number {
  const id = seq++;
  const durationMs = options.durationMs ?? 3200;
  const item: ActiveSwalToast = {
    id,
    icon: options.icon ?? "success",
    title: options.title,
    text: options.text,
    durationMs,
  };
  toasts = [...toasts.slice(-3), item];
  emitToasts();

  if (typeof window !== "undefined" && durationMs > 0) {
    window.setTimeout(() => {
      dismissSwalToast(id);
    }, durationMs);
  }
  return id;
}

export const swal = {
  fire,
  toast,
  confirm: (
    options: Omit<SwalOptions, "showCancelButton"> & {
      confirmButtonText?: string;
      cancelButtonText?: string;
    }
  ) =>
    fire({
      icon: options.icon ?? "warning",
      showCancelButton: true,
      confirmButtonText: options.confirmButtonText ?? "ยืนยัน",
      cancelButtonText: options.cancelButtonText ?? "ยกเลิก",
      ...options,
    }),
  success: (title: string, text?: string, detail?: string) =>
    fire({
      icon: "success",
      eyebrow: "OPERATION COMPLETED",
      title,
      text,
      detail,
      confirmButtonText: "ตกลง",
    }),
  error: (title: string, text?: string, detail?: string) =>
    fire({
      icon: "error",
      eyebrow: "SYSTEM ERROR",
      title,
      text,
      detail,
      danger: true,
      confirmButtonText: "รับทราบ",
    }),
  warning: (title: string, text?: string, detail?: string) =>
    fire({
      icon: "warning",
      eyebrow: "SYSTEM NOTICE",
      title,
      text,
      detail,
      confirmButtonText: "รับทราบ",
    }),
  info: (title: string, text?: string, detail?: string) =>
    fire({
      icon: "info",
      eyebrow: "INFORMATION",
      title,
      text,
      detail,
      confirmButtonText: "ตกลง",
    }),
};

