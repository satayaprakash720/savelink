"use client";

import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

type ToastKind = "success" | "error" | "info";
type ToastEntry = { id: number; message: string; kind: ToastKind };

type ToastContextValue = {
  toast: (message: string, kind?: ToastKind) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

/** Keep in sync with the `.toast-progress` animation duration in globals.css. */
export const TOAST_DURATION_MS = 4500;

let toastCounter = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((entry) => entry.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, kind: ToastKind = "success") => {
      toastCounter += 1;
      const id = toastCounter;
      setToasts((current) => [...current.slice(-2), { id, message, kind }]);
      window.setTimeout(() => {
        setToasts((current) => current.filter((entry) => entry.id !== id));
      }, TOAST_DURATION_MS);
    },
    [],
  );

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="toast-region"
        data-testid="toast-region"
        aria-live="polite"
        aria-atomic="false"
      >
        {toasts.map((entry) => (
          <div
            key={entry.id}
            className={`toast toast-${entry.kind}`}
            role="status"
            data-testid="toast"
            data-kind={entry.kind}
          >
            {entry.kind === "success" && <CheckCircle2 size={18} aria-hidden="true" />}
            {entry.kind === "error" && <AlertCircle size={18} aria-hidden="true" />}
            {entry.kind === "info" && <Info size={18} aria-hidden="true" />}
            <span className="toast-message">{entry.message}</span>
            <button
              type="button"
              className="toast-close"
              onClick={() => dismiss(entry.id)}
              aria-label="Dismiss notification"
            >
              <X size={15} aria-hidden="true" />
            </button>
            <span className="toast-progress" aria-hidden="true" />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside ToastProvider");
  return context;
}
