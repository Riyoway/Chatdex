import { useEffect } from "react";
import { CheckCircle2, CircleAlert, Info, Loader2, X } from "lucide-react";
import { useWorkbench, type Toast } from "../state/workbench";

// Non-intrusive status notifications (top-right). Replaces popping the bottom terminal
// open for every status message — command output still goes to the terminal.
export function Toaster() {
  const toasts = useWorkbench((state) => state.toasts);
  if (toasts.length === 0) return null;
  return (
    <div className="toaster">
      {toasts.map((toast) => <ToastCard key={toast.id} toast={toast} />)}
    </div>
  );
}

function ToastCard({ toast }: { toast: Toast }) {
  const dismiss = useWorkbench((state) => state.dismissToast);
  useEffect(() => {
    if (toast.kind === "progress" || toast.sticky) return;
    const timer = window.setTimeout(() => dismiss(toast.id), toast.kind === "error" ? 8000 : 4500);
    return () => window.clearTimeout(timer);
  }, [toast.id, toast.kind, toast.sticky, dismiss]);

  const Icon = toast.kind === "success" ? CheckCircle2 : toast.kind === "error" ? CircleAlert : toast.kind === "progress" ? Loader2 : Info;
  return (
    <div className={`toast toast-${toast.kind}`}>
      <Icon size={16} className={toast.kind === "progress" ? "spin" : ""} />
      <div className="toast-body">
        <strong>{toast.title}</strong>
        {toast.detail && <span>{toast.detail}</span>}
      </div>
      <button onClick={() => dismiss(toast.id)} aria-label="Dismiss"><X size={13} /></button>
    </div>
  );
}
